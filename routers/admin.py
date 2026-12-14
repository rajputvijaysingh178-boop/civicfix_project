from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from database import get_db
from dependencies.auth import require_roles
from models.user import User
from schemas.category import (
    CategoryCreate,
    CategoryOut,
    CategoryRoutingUpdate,
    RoutedUnassignedComplaintsOut,
)
from schemas.department import DepartmentCreate, DepartmentOut
from schemas.user import AdminUserOut, RoleUpdate, UserOut
from services import admin_service, category_service
from services.access import ServiceError


router = APIRouter(prefix="/admin", tags=["admin"])


@router.post("/categories", response_model=CategoryOut, status_code=201)
def create_category(
    data: CategoryCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    try:
        return category_service.create_category(db, current_user, data)
    except ServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.patch(
    "/categories/{category_id}/department",
    response_model=CategoryOut,
)
def update_category_department(
    category_id: int,
    data: CategoryRoutingUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    try:
        return category_service.update_category_department(
            db,
            current_user,
            category_id,
            data,
        )
    except ServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.post(
    "/categories/{category_id}/route-unassigned",
    response_model=RoutedUnassignedComplaintsOut,
)
def route_unassigned_complaints(
    category_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    try:
        return category_service.route_unassigned_complaints(
            db,
            current_user,
            category_id,
        )
    except ServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.get("/users", response_model=list[AdminUserOut])
def list_users(
    search: str | None = Query(default=None, max_length=255),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    try:
        return admin_service.list_users(
            db,
            current_user,
            search,
            page,
            page_size,
        )
    except ServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.get("/departments", response_model=list[DepartmentOut])
def list_departments(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    try:
        return admin_service.list_departments(db, current_user)
    except ServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.post("/departments", response_model=DepartmentOut, status_code=201)
def create_department(
    data: DepartmentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    try:
        return admin_service.create_department(db, current_user, data)
    except ServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.patch("/users/{user_id}/role", response_model=UserOut)
def update_user_role(
    user_id: UUID,
    data: RoleUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    try:
        return admin_service.update_user_role(
            db,
            current_user,
            user_id,
            data.role,
            data.department_id,
        )
    except ServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc
