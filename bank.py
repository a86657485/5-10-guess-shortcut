"""分层考核题库：严格剥离答案防泄密、按学生确定性打乱选项、服务端判分与复盘。"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent
BANK_PATH = ROOT / "data" / "assessment" / "questions.json"

CLIENT_ALLOWED_FIELDS = (
    "id",
    "code",
    "tier",
    "type",
    "prompt",
    "options",
    "cards",
    "slots",
    "stateAxis",
    "timeline",
    "table",
    "guides",
    "interaction",
)

FORBIDDEN_CLIENT_FIELDS = {
    "answer",
    "accept",
    "analysis",
    "explain",
    "misconception",
    "misconceptionMap",
    "literacy",
    "ctTags",
    "soloLevel",
    "goalIds",
    "goalTags",
    "examPoint",
    "teacherNote",
    "returnHint",
    "deletionCheck",
    "reverseDebug",
    "blueprintId",
}


def deterministic_shuffle(items: list[Any], seed_text: str) -> list[Any]:
    """Deterministic Fisher-Yates shuffle keyed by student + question id."""
    arr = list(items)
    if len(arr) <= 1:
        return arr
    digest = hashlib.sha256(seed_text.encode("utf-8")).digest()
    state = int.from_bytes(digest[:8], "big") or 0x9E3779B97F4A7C15
    for i in range(len(arr) - 1, 0, -1):
        state = (state * 6364136223846793005 + 1442695040888963407) & ((1 << 64) - 1)
        j = state % (i + 1)
        arr[i], arr[j] = arr[j], arr[i]
    return arr


class QuestionBank:
    def __init__(self, path: Path = BANK_PATH):
        self.path = path
        self.raw = json.loads(path.read_text(encoding="utf-8"))
        self.questions: list[dict] = list(self.raw.get("questions") or [])
        self.by_id: dict[str, dict] = {q["id"]: q for q in self.questions}
        self.base_questions = [q for q in self.questions if q.get("tier") == "base"]
        self.challenge_questions = [q for q in self.questions if q.get("tier") == "challenge"]
        self.base_count = len(self.base_questions)
        self.challenge_count = len(self.challenge_questions)
        pass_cfg = self.raw.get("passLine") or {}
        self.pass_min = int(pass_cfg.get("threshold") or pass_cfg.get("recommendedThreshold") or 13)
        self.pass_pct = 0.80

    def public_paper(self, student_id: str, tier: str = "all") -> dict:
        """Return student-safe paper with ZERO answers, explanations, or misconception tags."""
        if tier == "base":
            src = self.base_questions
        elif tier == "challenge":
            src = self.challenge_questions
        else:
            src = self.questions
        safe_items = []
        for q in src:
            item: dict[str, Any] = {}
            for k in CLIENT_ALLOWED_FIELDS:
                if k in q and k not in FORBIDDEN_CLIENT_FIELDS:
                    item[k] = q[k]
            qid = str(q["id"])
            seed = f"{student_id}|{qid}|g5l10"
            if isinstance(item.get("options"), list):
                item["options"] = deterministic_shuffle(item["options"], seed)
            if isinstance(item.get("cards"), list):
                item["cards"] = deterministic_shuffle(item["cards"], seed + "|cards")
            safe_items.append(item)
        return {
            "ready": True,
            "count": len(safe_items),
            "baseCount": self.base_count,
            "challengeCount": self.challenge_count,
            "passMin": self.pass_min,
            "passPercent": int(self.pass_pct * 100),
            "items": safe_items,
        }

    def grade(self, tier: str, answers: dict[str, Any]) -> dict:
        """Server-side grading for base or challenge tier."""
        target_qs = self.base_questions if tier == "base" else self.challenge_questions
        correct = 0
        review = []
        by_goal: dict[str, dict[str, int]] = {}
        misconceptions: list[dict[str, str]] = []

        for q in target_qs:
            qid = q["id"]
            submitted = answers.get(qid)
            qtype = q.get("type", "")
            is_correct = False
            display_your = ""
            display_ref = str(q.get("answer", ""))

            if qtype == "order_sort" and isinstance(submitted, list):
                norm_ids = [str(x) for x in submitted]
                accept_list = q.get("accept") or []
                is_correct = any(norm_ids == [str(a) for a in acc] for acc in accept_list)
                card_map = {str(c["id"]): str(c["text"]) for c in (q.get("cards") or [])}
                display_your = " → ".join(card_map.get(cid, cid) for cid in norm_ids) if norm_ids else "未作答"
            else:
                sval = str(submitted).strip() if submitted is not None else ""
                display_your = sval or "未作答"
                is_correct = sval == display_ref

            if is_correct:
                correct += 1
            else:
                mmap = q.get("misconceptionMap") or {}
                m_entry = mmap.get(display_your) if isinstance(mmap, dict) else None
                m_id = str((m_entry or {}).get("misconceptionId") or q.get("misconception") or "")
                m_exp = str((m_entry or {}).get("explain") or "")
                if m_id:
                    misconceptions.append({"qid": qid, "id": m_id, "explain": m_exp})

            for g in (q.get("goalIds") or []):
                slot = by_goal.setdefault(str(g), {"ok": 0, "total": 0})
                slot["total"] += 1
                if is_correct:
                    slot["ok"] += 1

            # Student-facing review: plain Chinese explanation & station return hint; NO internal M1/G1 tags!
            review.append({
                "id": qid,
                "prompt": q.get("prompt", ""),
                "correct": is_correct,
                "yourAnswer": display_your,
                "reference": display_ref,
                "explain": q.get("explain") or q.get("analysis") or "",
                "returnStation": _friendly_return_station(q.get("returnHint", "")),
            })

        total = len(target_qs)
        pct = round(100 * correct / max(1, total))
        passed = (correct >= self.pass_min and (correct / max(1, total)) >= self.pass_pct) if tier == "base" else (correct == total)
        return {
            "tier": tier,
            "correct": correct,
            "total": total,
            "score": pct,
            "passMin": self.pass_min if tier == "base" else None,
            "passed": passed,
            "rewardUnlocked": bool(passed) if tier == "base" else False,
            "byGoal": by_goal,
            "misconceptions": misconceptions,
            "review": review,
        }

    def teacher_answers(self) -> list[dict]:
        """Full answer key for teacher / test mode ONLY."""
        out = []
        for q in self.questions:
            out.append({
                "id": q["id"],
                "tier": q.get("tier"),
                "type": q.get("type"),
                "goal": q.get("goal"),
                "goalIds": q.get("goalIds") or [],
                "literacy": q.get("literacy") or [],
                "prompt": q.get("prompt"),
                "answer": q.get("answer"),
                "accept": q.get("accept"),
                "explain": q.get("explain") or q.get("analysis") or "",
                "misconception": q.get("misconception", ""),
                "returnHint": q.get("returnHint", ""),
            })
        return out


def _friendly_return_station(hint: str) -> dict:
    h = str(hint or "")
    if "S3" in h or "监控" in h or "时间轴" in h:
        return {"station": "S3", "label": "回第三章 · 监控剪辑室"}
    if "S2" in h or "三步" in h or "次数" in h or "规模" in h:
        return {"station": "S2", "label": "回第二章 · 云端总库飙车台"}
    return {"station": "S1", "label": "回第一章 · 智能储物墙"}
