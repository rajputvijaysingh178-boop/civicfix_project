from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.orm import Session

from database import get_db
from dependencies.auth import require_roles
from models.user import User
from schemas.common import Message
from schemas.complaint import AssignRequest, ComplaintFilter, ComplaintOut, StatusUpdate
from schemas.duplicate import MergeRequest
from schemas.verification import VerificationOut
from services import (
    authority_service,
    duplicate_service,
    status_service,
    verification_service,
)
from services.access import ServiceError
router = APIRouter(prefix="/authority", tags=["authority"])


@router.get("/complaints", response_model=list[ComplaintOut])
def list_complaints(
    status: Literal[
        "submitted",
        "assigned",
        "in_progress",
        "resolved",
        "verified",
        "reopened",
        "duplicate",
    ] | None = None,
    category_id: int | None = None,
    priority: str | None = None,
    department_id: int | None = None,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    page: int = 1,
    page_size: int = 20,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("officer", "admin")),
):
    filters = ComplaintFilter(
        status=status,
        category_id=category_id,
        priority=priority,
        department_id=department_id,
        date_from=date_from,
        date_to=date_to,
        page=page,
        page_size=page_size,
    )
    try:
        return authority_service.list_authority_complaints(
            db,
            current_user,
            filters,
        )
    except ServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.post("/complaints/{complaint_id}/assign", response_model=ComplaintOut)
def assign_complaint(
    complaint_id: int,
    data: AssignRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("officer", "admin")),
):
    try:
        return authority_service.assign_complaint(
            db,
            complaint_id,
            data.officer_id,
            current_user,
        )
    except ServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.patch("/complaints/{complaint_id}/status", response_model=ComplaintOut)
def update_complaint_status(
    complaint_id: int,
    data: StatusUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("officer", "admin")),
):
    try:
        return status_service.update_complaint_status(
            db,
            complaint_id,
            data.new_status,
            current_user,
            data.note,
        )
    except ServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

@router.post("/complaints/{complaint_id}/resolve",response_model=VerificationOut)
def resolve_complaint(complaint_id:int, photo: UploadFile = File(..., description="After photo of the repaired spot"),
    note: str | None = Form(default=None, max_length=1000),
    photo_lat: float | None = Form(default=None, ge=-90, le=90),
    photo_lng: float | None = Form(default=None, ge=-180, le=180),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("officer", "admin")),
):
    try:
        return verification_service.resolve_complaint(
            db, complaint_id, current_user, note, photo.file.read(), photo_lat, photo_lng
        )
    except ServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

@router.post("/complaints/{complaint_id}/merge", response_model=Message)
def merge_complaint(
    complaint_id: int,
    data: MergeRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("officer", "admin")),
):
    try:
        return duplicate_service.merge_duplicate(db, complaint_id, data.master_complaint_id, current_user)
    except ServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc
