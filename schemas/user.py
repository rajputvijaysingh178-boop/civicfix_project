from pydantic import BaseModel, ConfigDict, EmailStr, Field
from uuid import UUID
from typing import Literal
Role = Literal["resident", "officer", "admin"]

class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    
    id:UUID
    name:str
    email:EmailStr
    role:str
    department_id:int | None = None


class AdminUserOut(BaseModel):
    id: UUID
    name: str
    email: EmailStr
    role: Role
    department_id: int | None
    department_name: str | None
    is_active: bool


class RoleUpdate(BaseModel):
    role: Role
    department_id: int | None = Field(default=None, gt=0)