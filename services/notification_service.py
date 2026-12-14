from uuid import UUID

from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from models.notification import Notification
from services.access import ServiceError
from services.audit_service import record_audit


def create_notification(
    db: Session,
    user_id: UUID,
    complaint_id: int | None,
    message: str,
) -> Notification:
    notification = Notification(
        user_id=user_id,
        complaint_id=complaint_id,
        message=message,
    )
    db.add(notification)
    db.flush()
    return notification


def get_notification(db: Session, user_id: UUID) -> list[Notification]:
    stmt = (
        select(Notification)
        .where(Notification.user_id == user_id)
        .order_by(Notification.created_at.desc(), Notification.id.desc())
    )
    return db.scalars(stmt).all()


def get_notification_by_id(
    db: Session,
    notification_id: int,
    user_id: UUID,
) -> Notification:
    stmt = select(Notification).where(
        Notification.id == notification_id,
        Notification.user_id == user_id,
    )
    notification = db.scalar(stmt)
    if notification is None:
        raise ServiceError("Notification was not found.", 404)
    return notification


def mark_as_read(
    db: Session,
    notification_id: int,
    user_id: UUID,
) -> Notification:
    notification = get_notification_by_id(db, notification_id, user_id)
    if not notification.is_read:
        notification.is_read = True
        record_audit(
            db,
            user_id=user_id,
            action="notification_marked_read",
            entity="notification",
            entity_id=notification.id,
        )
    try:
        db.commit()
        db.refresh(notification)
    except SQLAlchemyError as exc:
        db.rollback()
        raise ServiceError("Could not mark the notification as read.", 500) from exc
    return notification
