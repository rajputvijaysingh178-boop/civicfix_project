from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.orm import Session

from database import get_db
from dependencies.auth import require_roles
from models.user import User
from schemas.complaint_assistant import ComplaintAssistantOut
from services.access import ServiceError
from services.complaint_assistant_service import analyze_resident_complaint
from utils.files import MAX_UPLOAD_BYTES


router = APIRouter(prefix="/resident/complaint-assistant", tags=["complaint assistant"])


@router.post("/analyze", response_model=ComplaintAssistantOut)
def analyze_complaint(
    session_id: UUID = Form(...),
    description: str = Form(default="", max_length=1000),
    image: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("resident")),
):
    image_bytes = image.file.read(MAX_UPLOAD_BYTES + 1)
    if len(image_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="The image is too large.")
    try:
        return analyze_resident_complaint(
            db,
            current_user,
            session_id,
            description,
            image_bytes,
        )
    except ServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc
    finally:
        del image_bytes
