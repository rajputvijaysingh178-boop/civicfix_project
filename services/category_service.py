import logging

from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from models.category import Category
from models.complaint import Complaint
from models.department import Department
from models.user import User
from schemas.category import (
    CategoryCreate,
    CategoryRoutingUpdate,
    RoutedUnassignedComplaintsOut,
)
from services.access import ServiceError
from services.audit_service import record_audit


logger = logging.getLogger(__name__)


def get_all_category(db: Session) -> list[Category]:
    stmt=select(Category).order_by(Category.name)
    return db.scalars(stmt).all()


def get_category(db: Session, category_id: int) -> Category | None:
    return db.get(Category, category_id)


def create_category(
    db: Session,
    current_user: User,
    data: CategoryCreate,
) -> Category:
    if not current_user.is_active or current_user.role != "admin":
        raise ServiceError("Only admins can create categories.", 403)

    normalized_name = data.name.strip()
    if not normalized_name:
        raise ServiceError("Category name is required.", 400)

    existing = db.scalar(
        select(Category.id).where(
            func.lower(func.trim(Category.name)) == normalized_name.lower()
        )
    )
    if existing is not None:
        raise ServiceError("A category with this name already exists.", 409)

    category = Category(name=normalized_name, default_department_id=None)
    try:
        db.add(category)
        db.flush()
        record_audit(
            db,
            user_id=current_user.id,
            action="category_created",
            entity="category",
            entity_id=category.id,
        )
        db.commit()
        db.refresh(category)
        return category
    except SQLAlchemyError as exc:
        db.rollback()
        logger.exception("Creating category failed")
        raise ServiceError("Could not create the category.", 500) from exc


def update_category_department(
    db: Session,
    current_user: User,
    category_id: int,
    data: CategoryRoutingUpdate,
) -> Category:
    if not current_user.is_active or current_user.role != "admin":
        raise ServiceError("Only admins can change category routing.", 403)

    category = db.get(Category, category_id)
    if category is None:
        raise ServiceError("Category was not found.", 404)

    department_id = data.default_department_id
    if department_id is not None and db.get(Department, department_id) is None:
        raise ServiceError("Department was not found.", 404)

    old_department_id = category.default_department_id
    if old_department_id == department_id:
        return category

    try:
        category.default_department_id = department_id
        record_audit(
            db,
            user_id=current_user.id,
            action=f"category_department_changed:{old_department_id}->{department_id}",
            entity="category",
            entity_id=category.id,
        )
        db.commit()
        db.refresh(category)
        return category
    except SQLAlchemyError as exc:
        db.rollback()
        logger.exception("Updating category routing failed")
        raise ServiceError("Could not update category routing.", 500) from exc


def route_unassigned_complaints(
    db: Session,
    current_user: User,
    category_id: int,
) -> RoutedUnassignedComplaintsOut:
    if not current_user.is_active or current_user.role != "admin":
        raise ServiceError("Only admins can route existing complaints.", 403)

    category = db.get(Category, category_id)
    if category is None:
        raise ServiceError("Category was not found.", 404)
    if category.default_department_id is None:
        raise ServiceError("Assign a department to this category first.", 409)

    try:
        complaints = db.scalars(
            select(Complaint)
            .where(
                Complaint.category_id == category.id,
                Complaint.department_id.is_(None),
                Complaint.assigned_to.is_(None),
                Complaint.is_deleted.is_(False),
                Complaint.resolved_at.is_(None),
                Complaint.status.in_(("submitted", "reopened")),
            )
            .with_for_update()
        ).all()

        for complaint in complaints:
            complaint.department_id = category.default_department_id

        if complaints:
            record_audit(
                db,
                user_id=current_user.id,
                action=f"unassigned_complaints_routed:{len(complaints)}",
                entity="category",
                entity_id=category.id,
            )
        db.commit()
    except SQLAlchemyError as exc:
        db.rollback()
        logger.exception("Routing unassigned complaints failed")
        raise ServiceError("Could not route unassigned complaints.", 500) from exc

    return RoutedUnassignedComplaintsOut(
        category_id=category.id,
        department_id=category.default_department_id,
        routed_count=len(complaints),
    )

