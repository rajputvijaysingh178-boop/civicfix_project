import logging
import os
import re
from functools import lru_cache
from typing import Any


logger = logging.getLogger(__name__)

METHOD = "rule"
EMBEDDING_METHOD = "ai"
EMBEDDING_MODEL = "all-MiniLM-L6-v2"


def _embeddings_enabled() -> bool:
    return os.getenv("DUPLICATE_EMBEDDINGS_ENABLED", "true").strip().lower() not in {
        "0",
        "false",
        "no",
        "off",
    }


@lru_cache(maxsize=1)
def _load_embedding_model() -> Any | None:
    try:
        from sentence_transformers import SentenceTransformer

        return SentenceTransformer(EMBEDDING_MODEL)
    except Exception:
        logger.exception(
            "Loading duplicate embedding model failed; using keyword similarity"
        )
        return None


def text_similarity(left: str, right: str) -> float:
    left_words = set(re.findall(r"[a-z0-9]+", left.lower()))
    right_words = set(re.findall(r"[a-z0-9]+", right.lower()))

    all_words = left_words | right_words
    if not all_words:
        return 0.0

    shared_words = left_words & right_words
    return len(shared_words) / len(all_words)


def score_texts(query: str, candidates: list[str]) -> tuple[str, list[float]]:
    if not candidates:
        return METHOD, []

    if _embeddings_enabled():
        model = _load_embedding_model()
        if model is not None:
            try:
                embeddings = model.encode(
                    [query, *candidates],
                    normalize_embeddings=True,
                )
                query_embedding = embeddings[0]
                return EMBEDDING_METHOD, [
                    max(-1.0, min(1.0, float(query_embedding @ candidate_embedding)))
                    for candidate_embedding in embeddings[1:]
                ]
            except Exception:
                logger.exception(
                    "Scoring duplicate embeddings failed; using keyword similarity"
                )

    return METHOD, [text_similarity(query, candidate) for candidate in candidates]