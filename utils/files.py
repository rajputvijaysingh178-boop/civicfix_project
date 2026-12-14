import hashlib
import io
import math
import uuid
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError

MAX_UPLOAD_BYTES = 5 * 1024 * 1024
ALLOWED_FORMATS = {
    "JPEG": ".jpg",
    "PNG": ".png",
    "WEBP": ".webp",
}
UPLOAD_DIR = Path("uploads")


class FileError(Exception):
    def __init__(self, message: str, status_code: int = 400):
        self.message = message
        self.status_code = status_code
        super().__init__(message)

def validate_image_bytes(data: bytes) -> str:
    """Return the file extension if the bytes are a real jpg/png/webp image."""
    if not data:
        raise FileError("The uploaded file is empty.")
    if len(data) > MAX_UPLOAD_BYTES:
        raise FileError("The image is too large.", 413)
    try:
        with Image.open(io.BytesIO(data)) as img:
            if img.width * img.height > 25_000_000:
                raise FileError("The image dimensions are too large.", 413)
            img.verify()  # checks the file is really an image
            fmt = img.format
    except FileError:
        raise
    except (
        Image.DecompressionBombError,
        UnidentifiedImageError,
        OSError,
        SyntaxError,
    ):
        raise FileError("The file is not a valid image.")
    if fmt not in ALLOWED_FORMATS:
        raise FileError("Only jpg, png and webp images are allowed.")
    return ALLOWED_FORMATS[fmt]


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def extract_gps(data: bytes) -> tuple[float, float] | None:
    """Read GPS coordinates from photo EXIF data, if the camera saved them."""
    try:
        with Image.open(io.BytesIO(data)) as img:
            gps = img.getexif().get_ifd(0x8825)
    except (AttributeError, OSError, TypeError, ValueError):
        return None
    if not gps or 2 not in gps or 4 not in gps:
        return None

    def to_deg(values, ref):
        d, m, s = (float(v) for v in values)
        deg = d + m / 60 + s / 3600
        return -deg if ref in ("S", "W") else deg

    try:
        latitude = to_deg(gps[2], gps.get(1, "N"))
        longitude = to_deg(gps[4], gps.get(3, "E"))
    except (KeyError, TypeError, ValueError, OverflowError):
        return None
    if (
        not math.isfinite(latitude)
        or not math.isfinite(longitude)
        or not -90 <= latitude <= 90
        or not -180 <= longitude <= 180
    ):
        return None
    return latitude, longitude


def sanitize_image_bytes(data: bytes, ext: str) -> bytes:
    formats = {".jpg": "JPEG", ".png": "PNG", ".webp": "WEBP"}
    image_format = formats.get(ext)
    if image_format is None:
        raise FileError("Unsupported image format.")

    try:
        with Image.open(io.BytesIO(data)) as source:
            image = ImageOps.exif_transpose(source)
            mode = "RGB" if image_format == "JPEG" else "RGBA"
            clean_image = Image.new(mode, image.size)
            clean_image.paste(image.convert(mode))
            output = io.BytesIO()
            clean_image.save(output, format=image_format)
    except (Image.DecompressionBombError, OSError, ValueError) as exc:
        raise FileError("The file could not be safely stored.") from exc
    return output.getvalue()


def save_image(data: bytes, ext: str, complaint_id: int) -> str:
    """Save a sanitized image for local development only."""
    folder = UPLOAD_DIR / f"complaint_{complaint_id}"
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{uuid.uuid4().hex}{ext}"
    path.write_bytes(sanitize_image_bytes(data, ext))
    return str(path)
