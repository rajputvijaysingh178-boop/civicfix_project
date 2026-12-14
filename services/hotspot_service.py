import math
from datetime import datetime, timedelta, timezone

from sqlalchemy import case, delete, func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from models.complaint import Complaint
from models.hotspot import HotspotSnapshot
from models.user import User
from schemas.analytics import HotspotOut
from services.access import ServiceError


CELL_SIZE_M = 200
UTM_SRID = 32644
MIN_COMPLAINTS = 3
LOOKBACK_DAYS = 90
RECENCY_HALF_LIFE_DAYS = 30
CACHE_MINUTES = 15
MAX_SAVED = 50
HOTSPOT_RADIUS_M = round(CELL_SIZE_M * math.sqrt(2) / 2, 1)


def get_hotspots(
    db: Session,
    category_id: int | None = None,
    limit: int = 10,
    refresh: bool = False,
    *,
    current_user: User,
    department_id: int | None = None,
) -> list[HotspotOut]:
    """Get department-scoped hotspots; admins may request all departments."""
    if not current_user.is_active or current_user.role not in ("officer", "admin"):
        raise ServiceError("Only officers and admins can view hotspots.", 403)
    if current_user.role == "officer":
        if current_user.department_id is None:
            raise ServiceError("The officer is not assigned to a department.", 403)
        if (
            department_id is not None
            and department_id != current_user.department_id
        ):
            raise ServiceError("You cannot view another department's hotspots.", 403)
        department_id = current_user.department_id

    limit = max(1, min(limit, MAX_SAVED))
    now = datetime.now(timezone.utc)
    cache_cutoff = now - timedelta(minutes=CACHE_MINUTES)

    if department_id is None:
        snapshot_department_filter = HotspotSnapshot.department_id.is_(None)
        complaint_department_filter = None
    else:
        snapshot_department_filter = (
            HotspotSnapshot.department_id == department_id
        )
        complaint_department_filter = Complaint.department_id == department_id

    # Reuse recent snapshots only if they were made by this UTM-grid version.
    if not refresh:
        cache_query = select(HotspotSnapshot).where(
            snapshot_department_filter,
            HotspotSnapshot.computed_at > cache_cutoff,
            HotspotSnapshot.cell_or_cluster_id.like(f"utm{UTM_SRID}:%"),
        )

        if category_id is None:
            # New snapshots always store a specific category per cell.
            cache_query = cache_query.where(
                HotspotSnapshot.category_id.is_not(None)
            )
        else:
            cache_query = cache_query.where(
                HotspotSnapshot.category_id == category_id
            )

        cached = db.scalars(
            cache_query
            .order_by(HotspotSnapshot.score.desc())
            .limit(limit)
        ).all()

        if cached:
            return [
                HotspotOut(
                    cell_or_cluster_id=item.cell_or_cluster_id,
                    center_lat=item.center_lat,
                    center_lng=item.center_lng,
                    category_id=item.category_id,
                    complaint_count=item.complaint_count,
                    score=item.score,
                    radius_m=HOTSPOT_RADIUS_M,
                )
                for item in cached
            ]

    # Use the stored PostGIS point, falling back to latitude/longitude if needed.
    point_4326 = func.coalesce(
        Complaint.location,
        func.ST_SetSRID(
            func.ST_MakePoint(Complaint.longitude, Complaint.latitude),
            4326,
        ),
    )
    point_utm = func.ST_Transform(point_4326, UTM_SRID)

    complaint_filters = [
        Complaint.is_deleted.is_(False),
        Complaint.status != "duplicate",
        Complaint.created_at >= now - timedelta(days=LOOKBACK_DAYS),
    ]

    if complaint_department_filter is not None:
        complaint_filters.append(complaint_department_filter)

    if category_id is not None:
        complaint_filters.append(Complaint.category_id == category_id)

    # Convert each complaint's location to UTM metres and assign its 200 m cell.
    complaint_cells = (
        select(
            func.floor(func.ST_X(point_utm) / CELL_SIZE_M).label("cell_x"),
            func.floor(func.ST_Y(point_utm) / CELL_SIZE_M).label("cell_y"),
            Complaint.category_id.label("category_id"),
            Complaint.priority.label("priority"),
            Complaint.created_at.label("created_at"),
        )
        .where(*complaint_filters)
        .subquery("complaint_cells")
    )

    priority_weight = case(
        (complaint_cells.c.priority == "urgent", 4.0),
        (complaint_cells.c.priority == "high", 3.0),
        (complaint_cells.c.priority == "medium", 2.0),
        else_=1.0,
    )

    age_seconds = func.greatest(
        func.extract("epoch", now - complaint_cells.c.created_at),
        0.0,
    )
    recency_weight = func.exp(
        -math.log(2.0)
        * age_seconds
        / (RECENCY_HALF_LIFE_DAYS * 24 * 60 * 60)
    )
    total_score = func.sum(priority_weight * recency_weight)

    # Find the centre of each cell in UTM, then convert it back to map coordinates.
    center_easting = (complaint_cells.c.cell_x + 0.5) * CELL_SIZE_M
    center_northing = (complaint_cells.c.cell_y + 0.5) * CELL_SIZE_M
    center_utm = func.ST_SetSRID(
        func.ST_MakePoint(center_easting, center_northing),
        UTM_SRID,
    )
    center_wgs84 = func.ST_Transform(center_utm, 4326)

    hotspot_query = (
        select(
            complaint_cells.c.cell_x,
            complaint_cells.c.cell_y,
            complaint_cells.c.category_id,
            func.count().label("complaint_count"),
            total_score.label("score"),
            func.ST_Y(center_wgs84).label("center_lat"),
            func.ST_X(center_wgs84).label("center_lng"),
        )
        .group_by(
            complaint_cells.c.cell_x,
            complaint_cells.c.cell_y,
            complaint_cells.c.category_id,
        )
        .having(func.count() >= MIN_COMPLAINTS)
        .order_by(total_score.desc())
        .limit(MAX_SAVED)
    )

    rows = db.execute(hotspot_query).mappings().all()

    results: list[dict] = []
    for row in rows:
        cell_x = int(row["cell_x"])
        cell_y = int(row["cell_y"])
        result_category_id = int(row["category_id"])

        results.append(
            {
                "cell_or_cluster_id": (
                    f"utm{UTM_SRID}:{cell_x}:{cell_y}:category-{result_category_id}"
                ),
                "center_lat": float(row["center_lat"]),
                "center_lng": float(row["center_lng"]),
                "category_id": result_category_id,
                "complaint_count": int(row["complaint_count"]),
                "score": round(float(row["score"]), 2),
            }
        )

    # Replace the saved results for this department and category filter.
    delete_query = delete(HotspotSnapshot).where(
        snapshot_department_filter
    )
    if category_id is not None:
        delete_query = delete_query.where(
            HotspotSnapshot.category_id == category_id
        )

    try:
        db.execute(delete_query)

        for result in results:
            db.add(
                HotspotSnapshot(
                    **result,
                    department_id=department_id,
                )
            )

        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise

    return [
        HotspotOut(
            **result,
            radius_m=HOTSPOT_RADIUS_M,
        )
        for result in results[:limit]
    ]