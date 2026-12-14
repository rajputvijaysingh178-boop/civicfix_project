from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from database import get_db
from dependencies.auth import require_roles
from models.user import User
from schemas.analytics import (
    DepartmentPerformanceOut,
    HotspotOut,
    SummaryOut,
)
from services import analytics_service, hotspot_service
from services.access import ServiceError

router = APIRouter(prefix="/analytics", tags=["analytics"])
@router.get("/hotspots", response_model=list[HotspotOut])
def get_hotspots(
    category_id: int | None = Query(default=None, gt=0),
    limit: int = Query(default=10, ge=1, le=50),
    refresh: bool = Query(default=False, description="Recalculate instead of using the saved result"),
    department_id: int | None = Query(default=None, gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("officer", "admin")),
):
    try:
        return hotspot_service.get_hotspots(
            db,
            category_id,
            limit,
            refresh,
            current_user=current_user,
            department_id=department_id,
        )
    except ServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.get("/summary", response_model=SummaryOut)
def get_summary(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("officer", "admin")),
):
    try:
        return analytics_service.get_summary(db, current_user)
    except ServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.get(
    "/department-performance",
    response_model=list[DepartmentPerformanceOut],
)
def get_department_performance(
    department_id: int | None = Query(default=None, gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("officer", "admin")),
):
    try:
        return analytics_service.get_department_performance(
            db,
            current_user,
            department_id,
        )
    except ServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc
