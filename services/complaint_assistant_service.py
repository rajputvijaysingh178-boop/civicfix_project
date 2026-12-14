import json
import logging
import os
from functools import lru_cache
from uuid import UUID

import redis
from redis.exceptions import RedisError
from sqlalchemy import select
from sqlalchemy.orm import Session

from ai_hooks.complaint_assistant import (
    ComplaintAssistantProviderError,
    analyze_complaint_image,
)
from models.category import Category
from models.department import Department
from models.user import User
from schemas.complaint_assistant import ComplaintAssistantOut
from services.access import ServiceError
from utils.files import FileError, validate_image_bytes


logger = logging.getLogger(__name__)
MAX_CHAT_MESSAGES = 20
MAX_DESCRIPTION_LENGTH = 1000


@lru_cache(maxsize=4)
def _redis_client(redis_url: str) -> redis.Redis:
    return redis.Redis.from_url(
        redis_url,
        decode_responses=True,
        socket_connect_timeout=2,
        socket_timeout=5,
    )


def _chat_ttl_seconds() -> int:
    raw_ttl = os.getenv("AI_ASSISTANT_CHAT_TTL_SECONDS", "1800")
    try:
        ttl = int(raw_ttl)
    except ValueError as exc:
        raise ServiceError(
            "Temporary assistant chat storage has an invalid TTL configuration.",
            503,
        ) from exc
    if not 1 <= ttl <= 604800:
        raise ServiceError(
            "Temporary assistant chat TTL must be between 1 and 604800 seconds.",
            503,
        )
    return ttl


def _read_chat_history(client: redis.Redis, key: str) -> list[dict[str, str]]:
    try:
        raw_history = client.get(key)
    except RedisError as exc:
        logger.warning("Redis assistant chat read failed (%s)", type(exc).__name__)
        raise ServiceError(
            "Temporary assistant chat storage is unavailable. Please try again later.",
            503,
        ) from exc

    if raw_history is None:
        return []
    try:
        messages = json.loads(raw_history)
        if (
            not isinstance(messages, list)
            or any(
                not isinstance(message, dict)
                or message.get("role") not in ("user", "assistant")
                or not isinstance(message.get("content"), str)
                for message in messages
            )
        ):
            raise ValueError("Stored assistant chat has an invalid shape.")
    except (json.JSONDecodeError, TypeError, ValueError) as exc:
        logger.error("Redis assistant chat data is invalid")
        raise ServiceError(
            "Temporary assistant chat could not be read. Start a new assistant chat.",
            503,
        ) from exc
    return messages[-MAX_CHAT_MESSAGES:]


def _write_chat_history(
    client: redis.Redis,
    key: str,
    messages: list[dict[str, str]],
    ttl_seconds: int,
) -> None:
    try:
        client.set(
            key,
            json.dumps(messages[-MAX_CHAT_MESSAGES:], ensure_ascii=True),
            ex=ttl_seconds,
        )
    except RedisError as exc:
        logger.warning("Redis assistant chat write failed (%s)", type(exc).__name__)
        raise ServiceError(
            "Temporary assistant chat storage is unavailable. Please try again later.",
            503,
        ) from exc


def analyze_resident_complaint(
    db: Session,
    resident: User,
    session_id: UUID,
    description: str,
    image_bytes: bytes,
) -> ComplaintAssistantOut:
    if not resident.is_active or resident.role != "resident":
        raise ServiceError("Only active residents can use this assistant.", 403)
    if len(description) > MAX_DESCRIPTION_LENGTH:
        raise ServiceError("The description is too long.", 422)

    try:
        validate_image_bytes(image_bytes)
    except FileError as exc:
        raise ServiceError(exc.message, exc.status_code) from exc

    category_rows = db.execute(
        select(Category, Department)
        .outerjoin(Department, Category.default_department_id == Department.id)
        .order_by(Category.name)
    ).all()
    if not category_rows:
        raise ServiceError("No complaint categories are available yet.", 409)
    departments = db.scalars(select(Department).order_by(Department.name)).all()
    departments_by_id = {department.id: department for department in departments}

    categories = [
        {
            "id": category.id,
            "name": category.name,
            "department_id": department.id if department else None,
            "department_name": department.name if department else None,
        }
        for category, department in category_rows
    ]
    categories_by_id = {category["id"]: category for category in categories}
    department_context = [
        {"id": department.id, "name": department.name}
        for department in departments
    ]

    redis_url = os.getenv("REDIS_URL", "").strip()
    if not redis_url:
        raise ServiceError(
            "Temporary assistant chat storage is not configured. Configure Redis to use the complaint assistant.",
            503,
        )
    ttl_seconds = _chat_ttl_seconds()
    try:
        client = _redis_client(redis_url)
    except (RedisError, ValueError) as exc:
        logger.warning("Redis assistant chat configuration is invalid (%s)", type(exc).__name__)
        raise ServiceError(
            "Temporary assistant chat storage is not configured correctly.",
            503,
        ) from exc
    key = f"civicfix:resident-assistant:{resident.id}:{session_id}"
    try:
        client.ping()
    except (RedisError, ValueError) as exc:
        logger.warning("Redis assistant chat health check failed (%s)", type(exc).__name__)
        raise ServiceError(
            "Temporary assistant chat storage is unavailable. Please try again later.",
            503,
        ) from exc

    chat_history = _read_chat_history(client, key)
    user_message = description.strip() or "Please analyze the attached civic issue image."
    chat_history.append({"role": "user", "content": user_message})
    _write_chat_history(client, key, chat_history, ttl_seconds)
    provider_history = [
        {"role": message["role"], "content": message["content"]}
        for message in chat_history[:-1]
    ]
    try:
        suggestion = analyze_complaint_image(
            image_bytes,
            description.strip(),
            provider_history,
            categories,
            department_context,
        )
    except ComplaintAssistantProviderError as exc:
        raise ServiceError(str(exc), 502) from exc

    if suggestion.unclear:
        assistant_message = (
            "I couldn't clearly identify the issue from this image. Try a clearer "
            "photo or add more details, then review the complaint form yourself."
        )
        category_id = None
        category_name = None
        priority = None
        suggested_department_id = None
        suggested_department_name = None
        mapped_department_id = None
        mapped_department_name = None
    else:
        category = categories_by_id.get(suggestion.category_id)
        if category is None:
            raise ServiceError(
                "Gemini suggested a category that is not currently available. Please try again.",
                502,
            )
        suggested_department = departments_by_id.get(suggestion.department_id)
        if departments and suggested_department is None:
            raise ServiceError(
                "Gemini suggested a department that is not currently available. Please try again.",
                502,
            )
        if not departments and suggestion.department_id is not None:
            raise ServiceError(
                "Gemini suggested a department when none are available. Please try again.",
                502,
            )
        category_id = int(category["id"])
        category_name = str(category["name"])
        priority = suggestion.priority
        suggested_department_id = suggested_department.id if suggested_department else None
        suggested_department_name = suggested_department.name if suggested_department else None
        mapped_department_id = (
            int(category["department_id"])
            if category["department_id"] is not None
            else None
        )
        mapped_department_name = (
            str(category["department_name"])
            if category["department_name"] is not None
            else None
        )
        if suggested_department:
            assistant_message = (
                f"I can see {suggestion.visible_issue}. Suggested category: "
                f"{category_name}; priority: {priority}; AI department suggestion: "
                f"{suggested_department.name}."
            )
        else:
            assistant_message = (
                f"I can see {suggestion.visible_issue}. Suggested category: "
                f"{category_name}; priority: {priority}. No AI department suggestion "
                "is available because there are no departments."
            )
        assistant_message += (
            f" Saved category routing remains {mapped_department_name}."
            if mapped_department_name
            else " This category currently has no saved department mapping."
        )

    result = ComplaintAssistantOut(
        visible_issue=suggestion.visible_issue,
        unclear=suggestion.unclear,
        category_id=category_id,
        category_name=category_name,
        priority=priority,
        suggested_department_id=suggested_department_id,
        suggested_department_name=suggested_department_name,
        mapped_department_id=mapped_department_id,
        mapped_department_name=mapped_department_name,
        assistant_message=assistant_message,
    )

    chat_history.append({"role": "assistant", "content": assistant_message})
    _write_chat_history(client, key, chat_history, ttl_seconds)

    return result
