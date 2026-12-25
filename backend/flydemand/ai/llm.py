"""Thin OpenAI-compatible client for free LLM providers (Groq, Gemini, OpenRouter, Ollama).

Free tiers retire models (404), throttle (429) and get overloaded (503). `chat()` walks a
model fallback chain on those errors and remembers which model last worked, so one
overloaded model doesn't add latency to every request.
"""
from __future__ import annotations

import json
import logging
import os
import re
import threading
import time
from typing import Any

from ..config import settings

log = logging.getLogger(__name__)

RETRYABLE = ("NotFoundError", "RateLimitError", "InternalServerError", "APITimeoutError",
             "APIConnectionError", "ServiceUnavailableError", "EmptyResponse")
DEMOTE_SECONDS = 300  # skip a failing model for 5 minutes


class LLMUnavailable(RuntimeError):
    pass


class EmptyResponse(RuntimeError):
    pass


_client = None
_lock = threading.Lock()
_demoted: dict[str, float] = {}  # model -> until (epoch seconds)
_last_ok: dict[str, str] = {}


def client():
    global _client
    if not settings.llm_enabled:
        raise LLMUnavailable(
            f"No API key for provider '{settings.llm_provider}'. Set {settings.llm['key_env']} in .env")
    if _client is None:
        from openai import OpenAI
        cfg = settings.llm
        # retries are handled by walking the model chain instead
        _client = OpenAI(api_key=cfg["api_key"], base_url=cfg["base_url"],
                         timeout=20 if os.environ.get("VERCEL") else 45, max_retries=0)
    return _client


def _chain() -> list[str]:
    models = settings.llm["models"]
    now = time.time()
    healthy = [m for m in models if _demoted.get(m, 0) < now]
    ordered = healthy or models  # if everything is demoted, try them all anyway
    last = _last_ok.get("model")
    if last in ordered:
        ordered = [last] + [m for m in ordered if m != last]
    return ordered


def status() -> dict[str, Any]:
    cfg = settings.llm
    return {"provider": settings.llm_provider, "model": _last_ok.get("model", cfg["model"]),
            "models": cfg["models"], "enabled": settings.llm_enabled, "key_env": cfg["key_env"]}


def chat(messages: list[dict], tools: list[dict] | None = None, temperature: float = 0.3,
         json_mode: bool = False, max_tokens: int = 2500):
    base: dict[str, Any] = {"messages": messages, "temperature": temperature, "max_tokens": max_tokens}
    if tools:
        base["tools"] = tools
        base["tool_choice"] = "auto"
    if json_mode:
        base["response_format"] = {"type": "json_object"}
    if settings.llm.get("reasoning_effort"):
        base["reasoning_effort"] = settings.llm["reasoning_effort"]

    errors = []
    for model in _chain():
        kwargs = {**base, "model": model}
        for _attempt in range(2):  # second attempt only strips unsupported params
            try:
                resp = client().chat.completions.create(**kwargs)
                msg = resp.choices[0].message
                if not (msg.content or msg.tool_calls):
                    raise EmptyResponse(f"{model} returned no content")
                with _lock:
                    _last_ok["model"] = model
                    _demoted.pop(model, None)
                resp.model_used = model  # type: ignore[attr-defined]
                return resp
            except LLMUnavailable:
                raise
            except Exception as e:  # noqa: BLE001
                text = str(e)
                if "response_format" in text and "response_format" in kwargs:
                    kwargs.pop("response_format")
                    continue
                if "reasoning_effort" in text and "reasoning_effort" in kwargs:
                    kwargs.pop("reasoning_effort")
                    continue
                name = type(e).__name__
                errors.append(f"{model}: {name}")
                if name in RETRYABLE or isinstance(e, EmptyResponse):
                    with _lock:
                        _demoted[model] = time.time() + DEMOTE_SECONDS
                    log.warning("LLM model %s failed (%s); trying next", model, name)
                    break
                raise
    raise RuntimeError("All LLM models failed: " + "; ".join(errors))


def parse_json(text: str) -> dict:
    """Parse JSON from a model reply, tolerating ```json fences or leading prose."""
    text = text.strip()
    m = re.search(r"```(?:json)?\s*(\{.*\})\s*```", text, re.S)
    if m:
        text = m.group(1)
    else:
        start, end = text.find("{"), text.rfind("}")
        if start >= 0 and end > start:
            text = text[start:end + 1]
    return json.loads(text)
