import hashlib
import json
import time
from pathlib import Path
from typing import Any


class Cache:
    """Простий TTL-кеш у пам'яті з ключем за sha256."""

    def __init__(self, ttl_s: int = 3600):
        self.ttl_s = ttl_s
        self._data: dict[str, tuple[float, Any]] = {}

    def _key(self, model: str, prompt_version: str, schema_version: str, messages: list, owner: str = "") -> str:
        payload = json.dumps({
            "model": model,
            "prompt_version": prompt_version,
            "schema_version": schema_version,
            "messages": messages,
            "owner": owner,
        }, sort_keys=True, ensure_ascii=False)
        return hashlib.sha256(payload.encode()).hexdigest()

    def get(self, model: str, prompt_version: str, schema_version: str, messages: list, owner: str = "") -> Any | None:
        key = self._key(model, prompt_version, schema_version, messages, owner)
        if key not in self._data:
            return None
        ts, value = self._data[key]
        if time.monotonic() - ts > self.ttl_s:
            del self._data[key]
            return None
        return value

    def set(self, model: str, prompt_version: str, schema_version: str, messages: list, value: Any, owner: str = "") -> None:
        key = self._key(model, prompt_version, schema_version, messages, owner)
        self._data[key] = (time.monotonic(), value)