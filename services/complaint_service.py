import logging

from geoalchemy2.elements import WKTElement
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from ai_hooks.classifier import classify_complaint
from models.category import Category
from models.complaint import Complaint
from models.media import ComplaintMedia
from models.status_history import StatusHistory
from models.user import User
from schemas.complaint import ComplaintCreate, ComplaintOut
from services.audit_service import record_audit
from services.access import ServiceError, check_complaint_access
from services.media_service import to_media_out
from services.routing_service import get_complaint_routing


logger = logging.getLogger(__name__)


class ComplaintServiceError(Exception):
    def __init__(self, message: str, status_code: int):
        self.message = message
        self.status_code = status_code
        super().__init__(message)


def create_complaint(
    data: ComplaintCreate,
    db: Session,
    current_user: User,
) -> Complaint:
    if not current_user.is_active or current_user.role != "resident":
        raise ComplaintServiceError("Only active residents can submit complaints.", 403)

    category = db.get(Category, data.category_id)

    if category is None:
        raise ComplaintServiceError("Category was not found.", 404)

    department_id, priority = get_complaint_routing(category)
    ai_result = classify_complaint(data.title, data.description)

    complaint = Complaint(
        user_id=current_user.id,
        title=data.title,
        description=data.description,
        category_id=category.id,
        priority=priority,
        ai_category=ai_result["category"],
        ai_priority=ai_result["priority"],
        ai_confidence=ai_result["confidence"],
        status="submitted",
        latitude=data.latitude,
        longitude=data.longitude,
        location=WKTElement(
            f"POINT({data.longitude} {data.latitude})",
            srid=4326,
        ),
        address_text=data.address_text,
        department_id=department_id,
    )

    try:
        db.add(complaint)
        db.flush()

        history = StatusHistory(
            complaint_id=complaint.id,
            old_status=None,
            new_status="submitted",
            changed_by=current_user.id,
            note="Complaint submitted.",
        )
        db.add(history)
        record_audit(
            db,
            user_id=current_user.id,
            action="complaint_created",
            entity="complaint",
            entity_id=complaint.id,
        )

        db.commit()
        db.refresh(complaint)

    except SQLAlchemyError as exc:
        db.rollback()
        logger.exception("Saving complaint failed")
        raise ComplaintServiceError(
            "Could not save the complaint.",
            500,
        ) from exc

    return complaint


def retrieve_all_complaints(
    db: Session,
    current_user: User,
    page: int = 1,
    page_size: int = 20,
) -> list[Complaint]:
    if not current_user.is_active:
        raise ComplaintServiceError("The user account is inactive.", 403)
    if page < 1 or page_size < 1 or page_size > 100:
        raise ComplaintServiceError("Invalid complaint page or page size.", 400)

    offset = (page - 1) * page_size

    stmt = select(Complaint).where(Complaint.is_deleted.is_(False))
    if current_user.role == "resident":
        stmt = stmt.where(Complaint.user_id == current_user.id)
    elif current_user.role == "officer":
        if current_user.department_id is None:
            raise ComplaintServiceError("The officer is not assigned to a department.", 403)
        stmt = stmt.where(Complaint.department_id == current_user.department_id)
    elif current_user.role != "admin":
        raise ComplaintServiceError("This account cannot list complaints.", 403)

    stmt = stmt.order_by(Complaint.created_at.desc()).offset(offset).limit(page_size)

    return db.scalars(stmt).all()


def get_my_complaint(
    db: Session,
    complaint_id: int,
    current_user: User,
) -> Complaint:
    complaint = _find_user_complaint(db, complaint_id, current_user)
    return complaint


def get_complaint_detail(
    db: Session,
    complaint_id: int,
    current_user: User,
) -> ComplaintOut:
    complaint = db.get(Complaint, complaint_id)
    if complaint is None or complaint.is_deleted:
        raise ComplaintServiceError("Complaint not found.", 404)
    try:
        check_complaint_access(current_user, complaint)
    except ServiceError as exc:
        raise ComplaintServiceError(exc.message, exc.status_code) from exc

    media_records = db.scalars(
        select(ComplaintMedia)
        .where(ComplaintMedia.complaint_id == complaint.id)
        .order_by(ComplaintMedia.created_at, ComplaintMedia.id)
    ).all()
    try:
        media = [to_media_out(record) for record in media_records]
    except ServiceError as exc:
        raise ComplaintServiceError(exc.message, exc.status_code) from exc

    return ComplaintOut.model_validate(complaint).model_copy(update={"media": media})


def _find_user_complaint(
    db: Session,
    complaint_id: int,
    current_user: User,
) -> Complaint:
    if current_user.role != "resident" or not current_user.is_active:
        raise ComplaintServiceError("Only active residents can view their complaint details.", 403)
    stmt = select(Complaint).where(
        Complaint.id == complaint_id,
        Complaint.user_id == current_user.id,
        Complaint.is_deleted.is_(False),
    )
    complaint = db.scalar(stmt)
    if complaint is None:
        raise ComplaintServiceError("Complaint not found.", 404)
    return complaint