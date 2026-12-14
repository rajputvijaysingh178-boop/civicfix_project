from sqlalchemy.orm import Session

from models.complaint import Complaint
from models.user import User

class ServiceError(Exception):
    """Shared error type that routers can turn into HTTP responses."""

    def __init__(self, message: str, status_code: int):
        self.message = message
        self.status_code = status_code
        super().__init__(message)


def get_active_complaint(db: Session, complaint_id: int) -> Complaint:
    complaint = db.get(Complaint, complaint_id)

    if complaint is None or complaint.is_deleted:
        raise ServiceError("Complaint was not found.", 404)

    return complaint


def check_complaint_access(user: User, complaint: Complaint) -> None:
    """Residents can see their own complaints; officers are department-scoped."""
    if not user.is_active:
        raise ServiceError("This account is inactive.", 403)

    if user.role == "admin":
        return
    if user.role == "resident":
        if complaint.user_id != user.id:
            raise ServiceError("You can only access your own complaints.", 403)
        return
    if user.role == "officer":
        check_department_access(user, complaint)
        return
    raise ServiceError("This account does not have permission to access complaints.", 403)


def check_department_access(user: User, complaint: Complaint) -> None:
    """Admins can access all complaints; officers can access their department's."""

    if not user.is_active:
        raise ServiceError("This account is inactive.", 403)

    if user.role == "admin":
        return

    if (
        user.role != "officer"
        or user.department_id is None
        or complaint.department_id is None
        or user.department_id != complaint.department_id
    ):
        raise ServiceError("This complaint belongs to another department.", 403)