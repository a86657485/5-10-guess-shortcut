"""五年级第10课《第10号智能驿站大追查》后端核心单元测试。"""
from __future__ import annotations

import json
import os
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from bank import FORBIDDEN_CLIENT_FIELDS, QuestionBank
from server import Application, _teacher_ip_allowed, make_server
from stations import (
    eval_s1_guess,
    eval_s2_guess,
    eval_s2_scale_answer,
    eval_s3_cut,
    eval_s3_inspect,
    eval_s3_triad,
    reward_new_game,
    reward_ping,
    s1_init_state,
    s2_init_state,
    s3_incident_for,
    s3_init_state,
    simulate_s2_chip,
)
from store import ClassroomStore


class TestQuestionBank(unittest.TestCase):
    def setUp(self):
        self.bank = QuestionBank()

    def test_public_paper_zero_leaks_and_deterministic_shuffle(self):
        p1 = self.bank.public_paper("501-01", "base")
        p2 = self.bank.public_paper("501-01", "base")
        p3 = self.bank.public_paper("502-02", "base")
        self.assertEqual(p1["count"], 16)
        self.assertEqual(p1["items"][0]["options"], p2["items"][0]["options"])
        # Different students should not have identical option ordering across all 16 questions
        diffs = sum(1 for a, b in zip(p1["items"], p3["items"]) if a.get("options") != b.get("options"))
        self.assertGreater(diffs, 5)
        for it in p1["items"]:
            self.assertEqual(set(it.keys()) & FORBIDDEN_CLIENT_FIELDS, set())

    def test_color_and_math_fixes(self):
        self.assertIn("橙段是当前范围，蓝段是已排除", self.bank.by_id["B06"]["prompt"])
        self.assertIn("当前橙段是26–50", self.bank.by_id["B16"]["prompt"])
        self.assertIn("90", self.bank.by_id["C04"]["answer"])

    def test_grade_base_and_order_sort(self):
        answers = {}
        for q in self.bank.base_questions:
            if q["type"] == "order_sort":
                answers[q["id"]] = ["s1", "s2", "s3"]
            else:
                answers[q["id"]] = q["answer"]
        res = self.bank.grade("base", answers)
        self.assertEqual(res["correct"], 16)
        self.assertTrue(res["passed"])
        self.assertTrue(res["rewardUnlocked"])
        # Failing attempt (<13/16) MUST NOT unlock reward
        bad = {q["id"]: "错误选项" for q in self.bank.base_questions}
        res_bad = self.bank.grade("base", bad)
        self.assertEqual(res_bad["correct"], 0)
        self.assertFalse(res_bad["passed"])
        self.assertFalse(res_bad["rewardUnlocked"])


class TestStationsSimulation(unittest.TestCase):
    def test_s1_requires_hit_and_edge_contrast(self):
        st = s1_init_state("501-01", 0)
        self.assertEqual(st["target"], 58)
        r_edge = eval_s1_guess(st, 5)
        self.assertTrue(r_edge["ok"])
        self.assertIsNotNone(r_edge["contrast"])
        self.assertEqual(r_edge["misconception"], "M1")
        # Now binary search to 58
        for g in (52, 76, 64, 58):
            res = eval_s1_guess(st, g)
        self.assertTrue(st["found"])
        self.assertTrue(res["guessEvidenceEarned"])

    def test_s2_chip_rejects_reversed_branch_and_accepts_valid(self):
        st = s2_init_state("501-01", 0)
        # Reversed branch: mid > target -> larger (WRONG!)
        bad = simulate_s2_chip(st, ["mid_cmp", "split_half", "repeat"], "larger", "smaller")
        self.assertFalse(bad["ok"])
        self.assertEqual(bad["faultType"], "branch")
        self.assertTrue(any(not c["passed"] for c in bad["cases"]))
        # Valid wiring passes all 3 boundary cases
        good = simulate_s2_chip(st, ["mid_cmp", "split_half", "repeat"], "smaller", "larger")
        self.assertTrue(good["ok"])
        self.assertTrue(all(c["passed"] for c in good["cases"]))

    def test_s3_dynamic_both_sides_and_wrong_cut_replay(self):
        # Verify pool produces moments on BOTH sides of 14:00 (840)
        mins = {s3_incident_for(f"501-{i:02d}", 0) for i in range(1, 25)}
        self.assertTrue(any(m < 840 for m in mins))
        self.assertTrue(any(m > 840 for m in mins))

        st = s3_init_state("501-01", 0)
        eval_s3_triad(st, {"object": "theft_moment", "range": "8_20", "condition": "box_state"})
        # Near-start scrub triggers M4 warning
        warn = eval_s3_inspect(st, 8 * 60 + 15)
        self.assertFalse(warn["ok"])
        self.assertEqual(warn["misconception"], "M4")

        # Inspect 14:00
        insp = eval_s3_inspect(st, 14 * 60)
        self.assertTrue(insp["ok"])
        wrong_side = "right" if insp["stillThere"] else "left"
        right_side = "left" if insp["stillThere"] else "right"

        # Wrong cut returns 3-frame evidence replay and does NOT shrink range
        bad_cut = eval_s3_cut(st, wrong_side)
        self.assertFalse(bad_cut["ok"])
        self.assertTrue(bad_cut["wrongCut"])
        self.assertEqual(len(bad_cut["replayFrames"]), 3)
        self.assertEqual((st["loMin"], st["hiMin"]), (480, 1200))

        # Right cut halves the timeline
        good_cut = eval_s3_cut(st, right_side)
        self.assertTrue(good_cut["ok"])
        self.assertEqual(st["hiMin"] - st["loMin"], 360)

    def test_reward_sonar_halving_bounds(self):
        g = reward_new_game("501-01", "tier1", 1)
        tr, tc = g["targetR"], g["targetC"]
        r = reward_ping(g, 4, 4)
        self.assertTrue(r["ok"])
        if not r["won"]:
            self.assertLess((g["rHi"] - g["rLo"] + 1) * (g["cHi"] - g["cLo"] + 1), 100)
        r_hit = reward_ping(g, tr, tc)
        self.assertTrue(r_hit["won"])
        self.assertGreaterEqual(r_hit["gameStars"], 1)


class TestStoreAndSecurity(unittest.TestCase):
    def test_monotonic_base_score_and_teacher_test_isolation(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = ClassroomStore(tmp, test_mode=True, formal=False)
            bank = QuestionBank()
            try:
                store.ensure_student("501-01", "501", "陈小南", is_test=False)
                # Base pass 15/16 -> 94%
                store.record_exam_attempt("501-01", {"tier": "base", "correct": 15, "total": 16, "score": 94, "passed": True, "byGoal": {}, "misconceptions": []}, {})
                # Challenge low score 1/4 -> 25% MUST NOT overwrite bestBaseScore=94% or basePassed!
                prof = store.record_exam_attempt("501-01", {"tier": "challenge", "correct": 1, "total": 4, "score": 25, "passed": False, "byGoal": {}, "misconceptions": []}, {})
                self.assertEqual(prof["bestBaseScore"], 94)
                self.assertTrue(prof["basePassed"])
                self.assertTrue(prof["rewardUnlocked"])
                self.assertEqual(prof["bestChallengeScore"], 25)

                # Teacher test account 501-99 must NEVER pollute formal teacher snapshot!
                store.preset_teacher_test("501-99", "full_all")
                snap = store.teacher_snapshot(bank)
                self.assertEqual(snap["entered"], 1)
                self.assertEqual([s["studentId"] for s in snap["students"]], ["501-01"])
                self.assertNotIn("未完成", json.dumps(snap, ensure_ascii=False))
            finally:
                store.close()

    def test_teacher_ip_isolation(self):
        self.assertTrue(_teacher_ip_allowed("127.0.0.1"))
        self.assertTrue(_teacher_ip_allowed("::1"))
        self.assertFalse(_teacher_ip_allowed("192.168.1.55"))
        self.assertFalse(_teacher_ip_allowed("10.0.0.88"))

    def test_chinese_mp4_http_206_range(self):
        os.environ["G5L10_QUIET"] = "1"
        with tempfile.TemporaryDirectory() as tmp:
            app = Application(data_dir=tmp, test_mode=True, formal=False)
            httpd = make_server(app, "127.0.0.1", 0)
            port = httpd.server_address[1]
            th = threading.Thread(target=httpd.serve_forever, daemon=True)
            th.start()
            try:
                url = f"http://127.0.0.1:{port}/intro/%E7%AC%AC10%E8%AF%BE%E5%AF%BC%E5%85%A5%E7%89%87_%E5%90%88%E6%88%90%E7%89%88_v1.mp4"
                req = urllib.request.Request(url, headers={"Range": "bytes=0-1023"})
                with urllib.request.urlopen(req, timeout=5) as resp:
                    self.assertEqual(resp.status, 206)
                    self.assertEqual(resp.headers.get("Content-Type"), "video/mp4")
                    self.assertTrue(resp.headers.get("Content-Range", "").startswith("bytes 0-1023/"))
                    self.assertEqual(len(resp.read()), 1024)

                # v1.41: out-of-roster manual login must be rejected with 403
                bad_login = urllib.request.Request(
                    f"http://127.0.0.1:{port}/api/login",
                    data=json.dumps({"classId": "501", "name": "名单外同学", "manual": True}).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                    method="POST",
                )
                with self.assertRaises(urllib.error.HTTPError) as ctx:
                    urllib.request.urlopen(bad_login, timeout=5)
                self.assertEqual(ctx.exception.code, 403)
            finally:
                httpd.shutdown()
                httpd.server_close()
                app.store.close()

    def test_coins_dedup_shop_buy_equip_and_score_isolation(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = ClassroomStore(data_dir=tmp, test_mode=True, formal=False)
            try:
                p0 = store.ensure_student("501-01", "501", "试教生甲")
                self.assertEqual(p0["coins"], 0)
                self.assertEqual(p0["ownedItems"], [])

                # Cannot buy without coins
                fail_buy = store.buy_shop_item("501-01", "visor_neon")
                self.assertFalse(fail_buy["ok"])
                self.assertEqual(fail_buy["error"], "insufficient_coins")

                # Pass S1 -> +60 coins (deduplicated on repeat evidence!)
                for k in ("guess100_half_ok", "order_prereq_ok", "triad_ok", "half_observe_ok", "half_rule_ok"):
                    store.record_evidence("501-01", k, True)
                p1 = store.get_student_profile("501-01")
                self.assertEqual(p1["coins"], 60)
                store.record_evidence("501-01", "triad_ok", True)
                self.assertEqual(store.get_student_profile("501-01")["coins"], 60)

                # Buy visor_neon (50 coins) -> 10 coins left, owned & auto-equipped
                ok_buy = store.buy_shop_item("501-01", "visor_neon")
                self.assertTrue(ok_buy["ok"])
                self.assertEqual(ok_buy["profile"]["coins"], 10)
                self.assertIn("visor_neon", ok_buy["profile"]["ownedItems"])
                self.assertEqual(ok_buy["profile"]["equipped"].get("head"), "visor_neon")

                # Re-buying owned item does not re-deduct coins
                rebuy = store.buy_shop_item("501-01", "visor_neon")
                self.assertTrue(rebuy["ok"])
                self.assertTrue(rebuy["alreadyOwned"])
                self.assertEqual(rebuy["profile"]["coins"], 10)

                # Unequip and reject equipping unowned item
                un_eq = store.equip_shop_item("501-01", "head", "")
                self.assertTrue(un_eq["ok"])
                self.assertNotIn("head", un_eq["profile"]["equipped"])
                bad_eq = store.equip_shop_item("501-01", "tool", "tool_golden")
                self.assertFalse(bad_eq["ok"])

                # Base exam pass (+100) + reward win (+60), spending coins never affects bestBaseScore
                store.record_exam_attempt("501-01", {"tier": "base", "correct": 15, "total": 16, "score": 94, "passed": True, "byGoal": {}, "misconceptions": []}, {})
                store.record_reward_finish("501-01", 3, "tier1")
                p2 = store.get_student_profile("501-01")
                self.assertEqual(p2["coins"], 170)
                buy_gold = store.buy_shop_item("501-01", "tool_golden")
                self.assertTrue(buy_gold["ok"])
                self.assertEqual(buy_gold["profile"]["coins"], 60)
                self.assertEqual(buy_gold["profile"]["bestBaseScore"], 94)
                self.assertTrue(buy_gold["profile"]["basePassed"])
            finally:
                store.close()


if __name__ == "__main__":
    unittest.main()
