"""Аналізує logs/app.jsonl та виводить статистику."""
import json
import statistics
from collections import Counter, defaultdict
from pathlib import Path


def analyze(log_file: str = "data/app.log"):
    records = [json.loads(line) for line in Path(log_file).read_text().splitlines() if line.strip()]

    # Тривалість за етапами
    by_stage = defaultdict(list)
    for r in records:
        if "stage" in r and "duration_ms" in r:
            by_stage[r["stage"]].append(r["duration_ms"])

    print("=== Тривалість за етапами ===")
    for stage, durations in by_stage.items():
        if len(durations) >= 2:
            p95 = statistics.quantiles(durations, n=20)[18]
            print(f"{stage}: p50={statistics.median(durations):.0f}ms, p95={p95:.0f}ms, n={len(durations)}")

    # Збої за видом
    errors = Counter(r["kind"] for r in records if r.get("event") == "provider_error")
    print("\n=== Збої за видом ===")
    for kind, count in errors.items():
        print(f"{kind}: {count}")

    # Кеш
    cached = sum(1 for r in records if r.get("cached"))
    print(f"\n=== Кеш: {cached} влучань ===")


if __name__ == "__main__":
    analyze()