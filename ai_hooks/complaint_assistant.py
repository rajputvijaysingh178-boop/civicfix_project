import json
import logging

import httpx

from ai_hooks.gemini_client import (
    get_vision_settings,
    image_data_url,
    post_chat_completion,
)
from schemas.complaint_assistant import GeminiComplaintSuggestion
from utils.files import validate_image_bytes


logger = logging.getLogger(__name__)

SYSTEM_PROMPT = (
    "You help residents describe visible civic issues. Analyze only what is "
    "visible in the attached image and use the resident description only as "
    "context. Choose a category by its exact integer id from the supplied "
    "database category mappings. Suggest a department by its exact integer id "
    "from the supplied real departments, based on the image and description. "
    "Suggest priority as other, medium, high, or urgent. Never invent IDs. "
    "If the issue cannot be identified clearly from the image, set unclear to "
    "true and set category_id, department_id, and priority to null. If the "
    "departments list is empty, set department_id to null. Return only a JSON "
    "object with exactly these keys: visible_issue (at most 100 characters), "
    "unclear (boolean), category_id (integer or null), department_id (integer "
    "or null), and priority (allowed value or null). Do not use markdown."
)


class ComplaintAssistantProviderError(Exception):
    pass


def analyze_complaint_image(
    image_bytes: bytes,
    description: str,
    chat_history: list[dict[str, str]],
    categories: list[dict[str, int | str | None]],
    departments: list[dict[str, int | str]],
) -> GeminiComplaintSuggestion:
    settings = get_vision_settings()
    if settings is None:
        raise ComplaintAssistantProviderError(
            "Gemini complaint analysis is not configured."
        )
    database_context = json.dumps(
        {
            "departments": departments,
            "category_mappings": categories,
        },
        ensure_ascii=True,
    )
    prompt = (
        f"Resident description: {description or '(not provided)'}\n"
        f"Current database departments and category mappings: {database_context}\n"
        "Analyze this image for the resident's potential civic complaint."
    )
    messages: list[dict[str, object]] = [{"role": "system", "content": SYSTEM_PROMPT}]
    messages.extend(
        {"role": message["role"], "content": message["content"]}
        for message in chat_history
    )
    messages.append({
        "role": "user",
        "content": [
            {"type": "text", "text": prompt},
            {
                "type": "image_url",
                "image_url": {
                    "url": image_data_url(
                        image_bytes,
                        validate_image_bytes(image_bytes),
                    )
                },
            },
        ],
    })

    try:
        response = post_chat_completion(settings, messages)
        response.raise_for_status()
        response_data = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning(
            "Gemini complaint assistant request failed (%s)",
            type(exc).__name__,
        )
        raise ComplaintAssistantProviderError(
            "Gemini complaint analysis is temporarily unavailable."
        ) from exc

    try:
        content = response_data["choices"][0]["message"]["content"]
        if not isinstance(content, str):
            raise ValueError("Gemini response content was not text.")
        result = GeminiComplaintSuggestion.model_validate_json(content)
    except (KeyError, IndexError, TypeError, ValueError) as exc:
        logger.warning(
            "Gemini complaint assistant returned an invalid suggestion (%s)",
            type(exc).__name__,
        )
        raise ComplaintAssistantProviderError(
            "Gemini returned an invalid suggestion. Please try again."
        ) from exc

    if result.unclear:
        if (
            result.category_id is not None
            or result.priority is not None
            or result.department_id is not None
        ):
            raise ComplaintAssistantProviderError(
                "Gemini returned conflicting unclear-image suggestions."
            )
    elif result.category_id is None or result.priority is None:
        raise ComplaintAssistantProviderError(
            "Gemini returned an incomplete complaint suggestion."
        )
    return result
