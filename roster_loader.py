"""五年级名单加载与测试身份隔离（正式名单只读，绝不回写或打包进便携包）。"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
FORMAL_PATH = ROOT / "private" / "roster.json"
ALLOWED_CLASSES = ("501", "502", "503", "504")

TEST_ROSTER = [
    {"id": "test-501-01", "classId": "501", "name": "体验员小晴", "test": True},
    {"id": "test-501-02", "classId": "501", "name": "体验员阿宇", "test": True},
    {"id": "test-502-01", "classId": "502", "name": "体验员晨晨", "test": True},
    {"id": "test-502-02", "classId": "502", "name": "体验员乐乐", "test": True},
    {"id": "test-503-01", "classId": "503", "name": "体验员嘉嘉", "test": True},
    {"id": "test-503-02", "classId": "503", "name": "体验员思思", "test": True},
    {"id": "test-504-01", "classId": "504", "name": "体验员浩浩", "test": True},
    {"id": "test-504-02", "classId": "504", "name": "体验员语桐", "test": True},
]

TEACHER_TEST_ACCOUNT = {
    "id": "501-99",
    "classId": "501",
    "name": "教师试教号",
    "teacherTest": True,
}


def load_formal(path: Path = FORMAL_PATH) -> list[dict]:
    if not path.is_file():
        raise FileNotFoundError(str(path))
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, list) or not data:
        raise ValueError("formal roster must be a non-empty list")
    cleaned = []
    seen = set()
    for row in data:
        sid = str(row.get("id", "")).strip()
        cid = str(row.get("classId", "")).strip()
        name = str(row.get("name", "")).strip()
        if not sid or not cid or not name or sid in seen:
            continue
        seen.add(sid)
        cleaned.append({"id": sid, "classId": cid, "name": name})
    if not cleaned:
        raise ValueError("formal roster has no valid rows")
    return cleaned


def resolve_roster(test_mode: bool = True, formal: bool = False) -> tuple[list[dict], bool]:
    """Return (roster_rows, is_test_roster)."""
    if formal and not test_mode and FORMAL_PATH.is_file():
        return load_formal(FORMAL_PATH), False
    return [dict(r) for r in TEST_ROSTER], True


def make_manual_student_id(class_id: str, name: str) -> str:
    """Stable ID for out-of-roster manual login so homonyms in different classes stay isolated."""
    norm = f"{class_id.strip()}|{name.strip()}"
    digest = hashlib.sha256(norm.encode("utf-8")).hexdigest()[:10]
    return f"manual-{class_id.strip()}-{digest}"
