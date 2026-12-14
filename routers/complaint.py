from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from database import get_db
from dependencies.auth import get_current_user, require_roles
from models.user import User
from schemas.common import Message
from schemas.complaint import (
    ComplaintCreate,
    ComplaintFilter,
    ComplaintOut,
    StatusHistoryOut,
)
from schemas.duplicate import DuplicateCandidate, DuplicateCheckRequest
from schemas.media import MediaOut
from schemas.support import SupportResponse
from schemas.verification import CitizenConfirm
from services import complaint_service, duplicate_service, media_service, verification_service
from services.access import ServiceError


router = APIRouter(prefix="/complaints", tags=["complaints"])


def _http_error(exc) -> HTTPException:
    return HTTPException(status_code=exc.status_code, detail=exc.message)


@router.post("", response_model=ComplaintOut, status_code=status.HTTP_201_CREATED)
def create_complaint(
    data: ComplaintCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("resident")),
):
    try:
        return complaint_service.create_complaint(data, db, current_user)
    except complaint_service.ComplaintServiceError as exc:
        raise _http_error(exc) from exc


@router.post("/check-duplicates", response_model=list[DuplicateCandidate])
def check_duplicates(
    data: DuplicateCheckRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Call this before submitting: returns similar open complaints nearby."""
    return duplicate_service.find_candidates(db, data)


@router.get("", response_model=list[ComplaintOut])
def list_complaints(
    page: int = 1,
    page_size: int = 20,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return complaint_service.retrieve_all_complaints(
            db,
            current_user,
            page,
            page_size,
        )
    except complaint_service.ComplaintServiceError as exc:
        raise _http_error(exc) from exc


@router.get("/{complaint_id}", response_model=ComplaintOut)
def get_complaint(
    complaint_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return complaint_service.get_complaint_detail(
            db,
            complaint_id,
            current_user,
        )
    except complaint_service.ComplaintServiceError as exc:
        raise _http_error(exc) from exc


@router.get("/{complaint_id}/history", response_model=list[StatusHistoryOut])
def get_complaint_history(
    complaint_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        from services.status_service import get_status_history

        return get_status_history(db, complaint_id, current_user)
    except ServiceError as exc:
        raise _http_error(exc) from exc


@router.post("/{complaint_id}/photos/before", response_model=MediaOut)
def upload_before_photo(
    complaint_id: int,
    photo: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("resident")),
):
    try:
        return media_service.add_before_photo(
            db,
            complaint_id,
            current_user,
            photo.file.read(),
        )
    except ServiceError as exc:
        raise _http_error(exc) from exc


@router.post("/{complaint_id}/support", response_model=SupportResponse)
def support_complaint(
    complaint_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("resident")),
):
    try:
        return duplicate_service.support_complaint(
            db,
            complaint_id,
            current_user,
        )
    except ServiceError as exc:
        raise _http_error(exc) from exc


@router.post("/{complaint_id}/confirm-resolution", response_model=Message)
def confirm_resolution(
    complaint_id: int,
    data: CitizenConfirm,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("resident")),
):
    try:
        return verification_service.confirm_resolution(
            db,
            complaint_id,
            current_user,
            data,
        )
    except ServiceError as exc:
        raise _http_error(exc) from exc

