from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from models.complaint import Complaint
from models.status_history import StatusHistory
from models.user import User
from services.access import ServiceError, check_complaint_access, get_active_complaint
from services.audit_service import record_audit
from services.notification_service import create_notification

ALLOWED_STATUS_TRANSITIONS = {
    "submitted": {"assigned", "duplicate"},
    "assigned": {"in_progress", "duplicate"},
    "in_progress": {"resolved", "duplicate"},
    "resolved": {"verified", "reopened"},
    "reopened": {"in_progress", "duplicate"},
    "verified": set(),
    "duplicate": set(),
}
def change_status(
    db: Session,
    complaint: Complaint,
    new_status: str,
    changed_by: UUID | None,
    note: str | None = None,
) -> None:
    old_status = complaint.status
    allowed = ALLOWED_STATUS_TRANSITIONS.get(old_status, set())

    if new_status not in allowed:
        raise ServiceError(
            f"Cannot change status from {complaint.status} to {new_status}.",
            409,
        )

    db.add(
        StatusHistory(
            complaint_id=complaint.id,
            old_status=complaint.status,
            new_status=new_status,
            changed_by=changed_by,
            note=note,
        )
    )

    complaint.status = new_status

    if new_status == "resolved":
        complaint.resolved_at = datetime.now(timezone.utc)
    elif new_status == "reopened":
        complaint.resolved_at = None

    record_audit(
        db,
        user_id=changed_by,
        action=f"status_changed:{old_status}->{new_status}",
        entity="complaint",
        entity_id=complaint.id,
    )


def get_status_history(
    db: Session,
    complaint_id: int,
    current_user: User,
) -> list[StatusHistory]:
    complaint = get_active_complaint(db, complaint_id)
    check_complaint_access(current_user, complaint)
    return db.scalars(
        select(StatusHistory)
        .where(StatusHistory.complaint_id == complaint.id)
        .order_by(StatusHistory.created_at, StatusHistory.id)
    ).all()


def update_complaint_status(
    db: Session,
    complaint_id: int,
    new_status: str,
    current_user: User,
    note: str | None = None,
) -> Complaint:
    if not current_user.is_active or current_user.role not in ("officer", "admin"):
        raise ServiceError("Only active officers and admins can update complaint status.", 403)
    if new_status != "in_progress":
        raise ServiceError(
            "The generic status endpoint can only move complaints to in_progress.",
            400,
        )

    complaint = get_active_complaint(db, complaint_id)
    check_complaint_access(current_user, complaint)
    if complaint.status not in ("assigned", "reopened"):
        raise ServiceError(
            f"A complaint with status '{complaint.status}' cannot be moved to in_progress.",
            409,
        )

    try:
        change_status(
            db,
            complaint,
            new_status,
            current_user.id,
            note,
        )
        notify(
            db,
            complaint.user_id,
            complaint.id,
            f"The complaint status changed to {new_status}.",
        )
        db.commit()
        db.refresh(complaint)
    except ServiceError:
        db.rollback()
        raise
    except SQLAlchemyError:
        db.rollback()
        raise ServiceError("Could not update the complaint status.", 500)

    return complaint


def notify(
    db: Session,
    user_id: UUID | None,
    complaint_id: int,
    message: str,
) -> None:
    if user_id is None:
        return
    create_notification(db, user_id, complaint_id, message)
