"""SQLite WAL 持久化存储：按日期/课次分库、过程证据分级、去重积分、教师测试号严格隔离与卡点聚合。"""
from __future__ import annotations

import datetime as dt
import json
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any

from bank import QuestionBank
from roster_loader import TEACHER_TEST_ACCOUNT, resolve_roster
from stations import EVIDENCE_KEYS, STATION_EVIDENCE, STATION_POINTS

# 通关金币发放表（同学生同轮同里程碑只发放一次，与测评成绩和达标线完全隔离）
COIN_MILESTONES = {
    "S1": 60,
    "S2": 80,
    "S3": 100,
    "EXAM_BASE": 100,
    "REWARD_WIN": 60,
}

# 驿站装备与装扮商店目录（纯外观、工具视觉特效与荣誉展示，不代做答题、不破坏学习证据）
SHOP_CATALOG = [
    {
        "id": "visor_neon",
        "slot": "head",
        "slotLabel": "头部装扮",
        "price": 50,
        "icon": "🥽",
        "name": "折半霓虹护目镜",
        "desc": "为小南戴上青金折半目镜，激光瞄准科技感拉满！",
        "accent": "#38BDF8",
    },
    {
        "id": "hat_detective",
        "slot": "head",
        "slotLabel": "头部装扮",
        "price": 80,
        "icon": "🎩",
        "name": "金牌侦探徽章帽",
        "desc": "第 10 号驿站首席小侦探礼帽，配有金色星徽！",
        "accent": "#F59E0B",
    },
    {
        "id": "cape_starlight",
        "slot": "aura",
        "slotLabel": "星光披风/光环",
        "price": 60,
        "icon": "🧣",
        "name": "科技节星光披风",
        "desc": "行走与冲刺时身后扬起温暖星尘披风与流光尾迹！",
        "accent": "#F97316",
    },
    {
        "id": "halo_gold",
        "slot": "aura",
        "slotLabel": "星光披风/光环",
        "price": 100,
        "icon": "✨",
        "name": "算法大师双环光阵",
        "desc": "小南脚下展开翡翠与琥珀双层旋转光环，排面十足！",
        "accent": "#10B981",
    },
    {
        "id": "tool_aurora",
        "slot": "tool",
        "slotLabel": "工具皮肤",
        "price": 60,
        "icon": "⚡",
        "name": "极光脉冲装备组",
        "desc": "升级青紫极光激光束、磁浮极光滑板尾焰与蓝银特效剪刀！",
        "accent": "#818CF8",
    },
    {
        "id": "tool_golden",
        "slot": "tool",
        "slotLabel": "工具皮肤",
        "price": 110,
        "icon": "👑",
        "name": "黄金传奇工具组",
        "desc": "璀璨黄金激光脉冲、烈焰金滑板与黄金导演剪辑剪！",
        "accent": "#FBBF24",
    },
]
SHOP_BY_ID = {item["id"]: item for item in SHOP_CATALOG}
VALID_SHOP_SLOTS = ("head", "aura", "tool")


def _now_iso() -> str:
    return dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")


class ClassroomStore:
    def __init__(self, data_dir: str | Path, test_mode: bool = True, formal: bool = False):
        self.data_dir = Path(data_dir)
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.test_mode = bool(test_mode)
        self.formal = bool(formal)
        self.roster, self.is_test_roster = resolve_roster(test_mode=self.test_mode, formal=self.formal)
        self.roster_by_id = {r["id"]: r for r in self.roster}
        self.denominator = len(self.roster)

        today = dt.datetime.now().strftime("%Y%m%d")
        mode_tag = "classroom" if (self.formal and not self.test_mode) else "tryout"
        self.round_id = f"g5l10-{today}-{mode_tag}"
        self.db_path = self.data_dir / f"g5l10_{today}_{mode_tag}.sqlite3"
        self.lock = threading.RLock()
        self.conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self._init_schema()

    def _init_schema(self) -> None:
        with self.lock:
            cur = self.conn.cursor()
            cur.execute("PRAGMA journal_mode=WAL;")
            cur.execute("PRAGMA synchronous=NORMAL;")
            cur.execute("PRAGMA busy_timeout=5000;")
            cur.executescript("""
                CREATE TABLE IF NOT EXISTS meta (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS students (
                    student_id TEXT PRIMARY KEY,
                    class_id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    is_test INTEGER NOT NULL DEFAULT 0,
                    intro_seen INTEGER NOT NULL DEFAULT 0,
                    intro_choice TEXT NOT NULL DEFAULT '',
                    hint_quota INTEGER NOT NULL DEFAULT 3,
                    hint_used INTEGER NOT NULL DEFAULT 0,
                    last_hint_key TEXT NOT NULL DEFAULT '',
                    points INTEGER NOT NULL DEFAULT 0,
                    stars INTEGER NOT NULL DEFAULT 0,
                    coins INTEGER NOT NULL DEFAULT 0,
                    owned_items_json TEXT NOT NULL DEFAULT '[]',
                    equipped_json TEXT NOT NULL DEFAULT '{}',
                    exam_unlocked INTEGER NOT NULL DEFAULT 0,
                    first_base_score INTEGER,
                    best_base_score INTEGER,
                    last_base_correct INTEGER,
                    base_passed INTEGER NOT NULL DEFAULT 0,
                    best_challenge_score INTEGER,
                    reward_unlocked INTEGER NOT NULL DEFAULT 0,
                    reward_stars INTEGER NOT NULL DEFAULT 0,
                    reward_runs INTEGER NOT NULL DEFAULT 0,
                    state_json TEXT NOT NULL DEFAULT '{}',
                    updated_at TEXT NOT NULL DEFAULT ''
                );
                CREATE TABLE IF NOT EXISTS evidence (
                    student_id TEXT NOT NULL,
                    ev_key TEXT NOT NULL,
                    passed INTEGER NOT NULL DEFAULT 0,
                    mode TEXT NOT NULL DEFAULT '',
                    attempts INTEGER NOT NULL DEFAULT 0,
                    hint_used_here INTEGER NOT NULL DEFAULT 0,
                    first_detail TEXT NOT NULL DEFAULT '',
                    last_detail TEXT NOT NULL DEFAULT '',
                    updated_at TEXT NOT NULL DEFAULT '',
                    PRIMARY KEY (student_id, ev_key)
                );
                CREATE TABLE IF NOT EXISTS station_awards (
                    student_id TEXT NOT NULL,
                    round_id TEXT NOT NULL,
                    station_id TEXT NOT NULL,
                    points INTEGER NOT NULL,
                    awarded_at TEXT NOT NULL,
                    PRIMARY KEY (student_id, round_id, station_id)
                );
                CREATE TABLE IF NOT EXISTS coin_awards (
                    student_id TEXT NOT NULL,
                    round_id TEXT NOT NULL,
                    milestone_id TEXT NOT NULL,
                    coins INTEGER NOT NULL,
                    awarded_at TEXT NOT NULL,
                    PRIMARY KEY (student_id, round_id, milestone_id)
                );
                CREATE TABLE IF NOT EXISTS misconceptions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    student_id TEXT NOT NULL,
                    code TEXT NOT NULL,
                    station TEXT NOT NULL,
                    detail TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS exam_attempts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    student_id TEXT NOT NULL,
                    tier TEXT NOT NULL,
                    correct INTEGER NOT NULL,
                    total INTEGER NOT NULL,
                    score INTEGER NOT NULL,
                    passed INTEGER NOT NULL,
                    by_goal_json TEXT NOT NULL,
                    answers_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
            """)
            cur.execute("INSERT OR IGNORE INTO meta(key, value) VALUES ('exam_open', '1')")
            cur.execute("INSERT OR IGNORE INTO meta(key, value) VALUES ('round_id', ?)", (self.round_id,))
            cur.execute("INSERT OR IGNORE INTO meta(key, value) VALUES ('classroom_ready', '0')")
            # Safe schema upgrade for existing DBs created before coin/shop columns
            existing_cols = {r["name"] for r in cur.execute("PRAGMA table_info(students)").fetchall()}
            if "coins" not in existing_cols:
                cur.execute("ALTER TABLE students ADD COLUMN coins INTEGER NOT NULL DEFAULT 0")
            if "owned_items_json" not in existing_cols:
                cur.execute("ALTER TABLE students ADD COLUMN owned_items_json TEXT NOT NULL DEFAULT '[]'")
            if "equipped_json" not in existing_cols:
                cur.execute("ALTER TABLE students ADD COLUMN equipped_json TEXT NOT NULL DEFAULT '{}'")
            self.conn.commit()

    def close(self) -> None:
        with self.lock:
            self.conn.close()

    def is_exam_open(self) -> bool:
        # v1.41: exams are always open; students auto-unlock once all 3 stations pass
        return True

    def set_exam_open(self, flag: bool) -> bool:
        return True

    def ensure_student(self, student_id: str, class_id: str = "", name: str = "", is_test: bool = False) -> dict:
        sid = str(student_id).strip()
        if not sid:
            raise ValueError("student_id required")
        if sid == TEACHER_TEST_ACCOUNT["id"]:
            is_test = True
            class_id = class_id or TEACHER_TEST_ACCOUNT["classId"]
            name = name or TEACHER_TEST_ACCOUNT["name"]
        elif sid in self.roster_by_id:
            r = self.roster_by_id[sid]
            class_id = class_id or r["classId"]
            name = name or r["name"]
        class_id = str(class_id or "501").strip()
        name = str(name or sid).strip()
        now = _now_iso()
        with self.lock:
            row = self.conn.execute("SELECT * FROM students WHERE student_id=?", (sid,)).fetchone()
            if row is None:
                self.conn.execute(
                    """INSERT INTO students(student_id, class_id, name, is_test, updated_at)
                       VALUES (?, ?, ?, ?, ?)""",
                    (sid, class_id, name, 1 if is_test else 0, now),
                )
                self.conn.commit()
            else:
                if name and row["name"] != name and not row["is_test"]:
                    self.conn.execute(
                        "UPDATE students SET class_id=?, name=?, updated_at=? WHERE student_id=?",
                        (class_id, name, now, sid),
                    )
                    self.conn.commit()
        return self.get_student_profile(sid)

    def get_state_blob(self, student_id: str) -> dict:
        with self.lock:
            row = self.conn.execute("SELECT state_json FROM students WHERE student_id=?", (student_id,)).fetchone()
            if not row:
                return {}
            try:
                return json.loads(row["state_json"] or "{}")
            except json.JSONDecodeError:
                return {}

    def save_state_blob(self, student_id: str, blob: dict) -> None:
        with self.lock:
            self.conn.execute(
                "UPDATE students SET state_json=?, updated_at=? WHERE student_id=?",
                (json.dumps(blob, ensure_ascii=False), _now_iso(), student_id),
            )
            self.conn.commit()

    def mark_intro(self, student_id: str, choice: str = "", tried: bool = False) -> dict:
        with self.lock:
            self.conn.execute(
                "UPDATE students SET intro_seen=1, intro_choice=?, updated_at=? WHERE student_id=?",
                (str(choice or ("tried" if tried else "seen")), _now_iso(), student_id),
            )
            self.conn.commit()
        return self.get_student_profile(student_id)

    def record_misconception(self, student_id: str, code: str, station: str, detail: str = "") -> None:
        if not code:
            return
        with self.lock:
            self.conn.execute(
                """INSERT INTO misconceptions(student_id, code, station, detail, created_at)
                   VALUES (?, ?, ?, ?, ?)""",
                (student_id, str(code), str(station), str(detail)[:240], _now_iso()),
            )
            self.conn.commit()

    def use_hint(self, student_id: str, context_key: str) -> dict:
        """Consume 1 active talisman charge only on new context_key (repeat view of same help is free)."""
        with self.lock:
            row = self.conn.execute(
                "SELECT hint_quota, hint_used, last_hint_key FROM students WHERE student_id=?",
                (student_id,),
            ).fetchone()
            if not row:
                self.ensure_student(student_id)
                row = self.conn.execute(
                    "SELECT hint_quota, hint_used, last_hint_key FROM students WHERE student_id=?",
                    (student_id,),
                ).fetchone()
            quota = int(row["hint_quota"])
            used = int(row["hint_used"])
            last_key = str(row["last_hint_key"] or "")
            if context_key and context_key == last_key:
                return {"ok": True, "charged": False, "hintUsed": used, "hintRemaining": max(0, quota - used)}
            if used >= quota:
                return {"ok": False, "charged": False, "hintUsed": used, "hintRemaining": 0}
            used += 1
            self.conn.execute(
                "UPDATE students SET hint_used=?, last_hint_key=?, updated_at=? WHERE student_id=?",
                (used, str(context_key or ""), _now_iso(), student_id),
            )
            self.conn.commit()
            return {"ok": True, "charged": True, "hintUsed": used, "hintRemaining": max(0, quota - used)}

    def record_evidence(
        self,
        student_id: str,
        ev_key: str,
        passed: bool,
        detail: str = "",
        hint_used_here: bool = False,
        transfer_retest: bool = False,
    ) -> dict:
        if ev_key not in EVIDENCE_KEYS:
            raise ValueError(f"unknown evidence key: {ev_key}")
        now = _now_iso()
        with self.lock:
            row = self.conn.execute(
                "SELECT * FROM evidence WHERE student_id=? AND ev_key=?",
                (student_id, ev_key),
            ).fetchone()
            if row is None:
                attempts = 1
                mode = ""
                if passed:
                    mode = "revised" if hint_used_here else "independent"
                self.conn.execute(
                    """INSERT INTO evidence(student_id, ev_key, passed, mode, attempts, hint_used_here, first_detail, last_detail, updated_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (student_id, ev_key, 1 if passed else 0, mode, attempts, 1 if hint_used_here else 0, detail[:240], detail[:240], now),
                )
            else:
                attempts = int(row["attempts"]) + 1
                was_passed = bool(row["passed"])
                prev_mode = str(row["mode"] or "")
                ever_hint = bool(row["hint_used_here"]) or hint_used_here
                new_passed = was_passed or passed
                mode = prev_mode
                if passed:
                    if transfer_retest and prev_mode == "revised":
                        mode = "transfer_independent"
                    elif not prev_mode:
                        mode = "revised" if (attempts > 1 or ever_hint) else "independent"
                self.conn.execute(
                    """UPDATE evidence
                       SET passed=?, mode=?, attempts=?, hint_used_here=?, last_detail=?, updated_at=?
                       WHERE student_id=? AND ev_key=?""",
                    (1 if new_passed else 0, mode, attempts, 1 if ever_hint else 0, detail[:240], now, student_id, ev_key),
                )
            self._recompute_stations_locked(student_id)
            self.conn.commit()
        return self.get_student_profile(student_id)

    def _grant_coins_locked(self, student_id: str, milestone_id: str, now: str) -> int:
        amount = int(COIN_MILESTONES.get(milestone_id, 0))
        if amount <= 0:
            return 0
        cur = self.conn.execute(
            """INSERT OR IGNORE INTO coin_awards(student_id, round_id, milestone_id, coins, awarded_at)
               VALUES (?, ?, ?, ?, ?)""",
            (student_id, self.round_id, milestone_id, amount, now),
        )
        if cur.rowcount > 0:
            self.conn.execute(
                "UPDATE students SET coins = coins + ?, updated_at=? WHERE student_id=?",
                (amount, now, student_id),
            )
            return amount
        return 0

    def _recompute_stations_locked(self, student_id: str) -> dict[str, bool]:
        rows = self.conn.execute("SELECT ev_key, passed FROM evidence WHERE student_id=?", (student_id,)).fetchall()
        ev_map = {r["ev_key"]: bool(r["passed"]) for r in rows}
        st_pass = {}
        now = _now_iso()
        for st_id, reqs in STATION_EVIDENCE.items():
            ok = all(ev_map.get(k, False) for k in reqs)
            st_pass[st_id] = ok
            if ok:
                # Deduplicated station points & coin award per (student, round, station)
                cur = self.conn.execute(
                    """INSERT OR IGNORE INTO station_awards(student_id, round_id, station_id, points, awarded_at)
                       VALUES (?, ?, ?, ?, ?)""",
                    (student_id, self.round_id, st_id, STATION_POINTS[st_id], now),
                )
                if cur.rowcount > 0:
                    self.conn.execute(
                        "UPDATE students SET points = points + ?, stars = stars + 1, updated_at=? WHERE student_id=?",
                        (STATION_POINTS[st_id], now, student_id),
                    )
                self._grant_coins_locked(student_id, st_id, now)
        # Once exam_unlocked is earned, modifying a station later does NOT revoke exam access.
        if all(st_pass.values()):
            self.conn.execute(
                "UPDATE students SET exam_unlocked=1, updated_at=? WHERE student_id=?",
                (now, student_id),
            )
        return st_pass

    def record_exam_attempt(self, student_id: str, grade_result: dict, answers: dict) -> dict:
        tier = str(grade_result["tier"])
        correct = int(grade_result["correct"])
        total = int(grade_result["total"])
        score = int(grade_result["score"])
        passed = bool(grade_result["passed"])
        now = _now_iso()
        with self.lock:
            self.conn.execute(
                """INSERT INTO exam_attempts(student_id, tier, correct, total, score, passed, by_goal_json, answers_json, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    student_id,
                    tier,
                    correct,
                    total,
                    score,
                    1 if passed else 0,
                    json.dumps(grade_result.get("byGoal") or {}, ensure_ascii=False),
                    json.dumps(answers, ensure_ascii=False),
                    now,
                ),
            )
            row = self.conn.execute(
                "SELECT first_base_score, best_base_score, base_passed, best_challenge_score FROM students WHERE student_id=?",
                (student_id,),
            ).fetchone()
            if tier == "base":
                first_s = row["first_base_score"] if (row and row["first_base_score"] is not None) else score
                best_s = max(score, int(row["best_base_score"])) if (row and row["best_base_score"] is not None) else score
                ever_passed = bool(row["base_passed"]) if row else False
                new_passed = ever_passed or passed
                self.conn.execute(
                    """UPDATE students
                       SET first_base_score=?, best_base_score=?, last_base_correct=?,
                           base_passed=?, reward_unlocked=?, updated_at=?
                       WHERE student_id=?""",
                    (first_s, best_s, correct, 1 if new_passed else 0, 1 if new_passed else 0, now, student_id),
                )
                if new_passed:
                    self._grant_coins_locked(student_id, "EXAM_BASE", now)
            else:
                # Challenge ONLY adds bonus score; NEVER touches base_score or base_passed!
                prev_ch = int(row["best_challenge_score"]) if (row and row["best_challenge_score"] is not None) else -1
                best_ch = max(score, prev_ch)
                self.conn.execute(
                    "UPDATE students SET best_challenge_score=?, updated_at=? WHERE student_id=?",
                    (best_ch, now, student_id),
                )
            for m in (grade_result.get("misconceptions") or []):
                self.conn.execute(
                    """INSERT INTO misconceptions(student_id, code, station, detail, created_at)
                       VALUES (?, ?, 'EXAM', ?, ?)""",
                    (student_id, str(m.get("id", "")), f"{m.get('qid','')}: {m.get('explain','')}", now),
                )
            self.conn.commit()
        return self.get_student_profile(student_id)

    def record_reward_finish(self, student_id: str, game_stars: int, tier: str) -> dict:
        now = _now_iso()
        with self.lock:
            self.conn.execute(
                """UPDATE students
                   SET reward_runs = reward_runs + 1,
                       reward_stars = MAX(reward_stars, ?),
                       updated_at=?
                   WHERE student_id=?""",
                (int(game_stars), now, student_id),
            )
            self._grant_coins_locked(student_id, "REWARD_WIN", now)
            self.conn.commit()
        return self.get_student_profile(student_id)

    def buy_shop_item(self, student_id: str, item_id: str) -> dict:
        item = SHOP_BY_ID.get(str(item_id or "").strip())
        if not item:
            return {"ok": False, "error": "item_not_found", "message": "未找到该装备或装扮商品。"}
        now = _now_iso()
        with self.lock:
            row = self.conn.execute(
                "SELECT coins, owned_items_json, equipped_json FROM students WHERE student_id=?",
                (student_id,),
            ).fetchone()
            if not row:
                return {"ok": False, "error": "student_not_found", "message": "请先选择班级与姓名登录。"}
            coins = int(row["coins"] or 0)
            try:
                owned = json.loads(row["owned_items_json"] or "[]")
            except json.JSONDecodeError:
                owned = []
            try:
                equipped = json.loads(row["equipped_json"] or "{}")
            except json.JSONDecodeError:
                equipped = {}
            if item["id"] in owned:
                # Already owned -> simply equip it without re-charging!
                equipped[item["slot"]] = item["id"]
                self.conn.execute(
                    "UPDATE students SET equipped_json=?, updated_at=? WHERE student_id=?",
                    (json.dumps(equipped, ensure_ascii=False), now, student_id),
                )
                self.conn.commit()
                return {
                    "ok": True,
                    "alreadyOwned": True,
                    "item": item,
                    "message": f"你已经拥有「{item['name']}」，已直接为你穿戴上身！",
                    "profile": self.get_student_profile(student_id),
                }
            price = int(item["price"])
            if coins < price:
                short = price - coins
                return {
                    "ok": False,
                    "error": "insufficient_coins",
                    "needMore": short,
                    "message": f"金币还差 {short} 枚！继续通关下一章或考核达标即可赚取更多金币。",
                    "profile": self.get_student_profile(student_id),
                }
            coins -= price
            owned.append(item["id"])
            equipped[item["slot"]] = item["id"]
            self.conn.execute(
                "UPDATE students SET coins=?, owned_items_json=?, equipped_json=?, updated_at=? WHERE student_id=?",
                (coins, json.dumps(owned, ensure_ascii=False), json.dumps(equipped, ensure_ascii=False), now, student_id),
            )
            self.conn.commit()
        return {
            "ok": True,
            "alreadyOwned": False,
            "item": item,
            "message": f"兑换成功！花费 {price} 🪙 获得「{item['name']}」，已自动为小南装备！",
            "profile": self.get_student_profile(student_id),
        }

    def equip_shop_item(self, student_id: str, slot: str, item_id: str) -> dict:
        slot = str(slot or "").strip()
        item_id = str(item_id or "").strip()
        if slot not in VALID_SHOP_SLOTS:
            return {"ok": False, "error": "invalid_slot", "message": "无效的装备槽位。"}
        now = _now_iso()
        with self.lock:
            row = self.conn.execute(
                "SELECT owned_items_json, equipped_json FROM students WHERE student_id=?",
                (student_id,),
            ).fetchone()
            if not row:
                return {"ok": False, "error": "student_not_found", "message": "未找到学生记录。"}
            try:
                owned = json.loads(row["owned_items_json"] or "[]")
            except json.JSONDecodeError:
                owned = []
            try:
                equipped = json.loads(row["equipped_json"] or "{}")
            except json.JSONDecodeError:
                equipped = {}
            if not item_id:
                equipped.pop(slot, None)
                msg = "已卸下该部位装扮，随时可重新穿戴。"
            else:
                item = SHOP_BY_ID.get(item_id)
                if not item or item["slot"] != slot or item_id not in owned:
                    return {"ok": False, "error": "not_owned", "message": "请先用通关金币兑换该装备后再穿戴！"}
                equipped[slot] = item_id
                msg = f"已穿戴「{item['name']}」！回到画面即可看到炫酷效果！"
            self.conn.execute(
                "UPDATE students SET equipped_json=?, updated_at=? WHERE student_id=?",
                (json.dumps(equipped, ensure_ascii=False), now, student_id),
            )
            self.conn.commit()
        return {"ok": True, "message": msg, "profile": self.get_student_profile(student_id)}

    def reset_teacher_test_account(self, student_id: str = TEACHER_TEST_ACCOUNT["id"]) -> dict:
        with self.lock:
            self.conn.execute("DELETE FROM evidence WHERE student_id=?", (student_id,))
            self.conn.execute("DELETE FROM station_awards WHERE student_id=?", (student_id,))
            self.conn.execute("DELETE FROM coin_awards WHERE student_id=?", (student_id,))
            self.conn.execute("DELETE FROM misconceptions WHERE student_id=?", (student_id,))
            self.conn.execute("DELETE FROM exam_attempts WHERE student_id=?", (student_id,))
            self.conn.execute("DELETE FROM students WHERE student_id=?", (student_id,))
            self.conn.commit()
        return self.ensure_student(student_id, is_test=True)

    def preset_teacher_test(self, student_id: str, preset: str) -> dict:
        self.ensure_student(student_id, is_test=True)
        if preset == "stations_all":
            for k in EVIDENCE_KEYS:
                self.record_evidence(student_id, k, True, detail="教师试教一键预置")
        elif preset == "base_pass":
            for k in EVIDENCE_KEYS:
                self.record_evidence(student_id, k, True, detail="教师试教一键预置")
            self.record_exam_attempt(
                student_id,
                {"tier": "base", "correct": 16, "total": 16, "score": 100, "passed": True, "byGoal": {"G1": {"ok": 10, "total": 10}, "G2": {"ok": 6, "total": 6}}, "misconceptions": []},
                {"_preset": "full_base"},
            )
        elif preset == "full_all":
            self.preset_teacher_test(student_id, "base_pass")
            self.record_exam_attempt(
                student_id,
                {"tier": "challenge", "correct": 4, "total": 4, "score": 100, "passed": True, "byGoal": {}, "misconceptions": []},
                {"_preset": "full_challenge"},
            )
        return self.get_student_profile(student_id)

    def get_student_profile(self, student_id: str) -> dict:
        with self.lock:
            row = self.conn.execute("SELECT * FROM students WHERE student_id=?", (student_id,)).fetchone()
            if not row:
                return {}
            ev_rows = self.conn.execute("SELECT * FROM evidence WHERE student_id=?", (student_id,)).fetchall()
            ev_bool = {k: False for k in EVIDENCE_KEYS}
            ev_meta = {}
            for er in ev_rows:
                ev_bool[er["ev_key"]] = bool(er["passed"])
                ev_meta[er["ev_key"]] = {
                    "passed": bool(er["passed"]),
                    "mode": er["mode"],
                    "attempts": int(er["attempts"]),
                    "hintUsedHere": bool(er["hint_used_here"]),
                    "firstDetail": er["first_detail"],
                    "lastDetail": er["last_detail"],
                }
            st_pass = {st_id: all(ev_bool.get(k, False) for k in reqs) for st_id, reqs in STATION_EVIDENCE.items()}
            quota = int(row["hint_quota"])
            used = int(row["hint_used"])
            try:
                owned_items = json.loads(row["owned_items_json"] or "[]")
            except (json.JSONDecodeError, KeyError):
                owned_items = []
            try:
                equipped = json.loads(row["equipped_json"] or "{}")
            except (json.JSONDecodeError, KeyError):
                equipped = {}
            award_rows = self.conn.execute(
                "SELECT milestone_id, coins FROM coin_awards WHERE student_id=? AND round_id=?",
                (student_id, self.round_id),
            ).fetchall()
            claimed_milestones = {r["milestone_id"]: int(r["coins"]) for r in award_rows}
            return {
                "studentId": row["student_id"],
                "classId": row["class_id"],
                "name": row["name"],
                "isTest": bool(row["is_test"]),
                "introSeen": bool(row["intro_seen"]),
                "hintQuota": quota,
                "hintUsed": used,
                "hintRemaining": max(0, quota - used),
                "points": int(row["points"]),
                "stars": int(row["stars"]),
                "coins": int(row["coins"] or 0),
                "ownedItems": owned_items,
                "equipped": equipped,
                "claimedCoins": claimed_milestones,
                "shopCatalog": SHOP_CATALOG,
                "coinMilestones": COIN_MILESTONES,
                "evidence": ev_bool,
                "evidenceMeta": ev_meta,
                "stationPass": st_pass,
                "examUnlocked": bool(row["exam_unlocked"]) or all(st_pass.values()),
                "examOpen": self.is_exam_open(),
                "firstBaseScore": row["first_base_score"],
                "bestBaseScore": row["best_base_score"],
                "lastBaseCorrect": row["last_base_correct"],
                "basePassed": bool(row["base_passed"]),
                "bestChallengeScore": row["best_challenge_score"],
                "rewardUnlocked": bool(row["reward_unlocked"]),
                "rewardStars": int(row["reward_stars"]),
                "rewardRuns": int(row["reward_runs"]),
                "updatedAt": row["updated_at"],
            }

    def teacher_snapshot(self, bank: QuestionBank) -> dict:
        """Aggregate teacher dashboard KPI, goal mastery, 4 inquiry bottlenecks, and student details.
        Strictly excludes isolated teacher test accounts (is_test=1) from class KPI!
        Never exposes '未完成必做站人数'.
        """
        with self.lock:
            stu_rows = self.conn.execute("SELECT * FROM students WHERE is_test=0").fetchall()
            ev_rows = self.conn.execute("SELECT * FROM evidence").fetchall()
            mis_rows = self.conn.execute("SELECT * FROM misconceptions ORDER BY id DESC").fetchall()
            att_rows = self.conn.execute("SELECT * FROM exam_attempts WHERE tier='base' ORDER BY id ASC").fetchall()

        ev_by_stu: dict[str, dict[str, dict]] = {}
        for er in ev_rows:
            ev_by_stu.setdefault(er["student_id"], {})[er["ev_key"]] = dict(er)

        mis_by_stu: dict[str, list[dict]] = {}
        for mr in mis_rows:
            mis_by_stu.setdefault(mr["student_id"], []).append(dict(mr))

        # Goal mastery from base exam latest attempts per non-test student
        latest_base_by_stu: dict[str, dict] = {}
        for ar in att_rows:
            latest_base_by_stu[ar["student_id"]] = dict(ar)

        entered = len(stu_rows)
        funnel = {"S1": 0, "S2": 0, "S3": 0}
        hint_total = 0
        exam_unlocked_cnt = 0
        exam_submitted_cnt = 0
        base_passed_cnt = 0
        ev_hits = 0
        ev_total_slots = 0

        goal_totals = {g: {"ok": 0, "total": 0} for g in ("G1", "G2", "K1", "D1")}
        provenance_counts = {"independent": 0, "revised": 0, "transfer_independent": 0}

        # 4 actionable inquiry bottlenecks for one-click classroom callout!
        bottlenecks = {
            "M1_edge": {
                "id": "M1_edge",
                "title": "边缘乱猜未取中点",
                "desc": "在储物墙或总库贴近端点乱猜，未优先切当前橙段正中间",
                "prompt": "追问：猜 15 只能排掉 15 格，如果先猜正中间 50，不管大了小了能排掉多少格？",
                "students": [],
            },
            "M_order": {
                "id": "M_order",
                "title": "忽视有序前提",
                "desc": "面对打乱编号仍以为能直接二分，或未识别“有序”条件",
                "prompt": "追问：把 1–100 柜号彻底打乱，猜 50 提示小了，怎么确定目标不在左边？",
                "students": [],
            },
            "M3_chip": {
                "id": "M3_chip",
                "title": "三步芯片方向接反 / 乱缩",
                "desc": "把“中点 > 目标”误接成查大半，导致探针撞进蓝色排除区",
                "prompt": "追问：中点 50 已经比目标大了，说明目标应该在比 50 小的那半，还是大的那半？",
                "students": [],
            },
            "M4_cut": {
                "id": "M4_cut",
                "title": "监控“还在/不在”剪错半段或顺滑",
                "desc": "14:00 货还在却剪掉后半段，或试图从 08:00 一格格拖进度条",
                "prompt": "追问：下午 2 点箱子还稳稳在柜里，那它被拿走是发生在 2 点之前，还是之后？",
                "students": [],
            },
        }
        seen_bn: dict[str, set[str]] = {k: set() for k in bottlenecks}

        students_out = []
        for s in stu_rows:
            sid = s["student_id"]
            evs = ev_by_stu.get(sid, {})
            ev_pass_cnt = sum(1 for k in EVIDENCE_KEYS if evs.get(k, {}).get("passed"))
            ev_hits += ev_pass_cnt
            ev_total_slots += len(EVIDENCE_KEYS)

            st_pass = {
                st_id: all(evs.get(k, {}).get("passed") for k in reqs)
                for st_id, reqs in STATION_EVIDENCE.items()
            }
            for st_id, ok in st_pass.items():
                if ok:
                    funnel[st_id] += 1

            hint_total += int(s["hint_used"])
            if s["exam_unlocked"] or all(st_pass.values()):
                exam_unlocked_cnt += 1
            if s["first_base_score"] is not None:
                exam_submitted_cnt += 1
            if s["base_passed"]:
                base_passed_cnt += 1

            stu_prov = {"independent": 0, "revised": 0, "transfer_independent": 0}
            ev_details = []
            for k in EVIDENCE_KEYS:
                row = evs.get(k)
                if row and row.get("passed"):
                    m = row.get("mode") or "independent"
                    if m in stu_prov:
                        stu_prov[m] += 1
                        provenance_counts[m] += 1
                ev_details.append({
                    "key": k,
                    "passed": bool(row and row.get("passed")),
                    "mode": (row.get("mode") if row else ""),
                    "attempts": int(row.get("attempts", 0)) if row else 0,
                    "hintUsed": bool(row and row.get("hint_used_here")),
                    "firstDetail": (row.get("first_detail") if row else ""),
                    "lastDetail": (row.get("last_detail") if row else ""),
                })

            stu_mis = mis_by_stu.get(sid, [])
            mis_labels = []
            for mr in stu_mis:
                c = mr["code"]
                bn_key = None
                if c == "M1":
                    bn_key = "M1_edge"
                elif c == "M_order":
                    bn_key = "M_order"
                elif c in ("M3", "M2") and mr["station"] in ("S2", "S1", "EXAM"):
                    bn_key = "M3_chip"
                elif c == "M4" or (c == "M3" and mr["station"] == "S3"):
                    bn_key = "M4_cut"
                if bn_key and sid not in seen_bn[bn_key]:
                    seen_bn[bn_key].add(sid)
                    bottlenecks[bn_key]["students"].append({
                        "studentId": sid,
                        "classId": s["class_id"],
                        "name": s["name"],
                        "station": mr["station"],
                        "detail": mr["detail"],
                        "resolved": bool(st_pass.get(mr["station"], False)) if mr["station"] in st_pass else bool(s["base_passed"]),
                    })
                label_map = {
                    "M1": "边缘乱猜未居中",
                    "M_order": "忽视有序前提",
                    "M2": "三要素/步骤错位",
                    "M3": "方向接反/非折半",
                    "M4": "监控剪反/从头顺滑",
                    "M5": "混淆条件判断重点",
                }
                lbl = label_map.get(c, c)
                if lbl not in mis_labels:
                    mis_labels.append(lbl)

            # Aggregate exam goal breakdown
            att = latest_base_by_stu.get(sid)
            stu_goals = {}
            if att:
                try:
                    bg = json.loads(att["by_goal_json"] or "{}")
                    for g, vals in bg.items():
                        if g in goal_totals:
                            goal_totals[g]["ok"] += int(vals.get("ok", 0))
                            goal_totals[g]["total"] += int(vals.get("total", 0))
                        stu_goals[g] = round(100 * int(vals.get("ok", 0)) / max(1, int(vals.get("total", 1))))
                except json.JSONDecodeError:
                    pass

            students_out.append({
                "studentId": sid,
                "classId": s["class_id"],
                "name": s["name"],
                "stations": st_pass,
                "stationCount": sum(1 for v in st_pass.values() if v),
                "evidenceCount": ev_pass_cnt,
                "evidenceTotal": len(EVIDENCE_KEYS),
                "evidenceDetails": ev_details,
                "provenance": stu_prov,
                "hintUsed": int(s["hint_used"]),
                "points": int(s["points"]),
                "stars": int(s["stars"]),
                "examUnlocked": bool(s["exam_unlocked"]) or all(st_pass.values()),
                "firstBaseScore": s["first_base_score"],
                "bestBaseScore": s["best_base_score"],
                "lastBaseCorrect": s["last_base_correct"],
                "basePassed": bool(s["base_passed"]),
                "bestChallengeScore": s["best_challenge_score"],
                "rewardStars": int(s["reward_stars"]),
                "rewardRuns": int(s["reward_runs"]),
                "goals": stu_goals,
                "misconceptions": mis_labels,
                "updatedAt": s["updated_at"],
            })

        goal_mastery = {}
        for g, vals in goal_totals.items():
            goal_mastery[g] = round(100 * vals["ok"] / vals["total"]) if vals["total"] > 0 else None

        evidence_pct = round(100 * ev_hits / ev_total_slots) if ev_total_slots > 0 else None
        return {
            "roundId": self.round_id,
            "isTestRoster": self.is_test_roster,
            "denominator": self.denominator,
            "entered": entered,
            "evidenceMasteryPct": evidence_pct,
            "goalMastery": goal_mastery,
            "hintTotal": hint_total,
            "examUnlockedCount": exam_unlocked_cnt,
            "examSubmittedCount": exam_submitted_cnt,
            "basePassedCount": base_passed_cnt,
            "passMin": bank.pass_min,
            "baseCount": bank.base_count,
            "examOpen": self.is_exam_open(),
            "funnel": [{"id": k, "count": funnel[k]} for k in ("S1", "S2", "S3")],
            "provenance": provenance_counts,
            "bottlenecks": list(bottlenecks.values()),
            "students": students_out,
            "serverTime": _now_iso(),
            "classroomReady": False,
        }
