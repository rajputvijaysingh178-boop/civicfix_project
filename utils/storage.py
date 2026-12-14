import os
from uuid import uuid4

from httpx import HTTPError
from storage3.exceptions import StorageException
from supabase import ClientOptions, create_client

from utils.files import FileError, sanitize_image_bytes


class PrivateStorageError(Exception):
    pass


def _private_bucket():
    supabase_url = os.getenv("SUPABASE_URL")
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY")
    bucket_name = os.getenv("SUPABASE_STORAGE_BUCKET")

    if not supabase_url or not service_key or not bucket_name:
        raise PrivateStorageError(
            "Private media storage requires SUPABASE_URL, "
            "SUPABASE_SERVICE_ROLE_KEY, and SUPABASE_STORAGE_BUCKET."
        )

    client = create_client(
        supabase_url,
        service_key,
        options=ClientOptions(
            auto_refresh_token=False,
            persist_session=False,
        ),
    )
    return client.storage.from_(bucket_name)


def upload_private_image(
    data: bytes,
    extension: str,
    complaint_id: int,
    kind: str,
) -> str:
    content_types = {
        ".jpg": "image/jpeg",
        ".png": "image/png",
        ".webp": "image/webp",
    }

    content_type = content_types.get(extension.lower())
    if content_type is None:
        raise PrivateStorageError("Unsupported image format.")

    try:
        sanitized_data = sanitize_image_bytes(data, extension)
    except FileError as exc:
        raise PrivateStorageError(
            "The image could not be safely stored."
        ) from exc

    path = f"complaints/{complaint_id}/{kind}/{uuid4().hex}{extension.lower()}"

    try:
        _private_bucket().upload(
            path,
            sanitized_data,
            file_options={
                "content-type": content_type,
                "upsert": "false",
            },
        )
    except (StorageException, HTTPError) as exc:
        raise PrivateStorageError("Private media upload failed.") from exc

    return path


def create_private_image_url(
    path: str,
    expires_in: int = 3600,
) -> str:
    try:
        response = _private_bucket().create_signed_url(path, expires_in)
    except (StorageException, HTTPError) as exc:
        raise PrivateStorageError(
            "Could not create a private media link."
        ) from exc

    if isinstance(response, dict):
        url = response.get("signedURL") or response.get("signedUrl")
    else:
        url = getattr(response, "signedURL", None) or getattr(
            response, "signedUrl", None
        )

    if not url:
        raise PrivateStorageError(
            "Storage did not return a signed media link."
        )

    return url


def download_private_image(path: str) -> bytes:
    try:
        data = _private_bucket().download(path)
    except (StorageException, HTTPError) as exc:
        raise PrivateStorageError("Private media download failed.") from exc

    if not isinstance(data, bytes):
        raise PrivateStorageError("Private media download returned invalid data.")

    return data


def delete_private_image(path: str) -> None:
    try:
        _private_bucket().remove([path])
    except (StorageException, HTTPError) as exc:
        raise PrivateStorageError(
            "Could not remove an uncommitted media upload."
        ) from exc