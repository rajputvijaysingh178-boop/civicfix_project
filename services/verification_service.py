import logging
import os

from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from ai_hooks.image_checker import verify_fix
from models.category import Category
from models.media import ComplaintMedia
from models.user import User
from models.verification import ResolutionVerification
from schemas.common import Message
from schemas.verification import CitizenConfirm, VerificationOut
from services.access import ServiceError, check_department_access, get_active_complaint
from services.audit_service import record_audit
from services.status_service import change_status, notify
from utils.files import FileError, extract_gps, sha256_hex, validate_image_bytes
from utils.geo import haversine_m
from utils.storage import (
    PrivateStorageError,
    delete_private_image,
    upload_private_image,
)

logger = logging.getLogger(__name__)

MAX_DISTANCE_M = float(os.getenv("VERIFY_MAX_DISTANCE_M", "100"))
RESOLVABLE_STATUSES = ("assigned", "in_progress", "reopened")


def resolve_complaint(
    db: Session,
    complaint_id: int,
    officer: User,
    note: str | None,
    photo: bytes,
    photo_lat: float | None = None,
    photo_lng: float | None = None,
) -> VerificationOut:
    """Officer resolves with an after-photo. Runs the checks, then asks the citizen to confirm."""
    if not officer.is_active or officer.role not in ("officer", "admin"):
        raise ServiceError("Only active officers and admins can resolve complaints.", 403)
    complaint = get_active_complaint(db, complaint_id)
    check_department_access(officer, complaint)

    if complaint.status not in RESOLVABLE_STATUSES:
        raise ServiceError(f"A complaint that is '{complaint.status}' cannot be resolved.", 400)

    # 1. The photo must be a real image.
    try:
        ext = validate_image_bytes(photo)
    except FileError as exc:
        raise ServiceError(exc.message, exc.status_code) from exc

    # 2. The same photo must not have been used before (fake or reused 'after' photos).
    photo_hash = sha256_hex(photo)
    reused = db.scalar(select(ComplaintMedia.id).where(ComplaintMedia.content_hash == photo_hash).limit(1))
    if reused is not None:
        raise ServiceError("This photo was already used. Please upload a new photo of the repaired spot.", 409)

    # 3. The photo must be taken near the complaint (form values first, then the photo's own GPS).
    if photo_lat is None or photo_lng is None:
        gps = extract_gps(photo)
        photo_lat, photo_lng = gps if gps else (None, None)

    location_note = "Photo location was not provided."
    if photo_lat is not None and photo_lng is not None:
        if not (-90 <= photo_lat <= 90 and -180 <= photo_lng <= 180):
            raise ServiceError("The photo coordinates are invalid.", 400)
        distance = haversine_m(complaint.latitude, complaint.longitude, photo_lat, photo_lng)
        if distance > MAX_DISTANCE_M:
            raise ServiceError(
                f"The photo was taken {round(distance)} m from the complaint location "
                f"(limit {round(MAX_DISTANCE_M)} m).",
                400,
            )
        location_note = f"Photo taken {round(distance)} m from the complaint location."

    # 4. Save the photo, then compare with the before photo (AI or rules, see ai/image_checker.py).
    try:
        storage_path = upload_private_image(photo, ext, complaint.id, "after")
    except PrivateStorageError as exc:
        raise ServiceError(str(exc), 503) from exc

    after = ComplaintMedia(
        complaint_id=complaint.id,
        storage_path=storage_path,
        content_hash=photo_hash,
        kind="after",
        uploaded_by=officer.id,
        captured_lat=photo_lat,
        captured_lng=photo_lng,
    )
    try:
        db.add(after)
        db.flush()

        before = db.scalars(
            select(ComplaintMedia)
            .where(
                ComplaintMedia.complaint_id == complaint.id,
                ComplaintMedia.kind == "before",
            )
            .order_by(ComplaintMedia.created_at)
            .limit(1)
        ).first()
        category = db.get(Category, complaint.category_id)

        try:
            result = verify_fix(
                before.storage_path if before else None,
                after.storage_path,
                complaint.title,
                category.name if category else "other",
            )
            if (
                result.get("method") not in ("manual", "ai")
                or result.get("verdict") not in ("fixed", "not_fixed", "unclear")
                or not isinstance(result.get("reason"), str)
                or (
                    result.get("confidence") is not None
                    and not 0 <= result["confidence"] <= 1
                )
            ):
                raise ValueError("The verification provider returned an invalid result.")
        except Exception:
            logger.exception(
                "Advisory resolution verification failed; requiring manual review"
            )
            result = {
                "method": "manual",
                "verdict": "unclear",
                "confidence": 0.0,
                "reason": "Automated verification failed; manual review is required.",
            }
        reason = f"{result['reason']} {location_note}".strip()

        db.add(
            ResolutionVerification(
                complaint_id=complaint.id,
                after_media_id=after.id,
                method=result["method"],
                verdict=result["verdict"],
                confidence=result["confidence"],
                reason=reason,
            )
        )

        # A citizen always has the final say on the resolution.
        record_audit(
            db,
            user_id=officer.id,
            action="media_uploaded:after",
            entity="complaint_media",
            entity_id=after.id,
        )
        change_status(db, complaint, "resolved", officer.id, note or "Marked as resolved by officer.")
        notify(db, complaint.user_id, complaint.id, "Your complaint was marked as resolved. Please confirm the fix.")
        db.commit()
    except SQLAlchemyError as exc:
        db.rollback()
        try:
            delete_private_image(storage_path)
        except PrivateStorageError:
            logger.exception("Could not clean up an uncommitted resolution photo")
        logger.exception("Saving complaint resolution failed")
        raise ServiceError("Could not save the complaint resolution.", 500) from exc

    return VerificationOut(
        verdict=result["verdict"],
        confidence=result["confidence"],
        reason=reason,
        needs_citizen_confirmation=True,
    )


def confirm_resolution(db: Session, complaint_id: int, user: User, data: CitizenConfirm) -> Message:
    """The citizen who reported the issue confirms (VERIFIED) or rejects (REOPENED) the fix."""
    if not user.is_active or user.role != "resident":
        raise ServiceError("Only active residents can confirm a resolution.", 403)
    complaint = get_active_complaint(db, complaint_id)
    if complaint.user_id != user.id:
        raise ServiceError("Only the citizen who reported this can confirm the fix.", 403)
    if complaint.status != "resolved":
        raise ServiceError("This complaint is not waiting for confirmation.", 400)

    verification = db.scalars(
        select(ResolutionVerification)
        .where(ResolutionVerification.complaint_id == complaint.id)
        .order_by(ResolutionVerification.created_at.desc())
        .limit(1)
    ).first()
    if verification is not None:
        answer = "confirmed" if data.confirmed else "rejected"
        verification.citizen_response = f"{answer}: {data.comment}" if data.comment else answer

    if data.confirmed:
        change_status(db, complaint, "verified", user.id, data.comment or "Citizen confirmed the fix.")
        message = "Thank you. The complaint is now verified."
    else:
        change_status(db, complaint, "reopened", user.id, data.comment or "Citizen says the issue is not fixed.")
        notify(db, complaint.assigned_to, complaint.id, "The citizen rejected the fix. The complaint was reopened.")
        message = "The complaint was reopened and sent back to the authority."

    try:
        db.commit()
    except SQLAlchemyError as exc:
        db.rollback()
        logger.exception("Saving citizen resolution confirmation failed")
        raise ServiceError("Could not save the resolution confirmation.", 500) from exc
    return Message(message=message)
