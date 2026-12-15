#!/usr/bin/env python3
"""55 台机房并发压测脚本（使用临时数据目录，不触碰正式课堂数据与保留端口）。"""
from __future__ import annotations

import json
import os
import statistics
import sys
import tempfile
import threading
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from server import Application, make_server


def _req(base: str, path: str, payload: dict | None = None, gzip_ok: bool = False) -> tuple[int, float, bytes]:
    t0 = time.perf_counter()
    headers = {}
    if gzip_ok:
        headers["Accept-Encoding"] = "gzip"
    data = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(base + path, data=data, headers=headers, method=("POST" if data is not None else "GET"))
    with urllib.request.urlopen(req, timeout=15) as resp:
        body = resp.read()
        return resp.status, (time.perf_counter() - t0) * 1000.0, body


def _worker(base: str, idx: int, base_answers: dict) -> tuple[int, list[float], str | None]:
    latencies: list[float] = []
    cls = f"50{(idx // 14) + 1}"
    sid = f"{cls}-{(idx % 14) + 1:02d}"
    name = f"压测生{idx:02d}"
    try:
        # 1. Static assets (gzip)
        for p in ("/static/student.html", "/static/css/rpg_world.css", "/static/js/rpg_world.js", "/static/css/station.css", "/static/exam.html"):
            code, ms, _ = _req(base, p, gzip_ok=True)
            latencies.append(ms)
            if code != 200:
                return idx, latencies, f"static {p} -> {code}"

        # 2. Login
        code, ms, raw = _req(base, "/api/login", {"studentId": sid, "classId": cls, "name": name, "manual": False})
        latencies.append(ms)
        if code != 200:
            return idx, latencies, f"login -> {code}"

        # 3. S1 burst (guess 50 -> 75 -> 62 -> 56 -> 59 -> 58 + unsorted + triad + observe)
        for g in (50, 75, 62, 56, 59, 58):
            code, ms, _ = _req(base, "/api/s1/guess", {"studentId": sid, "guess": g})
            latencies.append(ms)
            if code != 200:
                return idx, latencies, f"s1 guess -> {code}"
        _req(base, "/api/s1/unsorted_test", {"studentId": sid})
        _req(base, "/api/s1/unsorted_answer", {"studentId": sid, "choice": "need_order"})
        _req(base, "/api/s1/triad", {"studentId": sid, "answers": {"object": "box_id", "range": "1_100", "condition": "hlc"}})
        _req(base, "/api/s1/observe", {"studentId": sid, "answers": {"blue": "excluded", "orange": "active", "rule": "halve"}})

        # 4. S2 chip + S3 triad
        code, ms, _ = _req(base, "/api/s2/chip_run", {"studentId": sid, "order": ["mid_cmp", "split_half", "repeat"], "gtBranch": "smaller", "ltBranch": "larger"})
        latencies.append(ms)
        if code != 200:
            return idx, latencies, f"s2 chip -> {code}"
        _req(base, "/api/s3/triad", {"studentId": sid, "answers": {"object": "theft_moment", "range": "8_20", "condition": "box_state"}})
        code, ms, _ = _req(base, "/api/s3/inspect", {"studentId": sid, "minute": 14 * 60})
        latencies.append(ms)
        if code != 200:
            return idx, latencies, f"s3 inspect -> {code}"

        # 5. Teacher snapshot read concurrent check (every 10th worker)
        if idx % 10 == 0:
            code, ms, _ = _req(base, "/api/teacher")
            latencies.append(ms)
            if code != 200:
                return idx, latencies, f"teacher -> {code}"

        return idx, latencies, None
    except Exception as exc:
        return idx, latencies, f"exception: {exc}"


def main() -> int:
    os.environ["G5L10_QUIET"] = "1"
    with tempfile.TemporaryDirectory(prefix="g5l10_load55_") as tmpdir:
        app = Application(data_dir=tmpdir, test_mode=True, formal=False)
        # Seed a 55-student fictional roster matching the 55 concurrent threads
        fake_roster = []
        for i in range(55):
            cls = f"50{(i // 14) + 1}"
            sid = f"{cls}-{(i % 14) + 1:02d}"
            fake_roster.append({"id": sid, "classId": cls, "name": f"压测生{i:02d}"})
        app.store.roster = fake_roster
        app.store.roster_by_id = {r["id"]: r for r in fake_roster}
        app.store.denominator = len(fake_roster)
        httpd = make_server(app, "127.0.0.1", 0)
        port = httpd.server_address[1]
        base = f"http://127.0.0.1:{port}"
        th = threading.Thread(target=httpd.serve_forever, daemon=True)
        th.start()
        try:
            base_answers = {q["id"]: q.get("answer") for q in app.bank.base_questions}
            t_start = time.perf_counter()
            all_lat: list[float] = []
            failures: list[str] = []
            with ThreadPoolExecutor(max_workers=55) as ex:
                futs = [ex.submit(_worker, base, i, base_answers) for i in range(55)]
                for f in as_completed(futs):
                    i, lats, err = f.result()
                    all_lat.extend(lats)
                    if err:
                        failures.append(f"worker#{i}: {err}")
            elapsed = time.perf_counter() - t_start
            all_lat.sort()
            p50 = statistics.median(all_lat) if all_lat else 0
            p95 = all_lat[int(len(all_lat) * 0.95)] if all_lat else 0
            p99 = all_lat[int(len(all_lat) * 0.99)] if all_lat else 0
            print(f"[load_55] 55 threads · {len(all_lat)} requests in {elapsed:.2f}s · "
                  f"p50={p50:.1f}ms p95={p95:.1f}ms p99={p99:.1f}ms · failures={len(failures)}")
            if failures:
                for msg in failures[:10]:
                    print("  FAIL:", msg)
                return 1
            return 0
        finally:
            httpd.shutdown()
            httpd.server_close()
            app.store.close()


if __name__ == "__main__":
    sys.exit(main())
