import logging

from geoalchemy2 import Geography
from sqlalchemy import cast, func, select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from ai_hooks.duplicate_matcher import METHOD, score_texts, text_similarity
from models.complaint import Complaint
from models.complaint_support import ComplaintSupport
from models.duplicate_link import DuplicateLink
from models.user import User
from schemas.common import Message
from schemas.duplicate import DuplicateCandidate, DuplicateCheckRequest
from schemas.support import SupportResponse
from services.access import ServiceError, check_department_access, get_active_complaint
from services.audit_service import record_audit
from services.status_service import change_status, notify
from utils.geo import haversine_m


logger = logging.getLogger(__name__)

RADIUS_M = 100.0
MIN_EMBEDDING_SIMILARITY = 0.65
MIN_KEYWORD_SIMILARITY = 0.30
MAX_CANDIDATES = 100
MAX_RESULTS = 10
CLOSED_STATUSES = ("resolved", "verified", "duplicate")
PRIORITY_ORDER = ["other", "medium", "high", "urgent"]


def find_candidates(
    db: Session,
    data: DuplicateCheckRequest,
) -> list[DuplicateCandidate]:
    point = cast(func.ST_SetSRID(func.ST_MakePoint(data.longitude, data.latitude), 4326), Geography)
    candidate_point = cast(
        func.coalesce(
            Complaint.location,
            func.ST_SetSRID(
                func.ST_MakePoint(Complaint.longitude, Complaint.latitude),
                4326,
            ),
        ),
        Geography,
    )
    stmt = (
        select(Complaint)
        .where(
            Complaint.is_deleted.is_(False),
            Complaint.status.notin_(CLOSED_STATUSES),
            Complaint.category_id == data.category_id,
            func.ST_DWithin(candidate_point, point, RADIUS_M),
        )
        .order_by(func.ST_Distance(candidate_point, point), Complaint.created_at.desc())
        .limit(MAX_CANDIDATES)
    )

    new_text = f"{data.title} {data.description}"
    complaints = list(db.scalars(stmt))
    method, scores = score_texts(
        new_text,
        [f"{complaint.title} {complaint.description}" for complaint in complaints],
    )
    min_similarity = (
        MIN_EMBEDDING_SIMILARITY if method != METHOD else MIN_KEYWORD_SIMILARITY
    )
    candidates: list[DuplicateCandidate] = []
    for complaint, score in zip(complaints, scores, strict=True):
        if score < min_similarity:
            continue
        distance = haversine_m(data.latitude, data.longitude, complaint.latitude, complaint.longitude)
        candidates.append(
            DuplicateCandidate(
                complaint_id=complaint.id,
                title=complaint.title,
                distance_m=round(distance, 1),
                similarity_score=score,
                status=complaint.status,
            )
        )
    candidates.sort(key=lambda c: (-c.similarity_score, c.distance_m))
    return candidates[:MAX_RESULTS]


def _raise_priority(complaint: Complaint) -> None:
    """Increase priority as more residents support the complaint."""
    minimum = (
        "urgent"
        if complaint.support_count >= 10
        else "high"
        if complaint.support_count >= 3
        else None
    )

    if minimum is None or complaint.priority not in PRIORITY_ORDER:
        return

    if PRIORITY_ORDER.index(complaint.priority) < PRIORITY_ORDER.index(minimum):
        complaint.priority = minimum

def support_complaint(db: Session, complaint_id: int, user: User) -> SupportResponse:
    """'Me too' on an existing complaint."""
    if not user.is_active or user.role != "resident":
        raise ServiceError("Only active residents can support a complaint.", 403)
    complaint = db.scalar(
        select(Complaint)
        .where(
            Complaint.id == complaint_id,
            Complaint.is_deleted.is_(False),
        )
        .with_for_update()
    )
    if complaint is None:
        raise ServiceError("Complaint was not found.", 404)
    if complaint.status in CLOSED_STATUSES:
        raise ServiceError("This complaint is already closed.", 400)
    if complaint.user_id == user.id:
        raise ServiceError("You cannot support your own complaint.", 400)

    try:
        with db.begin_nested():
            db.add(ComplaintSupport(complaint_id=complaint.id, user_id=user.id))
            db.flush()
    except IntegrityError as exc:
        raise ServiceError("You already supported this complaint.", 409) from exc
    except SQLAlchemyError as exc:
        db.rollback()
        logger.exception("Saving complaint support failed")
        raise ServiceError("Could not support the complaint.", 500) from exc

    try:
        complaint.support_count += 1
        _raise_priority(complaint)
        notify(
            db,
            complaint.user_id,
            complaint.id,
            "Someone else reported the same issue and supports your complaint.",
        )
        record_audit(
            db,
            user_id=user.id,
            action="complaint_supported",
            entity="complaint",
            entity_id=complaint.id,
        )
        db.commit()
    except SQLAlchemyError as exc:
        db.rollback()
        logger.exception("Saving complaint support failed")
        raise ServiceError("Could not support the complaint.", 500) from exc

    return SupportResponse(complaint_id=complaint.id, support_count=complaint.support_count, supported=True)

def merge_duplicate(
    db: Session,
    complaint_id: int,
    master_id: int,
    officer: User,
) -> Message:
    """Officer marks a complaint as a duplicate of a master complaint."""
    if not officer.is_active or officer.role not in ("officer", "admin"):
        raise ServiceError("Only active officers and admins can merge complaints.", 403)
    if complaint_id == master_id:
        raise ServiceError("A complaint cannot be merged into itself.", 400)

    duplicate = get_active_complaint(db, complaint_id)
    master = get_active_complaint(db, master_id)

    check_department_access(officer, duplicate)
    check_department_access(officer, master)

    if duplicate.category_id != master.category_id:
        raise ServiceError(
            "Complaints must have the same category to be merged.",
            400,
        )
    if duplicate.department_id != master.department_id:
        raise ServiceError(
            "Complaints must belong to the same department to be merged.",
            400,
        )

    if duplicate.status == "duplicate":
        raise ServiceError("This complaint is already merged.", 400)

    if master.status in CLOSED_STATUSES:
        raise ServiceError(
            "The master complaint is closed or itself a duplicate.",
            400,
        )

    link = db.scalar(
        select(DuplicateLink).where(
            DuplicateLink.complaint_id == duplicate.id,
            DuplicateLink.master_complaint_id == master.id,
        )
    )

    try:
        if link is None:
            similarity = text_similarity(
                f"{duplicate.title} {duplicate.description}",
                f"{master.title} {master.description}",
            )
            link = DuplicateLink(
                complaint_id=duplicate.id,
                master_complaint_id=master.id,
                similarity_score=similarity,
                method=METHOD,
            )
            db.add(link)

        link.state = "confirmed"

        change_status(
            db,
            duplicate,
            "duplicate",
            officer.id,
            f"Merged into complaint #{master.id}.",
        )
        record_audit(
            db,
            user_id=officer.id,
            action=f"merge_duplicate_into_master:{master.id}",
            entity="complaint",
            entity_id=duplicate.id,
        )
        master.support_count += 1 + duplicate.support_count
        _raise_priority(master)

        notify(
            db,
            duplicate.user_id,
            duplicate.id,
            f"Your complaint was merged with existing complaint #{master.id}.",
        )

        db.commit()
    except SQLAlchemyError as exc:
        db.rollback()
        logger.exception("Merging duplicate complaint failed")
        raise ServiceError("Could not merge the complaints.", 500) from exc

    return Message(message=f"Complaint #{duplicate.id} merged into #{master.id}.")