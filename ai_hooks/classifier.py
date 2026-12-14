import json
import logging
import math
import os
import re
from urllib.parse import urlsplit

import httpx


logger = logging.getLogger(__name__)

ALLOWED_CATEGORIES = {
    "pothole",
    "garbage",
    "water_leak",
    "streetlight",
    "damaged_road",
    "other",
}
ALLOWED_PRIORITIES = {"other", "medium", "high", "urgent"}
REQUEST_TIMEOUT = httpx.Timeout(30.0, connect=5.0)
SYSTEM_PROMPT = (
    "Classify a civic complaint into one of these categories: pothole, "
    "garbage, water_leak, streetlight, damaged_road, or other. "
    "Suggest one of these priorities: other, medium, high, or urgent. "
    "Return only a JSON object with exactly these keys: category, priority, "
    "confidence (a number from 0 to 1). Do not use markdown."
)

CATEGORY_KEYWORDS = {
    "pothole": (
        r"\bpothole[s]?\b",
        r"\broad\s+hole[s]?\b",
        r"\bcrater[s]?\b",
    ),
    "garbage": (
        r"\bgarbage\b",
        r"\btrash\b",
        r"\bwaste\b",
        r"\brubbish\b",
        r"\bdump\b",
        r"\b(bin|bins)\b",
        r"\buncollected\b",
    ),
    "water_leak": (
        r"\bwater\s*(leak|leaking|leakage)\b",
        r"\bleak(?:ing|age)?\b.*\bwater\b",
        r"\bpipe\b.*\b(burst|leak|broken)\b",
        r"\bburst(?:ed)?\s+(?:water\s+)?pipe\b",
        r"\bflood(?:ed|ing)?\b",
    ),
    "streetlight": (
        r"\bstreet\s*light[s]?\b",
        r"\bstreetlight[s]?\b",
        r"\blamp\s*(?:post)?s?\b",
    ),
    "damaged_road": (
        r"\bdamaged\s+road\b",
        r"\bbroken\s+road\b",
        r"\broad\s+damage\b",
        r"\broad\s+(?:is\s+)?(?:broken|damaged|deteriorated)\b",
        r"\broad\s+(?:has\s+)?cracks?\b",
    ),
}

URGENT_PATTERNS = (
    r"\blife\s*threatening\b",
    r"\bsevere\b",
    r"\bcritical\b",
    r"\bcollapsed?\b",
    r"\bcollapse\b",
    r"\bfire\b",
    r"\bexplosion\b",
    r"\belectric(?:ity)?\s+(?:spark|sparking)\b",
    r"\bexposed\s+(?:wire|cable)\b",
    r"\bmajor\s+(?:water\s+)?(?:leak|flood)\b",
    r"\bburst(?:ed)?\s+pipe\b",
)

HIGH_PATTERNS = (
    r"\bdanger(?:ous)?\b",
    r"\bhazard(?:ous)?\b",
    r"\baccident\b",
    r"\binjury\b",
    r"\binjured\b",
    r"\bdeep\b",
    r"\bblocking\b",
    r"\bblocked\b",
    r"\boverflow(?:ing)?\b",
    r"\btraffic\b",
    r"\bno\s+water\b",
)


def _rule_based_result(title: str, description: str) -> dict[str, str | float]:
    text = f"{title or ''} {description or ''}".lower()

    matches: dict[str, int] = {}
    for category, patterns in CATEGORY_KEYWORDS.items():
        matches[category] = sum(
            bool(re.search(pattern, text, flags=re.IGNORECASE))
            for pattern in patterns
        )

    category = max(matches, key=lambda value: matches[value])
    if matches[category] == 0:
        category = "other"
        confidence = 0.40
    else:
        confidence = min(0.90, 0.55 + (matches[category] - 1) * 0.10)

    if any(re.search(pattern, text, flags=re.IGNORECASE) for pattern in URGENT_PATTERNS):
        priority = "urgent"
        confidence = max(confidence, 0.85)
    elif any(re.search(pattern, text, flags=re.IGNORECASE) for pattern in HIGH_PATTERNS):
        priority = "high"
        confidence = max(confidence, 0.75)
    elif category == "water_leak":
        priority = "high"
        confidence = max(confidence, 0.70)
    elif category == "other":
        priority = "other"
        confidence = min(confidence, 0.50)
    else:
        priority = "medium"

    return {
        "category": category,
        "priority": priority,
        "confidence": float(round(confidence, 2)),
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
        "category",
        "priority",
        "confidence",
    }:
        return None

    category = result["category"]
    priority = result["priority"]
    confidence = result["confidence"]
    if not isinstance(category, str) or category not in ALLOWED_CATEGORIES:
        return None
    if not isinstance(priority, str) or priority not in ALLOWED_PRIORITIES:
        return None
    if (
        isinstance(confidence, bool)
        or not isinstance(confidence, (int, float))
        or not math.isfinite(confidence)
        or not 0 <= confidence <= 1
    ):
        return None

    return {
        "category": category,
        "priority": priority,
        "confidence": float(confidence),
    }


def _provider_settings() -> tuple[str, str, str] | None:
    if os.getenv("AI_PROVIDER", "").strip().lower() == "rules":
        return None

    api_key = (
        os.getenv("GEMINI_API_KEY", "").strip()
        or os.getenv("VISION_API_KEY", "").strip()
    )
    base_url = (
        os.getenv("GEMINI_BASE_URL", "").strip()
        or os.getenv("VISION_BASE_URL", "").strip()
    ).rstrip("/")
    model = (
        os.getenv("GEMINI_MODEL", "").strip()
        or os.getenv("VISION_MODEL", "").strip()
    )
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
    return api_key, base_url, model


def classify_complaint(title: str, description: str) -> dict[str, str | float]:
    fallback = _rule_based_result(title, description)
    settings = _provider_settings()
    if settings is None:
        return fallback

    api_key, base_url, model = settings
    endpoint = (
        base_url
        if base_url.endswith("/chat/completions")
        else f"{base_url}/chat/completions"
    )

    try:
        response = httpx.post(
            endpoint,
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": model,
                "messages": [
                    {"role": "system", "content": SYSTEM_PROMPT},
                    {
                        "role": "user",
                        "content": (
                            f"Complaint title: {title}\n"
                            f"Complaint description: {description}"
                        ),
                    },
                ],
            },
            timeout=REQUEST_TIMEOUT,
        )
        response.raise_for_status()
        result = _validated_result(response.json())
        if result is None:
            logger.warning(
                "Complaint classifier returned an invalid response; using rules"
            )
            return fallback
        return result
    except Exception as exc:
        logger.warning(
            "Complaint classifier failed (%s); using rules",
            type(exc).__name__,
        )
        return fallback


def suggest_category_priority(
    title: str,
    description: str,
) -> dict[str, str | float]:
    return classify_complaint(title, description)
