import logging

from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from models.media import ComplaintMedia
from models.complaint import Complaint
from models.user import User
from schemas.media import MediaOut
from services.audit_service import record_audit
from services.access import ServiceError
from utils.files import FileError, extract_gps, sha256_hex, validate_image_bytes
from utils.storage import (
    PrivateStorageError,
    create_private_image_url,
    delete_private_image,
    upload_private_image,
)


logger = logging.getLogger(__name__)

MAX_BEFORE_PHOTOS = 5


def to_media_out(media: ComplaintMedia) -> MediaOut:
    try:
        url = create_private_image_url(media.storage_path)
    except PrivateStorageError as exc:
        raise ServiceError(str(exc), 503) from exc
    return MediaOut(
        id=media.id,
        url=url,
        kind=media.kind,
        created_at=media.created_at,
    )


def add_before_photo(db: Session, complaint_id: int, user: User, data: bytes) -> MediaOut:
    """The citizen who made the complaint attaches a 'before' photo."""
    if not user.is_active or user.role != "resident":
        raise ServiceError("Only active residents can add complaint photos.", 403)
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
    if complaint.user_id != user.id:
        raise ServiceError("You can only add photos to your own complaints.", 403)

    count = db.scalar(
        select(func.count()).select_from(ComplaintMedia).where(
            ComplaintMedia.complaint_id == complaint.id, ComplaintMedia.kind == "before"
        )
    )
    if count >= MAX_BEFORE_PHOTOS:
        raise ServiceError(f"You can add at most {MAX_BEFORE_PHOTOS} photos.", 400)

    try:
        ext = validate_image_bytes(data)
    except FileError as exc:
        raise ServiceError(exc.message, exc.status_code) from exc

    gps = extract_gps(data)
    try:
        storage_path = upload_private_image(data, ext, complaint.id, "before")
    except PrivateStorageError as exc:
        raise ServiceError(str(exc), 503) from exc

    media = ComplaintMedia(
        complaint_id=complaint.id,
        storage_path=storage_path,
        content_hash=sha256_hex(data),
        kind="before",
        uploaded_by=user.id,
        captured_lat=gps[0] if gps else None,
        captured_lng=gps[1] if gps else None,
    )
    try:
        db.add(media)
        db.flush()
        record_audit(
            db,
            user_id=user.id,
            action="media_uploaded:before",
            entity="complaint_media",
            entity_id=media.id,
        )
        db.commit()
        db.refresh(media)
    except SQLAlchemyError as exc:
        db.rollback()
        try:
            delete_private_image(storage_path)
        except PrivateStorageError:
            logger.exception("Could not clean up an uncommitted media upload")
        logger.exception("Saving complaint media failed")
        raise ServiceError("Could not save the complaint photo.", 500) from exc
    return to_media_out(media)
