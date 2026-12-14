from sqlalchemy import select
from sqlalchemy.orm import Session

from models.category import Category
from models.complaint import Complaint
from models.department import Department
from schemas.analytics import DepartmentPerformanceOut, SummaryOut
from models.user import User
from services.access import ServiceError


COMPLAINT_STATUSES = (
    "submitted",
    "assigned",
    "in_progress",
    "resolved",
    "verified",
    "reopened",
    "duplicate",
)


def get_summary(db: Session, current_user: User) -> SummaryOut:
    if not current_user.is_active or current_user.role not in ("officer", "admin"):
        raise ServiceError("Only officers and admins can view analytics.", 403)
    if current_user.role == "officer" and current_user.department_id is None:
        raise ServiceError("The officer is not assigned to a department.", 403)

    categories = db.scalars(select(Category).order_by(Category.name)).all()
    department_query = select(Department).order_by(Department.name)
    if current_user.role == "officer":
        department_query = department_query.where(
            Department.id == current_user.department_id
        )
    departments = db.scalars(department_query).all()

    totals_by_status = {status: 0 for status in COMPLAINT_STATUSES}
    totals_by_category = {category.name: 0 for category in categories}
    per_department_counts = {department.name: 0 for department in departments}
    per_department_counts["Unassigned"] = 0

    resolution_hours: list[float] = []

    category_names = {category.id: category.name for category in categories}
    department_names = {department.id: department.name for department in departments}

    complaint_query = select(Complaint).where(Complaint.is_deleted.is_(False))
    if current_user.role == "officer":
        complaint_query = complaint_query.where(
            Complaint.department_id == current_user.department_id
        )
    complaints = db.scalars(complaint_query).all()

    for complaint in complaints:
        if complaint.status in totals_by_status:
            totals_by_status[complaint.status] += 1

        category_name = category_names.get(complaint.category_id)
        if category_name is not None:
            totals_by_category[category_name] += 1

        department_name = department_names.get(complaint.department_id)
        if department_name is not None:
            per_department_counts[department_name] += 1
        elif current_user.role == "admin":
            per_department_counts["Unassigned"] += 1

        if complaint.resolved_at is not None:
            resolution_seconds = (
                complaint.resolved_at - complaint.created_at
            ).total_seconds()
            if resolution_seconds >= 0:
                resolution_hours.append(resolution_seconds / 3600)

    avg_resolution_time_hours = (
        sum(resolution_hours) / len(resolution_hours)
        if resolution_hours
        else None
    )

    return SummaryOut(
        totals_by_status=totals_by_status,
        totals_by_category=totals_by_category,
        avg_resolution_time_hours=avg_resolution_time_hours,
        per_department_counts=per_department_counts,
    )


def get_department_performance(
    db: Session,
    current_user: User,
    department_id: int | None = None,
) -> list[DepartmentPerformanceOut]:
    if not current_user.is_active or current_user.role not in ("officer", "admin"):
        raise ServiceError("Only officers and admins can view department performance.", 403)

    if current_user.role == "officer":
        if current_user.department_id is None:
            raise ServiceError("The officer is not assigned to a department.", 403)
        if department_id is not None and department_id != current_user.department_id:
            raise ServiceError("You cannot view another department's performance.", 403)
        department_id = current_user.department_id

    department_query = select(Department).order_by(Department.name)
    if department_id is not None:
        department_query = department_query.where(Department.id == department_id)
    departments = db.scalars(department_query).all()

    results: list[DepartmentPerformanceOut] = []
    for department in departments:
        complaint_query = select(Complaint).where(
            Complaint.is_deleted.is_(False),
            Complaint.department_id == department.id,
            Complaint.resolved_at.is_not(None),
        )
        complaints = db.scalars(complaint_query).all()

        resolution_hours: list[float] = []
        for complaint in complaints:
            resolution_seconds = (
                complaint.resolved_at - complaint.created_at
            ).total_seconds()
            if resolution_seconds >= 0:
                resolution_hours.append(resolution_seconds / 3600)

        results.append(
            DepartmentPerformanceOut(
                department_id=department.id,
                department_name=department.name,
                resolved_complaint_count=len(resolution_hours),
                avg_resolution_time_hours=(
                    sum(resolution_hours) / len(resolution_hours)
                    if resolution_hours
                    else None
                ),
            )
        )

    return results