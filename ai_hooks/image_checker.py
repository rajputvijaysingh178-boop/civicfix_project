import json
import logging
import math

from ai_hooks.gemini_client import (
    get_vision_settings,
    image_data_url,
    post_chat_completion,
)
from utils.files import validate_image_bytes
from utils.storage import download_private_image


logger = logging.getLogger(__name__)

ALLOWED_VERDICTS = {"fixed", "not_fixed", "unclear"}
MAX_REASON_LENGTH = 200
SYSTEM_PROMPT = (
    "Compare the before and after photos for the described civic issue. "
    "Be conservative: use fixed only if the issue appears resolved, not_fixed "
    "only if it clearly remains, and unclear when evidence is insufficient. "
    "Return only a JSON object with exactly these keys: verdict "
    "(fixed, not_fixed, or unclear), confidence (number from 0 to 1), and "
    "reason (a short sentence of at most 200 characters). Do not use markdown."
)


def _manual_result(
    reason: str = "Automated verification is unavailable; manual review is required.",
) -> dict[str, str | float]:
    return {
        "method": "manual",
        "verdict": "unclear",
        "confidence": 0.0,
        "reason": reason,
    }


def _validated_result(response_data: object) -> dict[str, str | float] | None:
    if not isinstance(response_data, dict):
        return None

    choices = response_data.get("choices")
    if not isinstance(choices, list) or not choices or not isinstance(choices[0], dict):
        return None

    message = choices[0].get("message")
    if not isinstance(message, dict):
        return None
    content = message.get("content")
    if not isinstance(content, str):
        return None

    try:
        result = json.loads(content)
    except json.JSONDecodeError:
        return None
    if not isinstance(result, dict) or set(result) != {
        "verdict",
        "confidence",
        "reason",
    }:
        return None

    verdict = result["verdict"]
    confidence = result["confidence"]
    reason = result["reason"]
    if not isinstance(verdict, str) or verdict not in ALLOWED_VERDICTS:
        return None
    if (
        isinstance(confidence, bool)
        or not isinstance(confidence, (int, float))
        or not math.isfinite(confidence)
        or not 0 <= confidence <= 1
    ):
        return None
    if not isinstance(reason, str):
        return None
    reason = reason.strip()
    if not reason or len(reason) > MAX_REASON_LENGTH:
        return None

    return {
        "method": "ai",
        "verdict": verdict,
        "confidence": float(confidence),
        "reason": reason,
    }


def verify_fix(
    before_path: str | None,
    after_path: str,
    title: str,
    category: str,
) -> dict[str, str | float]:
    settings = get_vision_settings()
    if settings is None:
        return _manual_result()
    if before_path is None:
        return _manual_result(
            "A before photo is unavailable; manual review is required."
        )

    try:
        before_data = download_private_image(before_path)
        after_data = download_private_image(after_path)
        content: list[dict[str, object]] = [
            {
                "type": "text",
                "text": (
                    f"Complaint title: {title}\n"
                    f"Category: {category}\n"
                    "The first image is the before photo. The second image is "
                    "the after photo."
                ),
            },
            {
                "type": "image_url",
                "image_url": {
                    "url": image_data_url(before_data, validate_image_bytes(before_data))
                },
            },
            {
                "type": "image_url",
                "image_url": {
                    "url": image_data_url(after_data, validate_image_bytes(after_data))
                },
            },
        ]
        response = post_chat_completion(
            settings,
            [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": content},
            ],
        )
        response.raise_for_status()
        result = _validated_result(response.json())
        if result is None:
            logger.warning(
                "Vision verification returned an invalid response; manual review is required"
            )
            return _manual_result()
        return result
    except Exception as exc:
        logger.warning(
            "Vision verification failed (%s); manual review is required",
            type(exc).__name__,
        )
        return _manual_result()