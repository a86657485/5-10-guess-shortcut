#!/usr/bin/env python3
"""五10 预览服务：学生壳 + /intro + /teacher + Godot Web 导出目录。
禁止占用 8797/8809/8766。classroomReady 保持 False。"""
from __future__ import annotations

import json
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent
PORT = 8840
FORBIDDEN = {8797, 8809, 8766}

LOCK = threading.Lock()
STATE = {
    "events": [],
    "by_student": {},
    "exam_open": True,
    "misreads": {"M1": 0, "M2": 0, "M3": 0, "M4": 0},
}

def load_roster():
    path = ROOT / "private" / "roster.json"
    return json.loads(path.read_text(encoding="utf-8"))

ROSTER = load_roster()
DENOM = len(ROSTER)

class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, fmt, *args):
        print("[g5l10]", fmt % args)

    def _json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _redirect(self, loc):
        self.send_response(302)
        self.send_header("Location", loc)
        self.end_headers()

    def do_GET(self):
        path = urlparse(self.path).path
        if path in ("/", "/student", "/student/"):
            return self._redirect("/static/student.html")
        if path in ("/teacher", "/teacher/"):
            # serve teacher/index.html
            self.path = "/teacher/index.html"
            return super().do_GET()
        if path in ("/intro", "/intro/"):
            self.path = "/intro/intro.html"
            return super().do_GET()
        if path in ("/godot", "/godot/"):
            idx = ROOT / "godot" / "export" / "web" / "index.html"
            if not idx.exists():
                return self._json(503, {
                    "error": "godot_web_export_missing",
                    "hint": "run: godot --headless --path godot --export-release Web godot/export/web/index.html",
                    "editor_fallback": "godot --path /workspace/g5l10/app/godot",
                })
            self.path = "/godot/export/web/index.html"
            return super().do_GET()
        if path.startswith("/godot/") and not path.startswith("/godot/export/"):
            # map /godot/* to export/web/*
            rel = path[len("/godot/"):]
            self.path = "/godot/export/web/" + rel
            return super().do_GET()
        if path == "/api/roster":
            return self._json(200, ROSTER)
        if path == "/api/config":
            cfg = json.loads((ROOT / "data" / "lesson_config.json").read_text(encoding="utf-8"))
            return self._json(200, cfg)
        if path == "/api/teacher":
            return self._json(200, teacher_snapshot())
        if path == "/api/exam_bank":
            return self._json(200, load_exam_bank())
        if path == "/api/progress":
            sid = urlparse(self.path).query  # unused; list not exposed on GET without id
            return self._json(200, {"note": "use POST to save; GET per-student via localStorage stub"})
        return super().do_GET()

    def do_POST(self):
        path = urlparse(self.path).path
        length = int(self.headers.get("Content-Length", "0") or 0)
        raw = self.rfile.read(length) if length else b"{}"
        try:
            data = json.loads(raw.decode("utf-8") or "{}")
        except json.JSONDecodeError:
            return self._json(400, {"error": "bad_json"})
        with LOCK:
            if path == "/api/evidence":
                sid = str(data.get("studentId", "guest"))
                st = STATE["by_student"].setdefault(sid, {"evidence": {}, "stations": {}, "hintUsed": 0})
                st["evidence"][str(data.get("key"))] = bool(data.get("value"))
                STATE["events"].append({"type": "evidence", **data})
                return self._json(200, {"ok": True})
            if path == "/api/hint":
                sid = str(data.get("studentId", "guest"))
                st = STATE["by_student"].setdefault(sid, {"evidence": {}, "stations": {}, "hintUsed": 0})
                st["hintUsed"] = int(st.get("hintUsed", 0)) + 1
                return self._json(200, {"ok": True, "hintUsed": st["hintUsed"]})
            if path == "/api/station":
                sid = str(data.get("studentId", "guest"))
                st = STATE["by_student"].setdefault(sid, {"evidence": {}, "stations": {}, "hintUsed": 0})
                st["stations"][str(data.get("stationId"))] = bool(data.get("passed"))
                return self._json(200, {"ok": True})
            if path == "/api/progress":
                sid = str(data.get("studentId", "guest"))
                st = STATE["by_student"].setdefault(sid, {"evidence": {}, "stations": {}, "hintUsed": 0, "progress": {}})
                prev = st.get("progress") or {}
                merged = dict(prev)
                merged.update(data)
                # 基础分取较大值，挑战单独存
                if "baseScore" in prev or "baseScore" in data:
                    merged["baseScore"] = max(int(prev.get("baseScore", 0)), int(data.get("baseScore", 0)))
                st["progress"] = merged
                if "evidence" in data and isinstance(data["evidence"], dict):
                    st["evidence"].update({k: bool(v) for k, v in data["evidence"].items()})
                spass = data.get("stationPass") or (merged.get("stationPass") if isinstance(merged, dict) else None)
                if isinstance(spass, dict):
                    for k, v in spass.items():
                        st["stations"][str(k)] = bool(v)
                # optional display fields for teacher rows
                if data.get("displayName"):
                    st["displayName"] = str(data.get("displayName"))
                if data.get("classId"):
                    st["classId"] = str(data.get("classId"))
                return self._json(200, {"ok": True, "baseScore": merged.get("baseScore", 0), "stations": st.get("stations", {})})
            if path == "/api/exam_control":
                STATE["exam_open"] = bool(data.get("open", False))
                return self._json(200, {"ok": True, "exam_open": STATE["exam_open"]})
        return self._json(404, {"error": "not_found"})


def load_exam_bank():
    """Hot-plug: /workspace/g5l10/考核/questions.json（含 questions[]）。"""
    bank_dir = ROOT.parent / "考核"
    app_mirror = ROOT / "data" / "assessment"
    app_mirror.mkdir(parents=True, exist_ok=True)
    items = []
    meta = {}
    files = []
    src = bank_dir / "questions.json"
    if src.exists() and src.stat().st_size > 0:
        # mirror for app packaging
        dest = app_mirror / "questions.json"
        dest.write_bytes(src.read_bytes())
        files.append(src.name)
        try:
            payload = json.loads(src.read_text(encoding="utf-8"))
            meta = {k: payload.get(k) for k in (
                "version", "status", "passLine", "paperRule", "quizOpenRule", "dod", "tiers"
            ) if k in payload}
            qs = payload.get("questions") or payload.get("items") or []
            if isinstance(qs, list):
                items = qs
        except Exception as e:
            files.append(f"parse_error:{e}")
    for f in sorted(bank_dir.glob("*.md")):
        files.append(f.name)
    ready = len(items) > 0
    return {
        "ready": ready,
        "count": len(items),
        "items": items,
        "meta": meta,
        "files": files,
        "policy": {
            "shuffle_by_student": True,
            "review_retry": True,
            "reward_requires_pass": True,
            "pass_line_pct": 0.8,
            "recommendedThreshold": max(13, int((meta.get("passLine") or {}).get("recommendedThreshold") or (meta.get("passLine") or {}).get("threshold") or 13)),
            "workPassMin": 13,  # 总管代批工作线：≥13／16 APPROVED_WORKING
            "passLinePending": False,
            "passLineApprovedWorking": True,
            "baseCount": (meta.get("passLine") or {}).get("baseCount", 16),
            "passLine": meta.get("passLine") or {},
        },
        "classroomReady": False,
    }


def teacher_snapshot():
    with LOCK:
        students = []
        entered = 0
        hint_total = 0
        exam_started = 0
        passed = 0
        funnel = {"S1": 0, "S2": 0, "S3": 0}
        evidence_hits = 0
        evidence_slots = 0
        name_by_id = {r["id"]: r for r in ROSTER}
        for sid, st in STATE["by_student"].items():
            entered += 1
            hint_total += int(st.get("hintUsed", 0))
            ev = st.get("evidence") or {}
            evidence_hits += sum(1 for v in ev.values() if v)
            evidence_slots += 7
            stations = st.get("stations") or {}
            for k in ("S1", "S2", "S3"):
                if stations.get(k):
                    funnel[k] += 1
            meta = name_by_id.get(sid, {"name": sid, "classId": "?"})
            students.append({
                "classId": meta.get("classId", "?"),
                "name": meta.get("name", sid),
                "funnel": "".join("●" if stations.get(k) else "○" for k in ("S1", "S2", "S3")),
                "evidenceCount": sum(1 for v in ev.values() if v),
                "hintUsed": st.get("hintUsed", 0),
                "exam": "可开" if all(stations.get(k) for k in ("S1", "S2", "S3")) else "未齐",
            })
            if all(stations.get(k) for k in ("S1", "S2", "S3")):
                exam_started += 1
        mastery = int(100 * evidence_hits / evidence_slots) if evidence_slots else None
        return {
            "denominator": DENOM,
            "entered": entered,
            "masteryPct": mastery,
            "hintTotal": hint_total,
            "examStarted": exam_started,
            "passed": passed,
            "funnel": [{"id": k, "count": funnel[k]} for k in ("S1", "S2", "S3")],
            "misreads": [{"id": k, "count": v} for k, v in STATE["misreads"].items()],
            "students": students[:80],
            "exam_open": STATE["exam_open"],
            "classroomReady": False,
        }

def main():
    if PORT in FORBIDDEN:
        raise SystemExit(f"port {PORT} forbidden")
    # ensure export dir exists
    (ROOT / "godot" / "export" / "web").mkdir(parents=True, exist_ok=True)
    httpd = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"g5l10 preview http://127.0.0.1:{PORT}/  (student)  /intro/  /teacher/  classroomReady=false")
    httpd.serve_forever()

if __name__ == "__main__":
    main()
