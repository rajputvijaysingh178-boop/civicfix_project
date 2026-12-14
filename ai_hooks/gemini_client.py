import base64
import os
from dataclasses import dataclass
from urllib.parse import urlsplit

import httpx


REQUEST_TIMEOUT = httpx.Timeout(30.0, connect=5.0)


@dataclass(frozen=True)
class GeminiSettings:
    api_key: str
    base_url: str
    model: str


def get_vision_settings() -> GeminiSettings | None:
    api_key = os.getenv("VISION_API_KEY", "").strip()
    base_url = os.getenv("VISION_BASE_URL", "").strip().rstrip("/")
    model = os.getenv("VISION_MODEL", "").strip()
    if not api_key or not base_url or not model:
        return None

    try:
        parsed_url = urlsplit(base_url)
    except ValueError:
        return None
    if (
        parsed_url.scheme != "https"
        or not parsed_url.netloc
        or parsed_url.username
        or parsed_url.password
        or parsed_url.query
        or parsed_url.fragment
    ):
        return None
    return GeminiSettings(api_key=api_key, base_url=base_url, model=model)


def image_data_url(data: bytes, extension: str) -> str:
    content_type = {
        ".jpg": "image/jpeg",
        ".png": "image/png",
        ".webp": "image/webp",
    }[extension]
    return f"data:{content_type};base64,{base64.b64encode(data).decode('ascii')}"


def post_chat_completion(
    settings: GeminiSettings,
    messages: list[dict[str, object]],
) -> httpx.Response:
    endpoint = (
        settings.base_url
        if settings.base_url.endswith("/chat/completions")
        else f"{settings.base_url}/chat/completions"
    )
    return httpx.post(
        endpoint,
        headers={
            "Authorization": f"Bearer {settings.api_key}",
            "Content-Type": "application/json",
        },
        json={"model": settings.model, "messages": messages},
        timeout=REQUEST_TIMEOUT,
    )
