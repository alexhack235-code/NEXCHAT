import asyncio
import json
import logging
import os
import time
from typing import Callable, List
from fastapi import Request
from fastapi.responses import JSONResponse

try:
    from ..rust_engine import engine as rust_core
except ImportError:
    from rust_engine import engine as rust_core

try:
    import redis.asyncio as aioredis
except Exception:
    aioredis = None

logger = logging.getLogger("nexium.safety")
logger.setLevel(logging.INFO)

REDIS_URL = os.getenv("REDIS_URL")
RATE_LIMIT_PER_MIN = int(os.getenv("RATE_LIMIT_PER_MIN", "60"))
MAX_SCAN_BODY_BYTES = int(os.getenv("MAX_SAFETY_SCAN_BYTES", str(2 * 1024 * 1024)))

_redis = None
if REDIS_URL and aioredis is not None:
    try:
        _redis = aioredis.from_url(REDIS_URL)
    except Exception:
        _redis = None


def _is_fail_open_enabled() -> bool:
    return os.getenv("NEXIUM_SAFETY_FAIL_OPEN", "").strip() == "1"


def _extract_strings(obj, max_depth: int = 8, max_items: int = 500) -> List[str]:
    """Recursively collect string values from nested JSON structures with strict bounds."""
    collected: List[str] = []
    stack = [(obj, 0)]
    while stack and len(collected) < max_items:
        current, depth = stack.pop()
        if isinstance(current, str):
            if current:
                collected.append(current)
        elif depth < max_depth:
            if isinstance(current, dict):
                for val in current.values():
                    stack.append((val, depth + 1))
            elif isinstance(current, (list, tuple)):
                for item in current:
                    stack.append((item, depth + 1))
    return collected


async def safety_middleware(request: Request, call_next: Callable):
    client_ip = request.client.host if request.client else "unknown"

    # =========================================================================
    # 1. High-Performance Rate Limiting (Redis with Rust In-Memory Fallback)
    # =========================================================================
    rate_limited = False
    if _redis is not None:
        try:
            key = f"rate:{client_ip}:{int(time.time() // 60)}"
            val = await _redis.incr(key)
            if val == 1:
                await _redis.expire(key, 65)
            if val > RATE_LIMIT_PER_MIN:
                rate_limited = True
        except Exception:
            # Fallback to Rust in-memory limiter
            rate_limited = not rust_core.rate_limit_check(client_ip, limit=RATE_LIMIT_PER_MIN, window_secs=60.0)
    else:
        # Ultra-fast Rust concurrent token-bucket limiter (<50 ns)
        rate_limited = not rust_core.rate_limit_check(client_ip, limit=RATE_LIMIT_PER_MIN, window_secs=60.0)

    if rate_limited:
        logger.warning(f"Rate limit exceeded for client {client_ip}")
        return JSONResponse(status_code=429, content={"error": "rate_limited", "detail": "Too many requests"})

    # =========================================================================
    # 2. Sub-Microsecond Rust Guardrail & Injection Filter
    # =========================================================================
    if request.method in ("POST", "PUT", "PATCH"):
        try:
            body_bytes = await request.body()
            if body_bytes:
                if len(body_bytes) > MAX_SCAN_BODY_BYTES:
                    return JSONResponse(
                        status_code=413,
                        content={"error": "payload_too_large", "detail": "Request body exceeds safety scan limit"},
                    )

                content_type = (request.headers.get("content-type") or "").lower()
                texts_to_scan: List[str] = []

                if "multipart/form-data" in content_type:
                    decoded = body_bytes.decode("utf-8", errors="ignore")
                    if decoded:
                        texts_to_scan.append(decoded[:65536])
                else:
                    try:
                        decoded_text = body_bytes.decode("utf-8")
                    except UnicodeDecodeError:
                        return JSONResponse(
                            status_code=400,
                            content={"error": "invalid_encoding", "detail": "Request body must be valid UTF-8"},
                        )

                    try:
                        payload = json.loads(decoded_text)
                        texts_to_scan = _extract_strings(payload)
                    except json.JSONDecodeError:
                        if "application/json" in content_type:
                            return JSONResponse(
                                status_code=400,
                                content={"error": "invalid_json", "detail": "Malformed JSON payload"},
                            )
                        texts_to_scan = [decoded_text]

                for t in texts_to_scan:
                    scan_result = await asyncio.to_thread(rust_core.safety_scan, t)
                    if not scan_result.get("safe", True):
                        logger.warning(
                            f"Safety block triggered for {client_ip}: flags={scan_result.get('flags')}"
                        )
                        return JSONResponse(
                            status_code=403,
                            content={
                                "error": "content_blocked",
                                "reason": "guardrail_violation",
                                "flags": scan_result.get("flags"),
                                "risk_score": scan_result.get("risk_score"),
                            },
                        )
        except Exception as e:
            logger.error(f"Error in safety middleware scanning: {e}")
            if not _is_fail_open_enabled():
                return JSONResponse(
                    status_code=503,
                    content={
                        "error": "safety_verification_failed",
                        "detail": "Request blocked: safety verification unavailable",
                    },
                )

    # Proceed to next handler
    response = await call_next(request)
    return response
