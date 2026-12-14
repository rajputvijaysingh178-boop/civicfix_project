from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from models.user import User
from schemas.notification import NotificationOut

from services.notification_service import (
    get_notification,
    get_notification_by_id,
    mark_as_read
)

from database import get_db
from dependencies.auth import get_current_user
from services.access import ServiceError

router = APIRouter(
    prefix="/notifications",
    tags=["Notifications"]
)
@router.get("/",response_model=list[NotificationOut])
def read(db:Session=Depends(get_db),current_user:User=Depends(get_current_user)):
    return get_notification(db,current_user.id)


@router.get("/{notification_id}",response_model=NotificationOut)
def read_id(notification_id:int,db:Session=Depends(get_db),current_user:User=Depends(get_current_user)):
    try:
        return get_notification_by_id(db,notification_id,current_user.id)
    except ServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.patch(
    "/{notification_id}/read",
    response_model=NotificationOut
)
def update_notification(
    notification_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    try:
        return mark_as_read(
            db, notification_id, current_user.id)
    except ServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc