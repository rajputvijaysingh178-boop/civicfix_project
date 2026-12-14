"""Small location helpers (no database needed)."""
import math

EARTH_RADIUS_M = 6_371_000


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Distance in metres between two latitude/longitude points."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = p2 - p1
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(math.sqrt(a))


def grid_cell(lat: float, lng: float, cell_deg: float) -> tuple[int, int]:
    """Which grid square a point falls in. 0.005 degrees is roughly 550 m."""
    return math.floor(lat / cell_deg), math.floor(lng / cell_deg)


def cell_center(row: int, col: int, cell_deg: float) -> tuple[float, float]:
    return (row + 0.5) * cell_deg, (col + 0.5) * cell_deg


def cell_radius_m(cell_deg: float) -> float:
    """Half the diagonal of a cell near the equator, a fair 'radius' for the map."""
    return round(cell_deg * 111_320 * math.sqrt(2) / 2, 1)
