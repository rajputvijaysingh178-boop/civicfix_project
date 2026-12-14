import logging
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from models.department import Department
from models.user import User
from schemas.department import DepartmentCreate
from schemas.user import AdminUserOut
from services.access import ServiceError
from services.audit_service import record_audit


logger = logging.getLogger(__name__)


def list_departments(db: Session, current_user: User) -> list[Department]:
    if not current_user.is_active or current_user.role != "admin":
        raise ServiceError("Only admins can manage departments.", 403)
    return db.scalars(select(Department).order_by(Department.name)).all()


def list_users(
    db: Session,
    current_user: User,
    search: str | None = None,
    page: int = 1,
    page_size: int = 50,
) -> list[AdminUserOut]:
    if not current_user.is_active or current_user.role != "admin":
        raise ServiceError("Only admins can view the user directory.", 403)
    if page < 1 or page_size < 1 or page_size > 100:
        raise ServiceError("Invalid user directory page or page size.", 400)

    statement = select(User, Department.name).outerjoin(
        Department,
        User.department_id == Department.id,
    )
    normalized_search = (search or "").strip()
    if normalized_search:
        escaped_search = (
            normalized_search.replace("\\", "\\\\")
            .replace("%", "\\%")
            .replace("_", "\\_")
        )
        search_pattern = f"%{escaped_search}%"
        statement = statement.where(
            User.name.ilike(search_pattern, escape="\\")
            | User.email.ilike(search_pattern, escape="\\")
        )

    rows = db.execute(
        statement
        .order_by(func.lower(User.name), User.email, User.id)
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    return [
        AdminUserOut(
            id=user.id,
            name=user.name,
            email=user.email,
            role=user.role,
            department_id=user.department_id,
            department_name=department_name,
            is_active=user.is_active,
        )
        for user, department_name in rows
    ]


def create_department(
    db: Session,
    current_user: User,
    data: DepartmentCreate,
) -> Department:
    if not current_user.is_active or current_user.role != "admin":
        raise ServiceError("Only admins can manage departments.", 403)

    normalized_name = data.name.strip()
    if not normalized_name:
        raise ServiceError("Department name is required.", 400)

    existing = db.scalar(
        select(Department.id).where(
            func.lower(func.trim(Department.name)) == normalized_name.lower()
        )
    )
    if existing is not None:
        raise ServiceError("A department with this name already exists.", 409)

    department = Department(
        name=normalized_name,
        description=data.description,
        contact_email=str(data.contact_email),
    )

    try:
        db.add(department)
        db.flush()
        record_audit(
            db,
            user_id=current_user.id,
            action="department_created",
            entity="department",
            entity_id=department.id,
        )
        db.commit()
        db.refresh(department)
        return department
    except SQLAlchemyError as exc:
        db.rollback()
        logger.exception("Creating department failed")
        raise ServiceError("Could not create the department.", 500) from exc


def update_user_role(
    db: Session,
    current_user: User,
    user_id: UUID,
    role: str,
    department_id: int | None,
) -> User:
    if not current_user.is_active or current_user.role != "admin":
        raise ServiceError("Only admins can change user roles.", 403)

    user = db.get(User, user_id)
    if user is None:
        raise ServiceError("User was not found.", 404)

    if user.role == "admin" and user.is_active and role != "admin":
        active_admin_count = db.scalar(
            select(func.count())
            .select_from(User)
            .where(
                User.role == "admin",
                User.is_active.is_(True),
            )
        )
        if active_admin_count == 1:
            raise ServiceError(
                "The only active admin cannot be changed to another role.",
                409,
            )

    if role == "officer":
        if department_id is None:
            raise ServiceError("A department is required when assigning the officer role.", 400)
        department = db.get(Department, department_id)
        if department is None:
            raise ServiceError("Department was not found.", 404)
        user.department_id = department.id

    old_role = user.role
    user.role = role

    try:
        record_audit(
            db,
            user_id=current_user.id,
            action=f"user_role_changed:{old_role}->{role}",
            entity="user",
            entity_id=user.id,
        )
        db.commit()
        db.refresh(user)
        return user
    except SQLAlchemyError as exc:
        db.rollback()
        logger.exception("Changing user role failed")
        raise ServiceError("Could not change the user role.", 500) from exc
