import logging
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from models.complaint import Complaint
from models.user import User
from schemas.complaint import ComplaintFilter
from services.access import ServiceError, check_department_access, get_active_complaint
from services.audit_service import record_audit
from services.status_service import change_status, notify


ACTIVE_STATUSES = ("submitted", "assigned", "in_progress", "reopened")
logger = logging.getLogger(__name__)


def list_authority_complaints(
    db: Session,
    current_user: User,
    filters: ComplaintFilter | None = None,
) -> list[Complaint]:
    """List complaints visible to an officer or admin."""
    if not current_user.is_active or current_user.role not in ("officer", "admin"):
        raise ServiceError("Only officers and admins can view the authority queue.", 403)

    filters = filters or ComplaintFilter()
    stmt = select(Complaint).where(Complaint.is_deleted.is_(False))

    if current_user.role == "officer":
        if current_user.department_id is None:
            raise ServiceError("The officer is not assigned to a department.", 403)
        stmt = stmt.where(Complaint.department_id == current_user.department_id)
    elif filters.department_id is not None:
        stmt = stmt.where(Complaint.department_id == filters.department_id)

    if filters.status is not None:
        stmt = stmt.where(Complaint.status == filters.status)
    else:
        stmt = stmt.where(Complaint.status.in_(ACTIVE_STATUSES))

    if filters.category_id is not None:
        stmt = stmt.where(Complaint.category_id == filters.category_id)
    if filters.priority is not None:
        stmt = stmt.where(Complaint.priority == filters.priority)
    if filters.date_from is not None:
        stmt = stmt.where(Complaint.created_at >= filters.date_from)
    if filters.date_to is not None:
        stmt = stmt.where(Complaint.created_at <= filters.date_to)
    if filters.min_latitude is not None:
        stmt = stmt.where(Complaint.latitude >= filters.min_latitude)
    if filters.max_latitude is not None:
        stmt = stmt.where(Complaint.latitude <= filters.max_latitude)
    if filters.min_longitude is not None:
        stmt = stmt.where(Complaint.longitude >= filters.min_longitude)
    if filters.max_longitude is not None:
        stmt = stmt.where(Complaint.longitude <= filters.max_longitude)

    offset = (filters.page - 1) * filters.page_size
    stmt = (
        stmt.order_by(Complaint.created_at.desc())
        .offset(offset)
        .limit(filters.page_size)
    )

    return db.scalars(stmt).all()


def assign_complaint(
    db: Session,
    complaint_id: int,
    officer_id: UUID,
    current_user: User,
) -> Complaint:
    """Assign a submitted or already assigned complaint to an active department officer."""
    if not current_user.is_active or current_user.role not in ("officer", "admin"):
        raise ServiceError("Only officers and admins can assign complaints.", 403)

    complaint = get_active_complaint(db, complaint_id)
    check_department_access(current_user, complaint)

    if complaint.status not in ("submitted", "assigned"):
        raise ServiceError(
            f"A complaint with status '{complaint.status}' cannot be assigned.",
            409,
        )

    officer = db.get(User, officer_id)
    if (
        officer is None
        or not officer.is_active
        or officer.role != "officer"
    ):
        raise ServiceError("The selected officer is not active.", 404)
    if complaint.department_id is None:
        raise ServiceError("The complaint is not assigned to a department.", 409)
    if officer.department_id != complaint.department_id:
        raise ServiceError(
            "The selected officer belongs to a different department.",
            400,
        )

    try:
        complaint.assigned_to = officer.id

        if complaint.status == "submitted":
            change_status(
                db,
                complaint,
                "assigned",
                current_user.id,
                f"Assigned to officer #{officer.id}.",
            )

        record_audit(
            db,
            user_id=current_user.id,
            action=f"complaint_assigned:officer:{officer.id}",
            entity="complaint",
            entity_id=complaint.id,
        )

        notify(
            db,
            complaint.user_id,
            complaint.id,
            "Your complaint was assigned to an officer in the department.",
        )
        notify(
            db,
            officer.id,
            complaint.id,
            f"Complaint #{complaint.id} was assigned to you.",
        )

        db.commit()
        db.refresh(complaint)
        return complaint
    except SQLAlchemyError as exc:
        db.rollback()
        logger.exception("Assigning complaint failed")
        raise ServiceError("Could not assign the complaint.", 500) from exc
