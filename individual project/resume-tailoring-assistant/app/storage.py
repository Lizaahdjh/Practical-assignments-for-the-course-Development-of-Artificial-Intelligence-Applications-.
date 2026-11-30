import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app.models import RequestStatus, StoredRequest


class Storage:
    def __init__(self, db_path: str):
        self.db_path = db_path
        Path(db_path).parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.execute("""
                CREATE TABLE IF NOT EXISTS requests (
                    request_id TEXT PRIMARY KEY,
                    created_at TEXT NOT NULL,
                    status TEXT NOT NULL,
                    result_json TEXT
                )
            """)
            conn.execute("""
                CREATE TABLE IF NOT EXISTS feedback (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    request_id TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    rating INTEGER NOT NULL,
                    comment TEXT
                )
            """)
            # Нова таблиця для кешу
            conn.execute("""
                CREATE TABLE IF NOT EXISTS cache (
                    hash TEXT PRIMARY KEY,
                    result_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                )
            """)

    def save_request(self, request_id: str, status: RequestStatus, result: dict[str, Any] | None) -> None:
        now = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            conn.execute(
                "INSERT OR REPLACE INTO requests (request_id, created_at, status, result_json) VALUES (?, ?, ?, ?)",
                (request_id, now, status.value, json.dumps(result) if result is not None else None),
            )

    def get_request(self, request_id: str) -> StoredRequest | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT request_id, created_at, status, result_json FROM requests WHERE request_id = ?",
                (request_id,),
            ).fetchone()
        if row is None:
            return None
        return StoredRequest(
            request_id=row["request_id"],
            created_at=row["created_at"],
            status=RequestStatus(row["status"]),
            result=json.loads(row["result_json"]) if row["result_json"] else None,
        )

    def save_feedback(self, request_id: str, rating: int, comment: str | None = None) -> None:
        now = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            conn.execute(
                "INSERT INTO feedback (request_id, created_at, rating, comment) VALUES (?, ?, ?, ?)",
                (request_id, now, rating, comment),
            )

    def get_cached_result(self, input_hash: str) -> dict | None:
        with self._connect() as conn:
            row = conn.execute("SELECT result_json FROM cache WHERE hash = ?", (input_hash,)).fetchone()
        return json.loads(row["result_json"]) if row else None

    def save_cached_result(self, input_hash: str, result: dict) -> None:
        now = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            conn.execute(
                "INSERT OR REPLACE INTO cache (hash, result_json, created_at) VALUES (?, ?, ?)",
                (input_hash, json.dumps(result), now),
            )

    def ping(self) -> bool:
        try:
            with self._connect() as conn:
                conn.execute("SELECT 1")
            return True
        except sqlite3.Error:
            return False