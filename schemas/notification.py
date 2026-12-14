from pydantic import BaseModel, ConfigDict
from datetime import datetime
from uuid import UUID


class NotificationCreate(BaseModel):
    user_id: UUID
    complaint_id: int | None = None
    message: str


class NotificationUpdate(BaseModel):
    is_read: bool


class NotificationOut(BaseModel):
    id: int
    user_id: UUID
    complaint_id: int | None = None
    message: str
    is_read: bool
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)