"""Hotspot scoring as plain functions (easy to test, no database needed)."""
import math
from collections import defaultdict
from datetime import datetime

from utils.geo import cell_center, grid_cell

PRIORITY_WEIGHT = {"other": 1.0, "medium": 2.0, "high": 3.0, "urgent": 4.0}
RECENCY_HALF_LIFE_DAYS = 30


def complaint_weight(priority: str, created_at: datetime, now: datetime) -> float:
    severity = PRIORITY_WEIGHT.get(priority, 1.0)
    age_days = max((now - created_at).total_seconds() / 86400, 0)
    recency = math.exp(-math.log(2) * age_days / RECENCY_HALF_LIFE_DAYS)
    return severity * recency


def rank_cells(rows, now: datetime, cell_deg: float, by_category: bool = False):
    """rows: iterable of (lat, lng, category_id, priority, status, created_at).
    Returns a list of dicts sorted by score, highest first."""
    cells = defaultdict(lambda: {"count": 0, "score": 0.0})
    for lat, lng, category_id, priority, status, created_at in rows:
        row, col = grid_cell(lat, lng, cell_deg)
        key = (row, col, category_id if by_category else None)
        cells[key]["count"] += 1
        cells[key]["score"] += complaint_weight(priority, created_at, now)

    result = []
    for (row, col, category_id), value in cells.items():
        lat, lng = cell_center(row, col, cell_deg)
        cell_id = f"{row}:{col}" + (f":c{category_id}" if category_id else "")
        result.append(
            {
                "cell_or_cluster_id": cell_id,
                "center_lat": round(lat, 6),
                "center_lng": round(lng, 6),
                "category_id": category_id,
                "complaint_count": value["count"],
                "score": round(value["score"], 2),
            }
        )
    result.sort(key=lambda item: item["score"], reverse=True)
    return result
