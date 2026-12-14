"""五年级第10课《第10号智能驿站大追查》服务端规则仿真与判定核心。

覆盖：
- S1 智能储物墙（1–100）：真实脉冲折半、偏边乱猜差值对比、无序开关反例、带干扰项三要素与色带规律
- S2 云端物流总库（1–1000 → 1亿）：双屏竞速、规模暴走推杆、可通电运行三步芯片（兼容等价写法，接反返回真实故障轨迹）
- S3 夕阳监控剪辑室（08:00–20:00）：动态案发时刻、迁移三要素、先定格看图再亲手落剪、剪错返回证据打脸回放、禁从头顺滑
- 考后奖励（迷雾校园 10×10 / 16×16 声呐寻箱）：紧扣教材 p.62 拓展 2，含三阶加难与选项打乱结课小结
"""
from __future__ import annotations

import copy
import hashlib
import math
from typing import Any

from bank import deterministic_shuffle

EVIDENCE_KEYS = (
    "order_prereq_ok",
    "triad_ok",
    "guess100_half_ok",
    "half_observe_ok",
    "half_rule_ok",
    "scale_advantage_ok",
    "algo3_ok",
    "s3_triad_ok",
    "timeline_half_ok",
)

STATION_EVIDENCE = {
    "S1": ("guess100_half_ok", "order_prereq_ok", "triad_ok", "half_observe_ok", "half_rule_ok"),
    "S2": ("scale_advantage_ok", "algo3_ok"),
    "S3": ("s3_triad_ok", "timeline_half_ok"),
}

STATION_POINTS = {"S1": 30, "S2": 35, "S3": 35}

# Dynamic per-student incident moments (minutes from 00:00) covering BOTH sides of 14:00 (840)
# Never equals 14:00 exactly so 14:00 always yields a clear "still there" or "already gone" state!
S3_INCIDENT_POOL = (
    10 * 60 + 15,  # 10:15 (14:00 gone -> cut right)
    11 * 60 + 45,  # 11:45 (14:00 gone -> cut right)
    12 * 60 + 40,  # 12:40 (14:00 gone -> cut right)
    15 * 60 + 20,  # 15:20 (14:00 still there -> cut left)
    16 * 60 + 40,  # 16:40 (14:00 still there -> cut left)
    18 * 60 + 15,  # 18:15 (14:00 still there -> cut left)
)

S2_TARGET_POOL = (742, 618, 389, 824, 276, 691)


def _student_hash_int(student_id: str, salt: str) -> int:
    return int.from_bytes(hashlib.sha256(f"{student_id}|{salt}".encode("utf-8")).digest()[:4], "big")


def s1_target_for(student_id: str, retry_count: int = 0) -> int:
    # First run uses textbook example 58 (matches p.60 4-row diagram); retries vary cleanly.
    if retry_count <= 0:
        return 58
    pool = (37, 64, 73, 29, 84, 42)
    return pool[(_student_hash_int(student_id, f"s1|{retry_count}") % len(pool))]


def s2_target_for(student_id: str, retry_count: int = 0) -> int:
    return S2_TARGET_POOL[_student_hash_int(student_id, f"s2|{retry_count}") % len(S2_TARGET_POOL)]


def s3_incident_for(student_id: str, retry_count: int = 0) -> int:
    return S3_INCIDENT_POOL[_student_hash_int(student_id, f"s3|{retry_count}") % len(S3_INCIDENT_POOL)]


def min_to_hhmm(m: int) -> str:
    return f"{m // 60:02d}:{m % 60:02d}"


def halving_tolerance(lo: int, hi: int) -> int:
    """Generous midpoint tolerance for 5th-grade mouse dragging: max(1, round(span*0.08))."""
    span = max(0, hi - lo)
    return max(1, int(round(span * 0.08)))


def s1_init_state(student_id: str, retry_count: int = 0) -> dict:
    start_cursor = 18 if (_student_hash_int(student_id, "s1cur") % 2 == 0) else 83
    return {
        "lo": 1,
        "hi": 100,
        "target": s1_target_for(student_id, retry_count),
        "retryCount": retry_count,
        "cursorInit": start_cursor,
        "steps": [],
        "legalHalves": 0,
        "edgeGuesses": 0,
        "found": False,
        "unsortedTested": False,
        "unsortedAnswered": False,
        "triadDone": False,
        "observeDone": False,
        "ruleDone": False,
        "misses": {},
    }


def s1_public_prompts(student_id: str) -> dict:
    """Student-shuffled choices with real distractors (ZERO pre-highlighted answers)."""
    triad_slots = [
        {
            "key": "object",
            "label": "查找对象",
            "options": deterministic_shuffle([
                {"id": "box_id", "text": "锁着回执单的快递柜号"},
                {"id": "guess_cnt", "text": "一共猜了几次的数字"},
                {"id": "room_size", "text": "驿站房间有多大"},
            ], f"{student_id}|s1_obj"),
        },
        {
            "key": "range",
            "label": "有序范围",
            "options": deterministic_shuffle([
                {"id": "1_100", "text": "按顺序排好的 1 ～ 100 号柜"},
                {"id": "shuffled", "text": "随便打乱顺序的柜门"},
                {"id": "only_mid", "text": "只看 50 号这一个柜子"},
            ], f"{student_id}|s1_rng"),
        },
        {
            "key": "condition",
            "label": "判断条件",
            "options": deterministic_shuffle([
                {"id": "hlc", "text": "猜的柜号比目标大了、小了还是对了"},
                {"id": "color", "text": "柜门油漆是蓝色还是橙色"},
                {"id": "speed", "text": "谁点鼠标的速度更快"},
            ], f"{student_id}|s1_cond"),
        },
    ]

    unsorted_q = {
        "prompt": "刚把 1–100 柜号打乱后，猜 50 提示“小了”，为什么没法直接灭掉左半排？",
        "options": deterministic_shuffle([
            {"id": "need_order", "text": "因为编号无序，比 50 大的号也可能藏在左边"},
            {"id": "no_power", "text": "因为储物墙突然停电了"},
            {"id": "too_few", "text": "因为 100 个柜子太少了"},
        ], f"{student_id}|s1_unsorted"),
    }

    observe_qs = [
        {
            "key": "blue",
            "prompt": "教材线段图和储物墙里，变成蓝色的那一段表示什么？",
            "options": deterministic_shuffle([
                {"id": "excluded", "text": "已经排除、不可能藏目标的范围"},
                {"id": "active", "text": "接下来还要继续猜的范围"},
                {"id": "winner", "text": "已经打开找到盲盒的柜子"},
            ], f"{student_id}|s1_obs_b"),
        },
        {
            "key": "orange",
            "prompt": "亮着橙色的那一段又表示什么？",
            "options": deterministic_shuffle([
                {"id": "active", "text": "剩下还可能藏着目标的待查范围"},
                {"id": "excluded", "text": "已经排除掉的废区"},
                {"id": "random", "text": "机器随便涂的颜色"},
            ], f"{student_id}|s1_obs_o"),
        },
        {
            "key": "rule",
            "prompt": "每次选正中间探测后，待查范围怎么变化？",
            "options": deterministic_shuffle([
                {"id": "halve", "text": "每次大约缩小到原来的一半，范围越小越容易猜中"},
                {"id": "minus1", "text": "每次只会减少 1 个数字"},
                {"id": "unchanged", "text": "范围完全不会变化"},
            ], f"{student_id}|s1_obs_r"),
        },
    ]
    return {"triad": triad_slots, "unsorted": unsorted_q, "observe": observe_qs}


def eval_s1_guess(state: dict, guess: int) -> dict:
    """Evaluate a pulse guess on 1-100 locker wall (NO auto-snap, genuine feedback & contrast)."""
    lo = int(state["lo"])
    hi = int(state["hi"])
    target = int(state["target"])
    guess = max(1, min(100, int(guess)))

    if state.get("found"):
        return {"ok": True, "alreadyFound": True, "result": "hit", "message": f"已经打开 {target} 号柜取到单号啦！"}

    if guess < lo or guess > hi:
        return {
            "ok": False,
            "outOfRange": True,
            "message": f"{guess} 号已经在蓝色排除区里了！请把游标拖回亮橙色的 {lo}～{hi} 范围。",
            "misconception": "M3",
        }

    mid = (lo + hi) // 2
    tol = halving_tolerance(lo, hi)
    is_legal_half = abs(guess - mid) <= tol
    span_before = hi - lo + 1

    if guess == target:
        eliminated = span_before - 1
        state["found"] = True
        if is_legal_half or span_before <= 3:
            state["legalHalves"] = int(state.get("legalHalves", 0)) + 1
        step = {
            "n": len(state["steps"]) + 1,
            "guess": guess,
            "loBefore": lo,
            "hiBefore": hi,
            "midIdeal": mid,
            "result": "hit",
            "eliminated": eliminated,
            "idealElim": span_before // 2,
            "isHalf": is_legal_half or span_before <= 3,
            "loAfter": target,
            "hiAfter": target,
        }
        state["steps"].append(step)
        state["lo"] = target
        state["hi"] = target
        enough_halves = state["legalHalves"] >= 2
        return {
            "ok": True,
            "result": "hit",
            "isLegalHalf": step["isHalf"],
            "step": step,
            "enoughHalves": enough_halves,
            "guessEvidenceEarned": enough_halves,
            "message": (
                f"命中 {target} 号柜！共 {len(state['steps'])} 步打开拿到云端单号卡！"
                if enough_halves
                else f"运气不错猜中了 {target} 号！但只用了 {state['legalHalves']} 次折半，点「再练一轮」试试连续切中点吧！"
            ),
        }

    if guess < target:
        new_lo, new_hi = guess + 1, hi
        direction = "small"
        eliminated = guess - lo + 1
    else:
        new_lo, new_hi = lo, guess - 1
        direction = "big"
        eliminated = hi - guess + 1

    ideal_elim = span_before // 2
    remain = new_hi - new_lo + 1
    if is_legal_half:
        state["legalHalves"] = int(state.get("legalHalves", 0)) + 1
    else:
        state["edgeGuesses"] = int(state.get("edgeGuesses", 0)) + 1

    step = {
        "n": len(state["steps"]) + 1,
        "guess": guess,
        "loBefore": lo,
        "hiBefore": hi,
        "midIdeal": mid,
        "result": direction,
        "eliminated": eliminated,
        "idealElim": ideal_elim,
        "remainAfter": remain,
        "isHalf": is_legal_half,
        "loAfter": new_lo,
        "hiAfter": new_hi,
    }
    state["steps"].append(step)
    state["lo"] = new_lo
    state["hi"] = new_hi

    dir_cn = "小了（目标在右边）" if direction == "small" else "大了（目标在左边）"
    contrast = None
    misconception = None
    if not is_legal_half and eliminated < int(ideal_elim * 0.7):
        misconception = "M1"
        contrast = {
            "yourEliminated": eliminated,
            "idealEliminated": ideal_elim,
            "remain": remain,
            "tip": f"这一刀猜了 {guess}，只排掉 {eliminated} 格、还剩 {remain} 格；若切正中间，一口气能稳定排掉约 {ideal_elim} 格！",
        }
    return {
        "ok": True,
        "result": direction,
        "isLegalHalf": is_legal_half,
        "step": step,
        "contrast": contrast,
        "misconception": misconception,
        "probPct": round(100.0 / max(1, remain), 1),
        "message": f"猜 {guess} → {dir_cn}，排掉 {eliminated} 格，剩余 {new_lo}～{new_hi}（{remain} 格）。",
    }


def eval_s1_unsorted(state: dict, choice_id: str) -> dict:
    if not state.get("unsortedTested"):
        return {"ok": False, "message": "先点一下「打乱柜号」试切一刀，看看脉冲发生了什么！"}
    ok = choice_id == "need_order"
    if ok:
        state["unsortedAnswered"] = True
        return {"ok": True, "message": "答对了！二分法的前提是数据必须按顺序排列。"}
    return {
        "ok": False,
        "misconception": "M_order",
        "message": "再看看乱序墙：编号打乱后，比 50 大的号可能藏在左边也可能在右边，所以没法丢掉一整半。",
    }


def eval_s1_triad(state: dict, answers: dict) -> dict:
    expected = {"object": "box_id", "range": "1_100", "condition": "hlc"}
    wrong = [k for k, v in expected.items() if answers.get(k) != v]
    if not wrong:
        state["triadDone"] = True
        return {"ok": True, "message": "三要素全部锁定！你已经摸清了二分查找的起点。"}
    names = {"object": "查找对象", "range": "有序范围", "condition": "判断条件"}
    wrong_cn = "、".join(names[k] for k in wrong)
    return {
        "ok": False,
        "wrongKeys": wrong,
        "misconception": "M2",
        "message": f"「{wrong_cn}」还不太对哦，回到柜墙想想：我们要找谁、在哪段有序编号里、凭什么缩小范围？",
    }


def eval_s1_observe(state: dict, answers: dict) -> dict:
    expected = {"blue": "excluded", "orange": "active", "rule": "halve"}
    wrong = [k for k, v in expected.items() if answers.get(k) != v]
    if not wrong:
        state["observeDone"] = True
        state["ruleDone"] = True
        return {"ok": True, "message": "完全正确！橙色是待查范围、蓝色是已排除，每次切中点都把范围缩小约一半！"}
    return {
        "ok": False,
        "wrongKeys": wrong,
        "misconception": "M3",
        "message": "对照上面的蓝橙储物墙再看一眼：熄灯变蓝的是不是排掉的？橙色每次变短了多少？",
    }


# ==================== S2: 云端总库飙车 ＋ 可运行三步芯片 ====================

def s2_init_state(student_id: str, retry_count: int = 0) -> dict:
    return {
        "lo": 1,
        "hi": 1000,
        "target": s2_target_for(student_id, retry_count),
        "retryCount": retry_count,
        "steps": [],
        "legalHalves": 0,
        "found": False,
        "slowPos": 0,
        "scalesVisited": [1000],
        "scaleAnswerDone": False,
        "chipDone": False,
        "lastChipRun": None,
        "misses": {},
    }


def s2_public_prompts(student_id: str) -> dict:
    scale_q = {
        "prompt": "把数据规模从 1 千拉到 1 亿，顺序查找最多要 3 年，二分法却不到 27 秒。这说明什么？",
        "options": deterministic_shuffle([
            {"id": "algo_power", "text": "数据规模越大，选对高效算法（每次折半）节省的时间越惊人"},
            {"id": "always_1", "text": "二分法无论多大数据，第 1 次就一定能猜中"},
            {"id": "same_speed", "text": "只要计算机够快，顺序找和二分法次数差不多"},
        ], f"{student_id}|s2_scale"),
    }
    chip_blocks = deterministic_shuffle([
        {"id": "mid_cmp", "title": "取中间位置的数与目标比较", "sub": "如果相等 → 查找成功，立刻停止"},
        {"id": "split_half", "title": "不相等就以中点分两半", "sub": "需要你设定：中点 > 目标时查哪一半？"},
        {"id": "repeat", "title": "重复以上两步", "sub": "直到找到满足条件的数"},
    ], f"{student_id}|s2_blocks")
    return {"scaleQuestion": scale_q, "chipBlocks": chip_blocks}


def eval_s2_guess(state: dict, guess: int) -> dict:
    lo = int(state["lo"])
    hi = int(state["hi"])
    target = int(state["target"])
    guess = max(1, min(1000, int(guess)))

    if state.get("found"):
        return {"ok": True, "alreadyFound": True, "result": "hit", "message": f"已经飙赢小慢找到单号 {target}！"}

    if guess < lo or guess > hi:
        return {
            "ok": False,
            "outOfRange": True,
            "misconception": "M3",
            "message": f"{guess} 不在当前亮橙区间 {lo}～{hi} 内，请拖动到剩余区间中点附近！",
        }

    mid = (lo + hi) // 2
    tol = max(3, int(round((hi - lo) * 0.08)))
    is_legal = abs(guess - mid) <= tol
    span = hi - lo + 1
    # Sequential bot "小慢" crawls forward by 1 item per step (1 sec = 1 item)
    state["slowPos"] = int(state.get("slowPos", 0)) + 1

    if guess == target:
        state["found"] = True
        if is_legal or span <= 5:
            state["legalHalves"] = int(state.get("legalHalves", 0)) + 1
        step = {
            "n": len(state["steps"]) + 1,
            "guess": guess,
            "result": "hit",
            "eliminated": span - 1,
            "loAfter": target,
            "hiAfter": target,
            "isHalf": True,
            "slowPos": state["slowPos"],
        }
        state["steps"].append(step)
        state["lo"] = target
        state["hi"] = target
        return {
            "ok": True,
            "result": "hit",
            "step": step,
            "slowPos": state["slowPos"],
            "savedSteps": max(0, target - len(state["steps"])),
            "message": f"冲线！你仅用 {len(state['steps'])} 步锁定单号 {target}，而小慢才刚翻到第 {state['slowPos']} 条！",
        }

    if guess < target:
        new_lo, new_hi = guess + 1, hi
        direction = "small"
        eliminated = guess - lo + 1
    else:
        new_lo, new_hi = lo, guess - 1
        direction = "big"
        eliminated = hi - guess + 1

    if is_legal:
        state["legalHalves"] = int(state.get("legalHalves", 0)) + 1

    step = {
        "n": len(state["steps"]) + 1,
        "guess": guess,
        "result": direction,
        "eliminated": eliminated,
        "remainAfter": new_hi - new_lo + 1,
        "loAfter": new_lo,
        "hiAfter": new_hi,
        "isHalf": is_legal,
        "slowPos": state["slowPos"],
    }
    state["steps"].append(step)
    state["lo"] = new_lo
    state["hi"] = new_hi
    combo_msg = f"÷2 腰斩！一刀省下 {eliminated} 步！" if is_legal else f"这一刀偏离中点，仅排掉 {eliminated} 格（还剩 {new_hi - new_lo + 1} 格）"
    return {
        "ok": True,
        "result": direction,
        "isLegalHalf": is_legal,
        "step": step,
        "slowPos": state["slowPos"],
        "misconception": None if is_legal else "M1",
        "message": f"猜 {guess} → {'小了' if direction == 'small' else '大了'} · {combo_msg}",
    }


def eval_s2_scale_answer(state: dict, choice_id: str, visited_scales: list[int]) -> dict:
    for s in visited_scales or []:
        if int(s) not in state["scalesVisited"]:
            state["scalesVisited"].append(int(s))
    if not state.get("found"):
        return {"ok": False, "message": "先在 1–1000 双屏赛道上冲线找到单号，再拉规模推杆总结哦！"}
    if 100000000 not in state["scalesVisited"] and len(state["scalesVisited"]) < 3:
        return {"ok": False, "message": "先亲手把「规模暴走推杆」一路推到 1 亿，看看小慢冒烟的对比吧！"}
    if choice_id == "algo_power":
        state["scaleAnswerDone"] = True
        return {"ok": True, "message": "太棒了！数据规模越大，二分法的效率优势就越震撼！"}
    return {
        "ok": False,
        "misconception": "M3",
        "message": "再看看推杆对比：1 亿条数据顺序找要 3 年，二分法不到 27 秒，不是“一次必中”也不是“差不多”哦。",
    }


def simulate_s2_chip(state: dict, order: list[str], gt_branch: str, lt_branch: str) -> dict:
    """Actually execute the student's 3-step binary search chip on 3 boundary test cases!
    Accepts equivalent rules: gt_branch=='smaller' and lt_branch=='larger' (or vice versa).
    When wired wrongly, returns exact step-by-step crash trace into the blue excluded zone.
    """
    expected_order = ["mid_cmp", "split_half", "repeat"]
    if order != expected_order:
        if not order or order[0] != "mid_cmp":
            reason = "芯片一通电就卡死：还没取中点与目标比较，机器人根本不知道目标是大是小！"
            fault_slot = 0
        elif len(order) < 2 or order[1] != "split_half":
            reason = "芯片陷入死循环：刚比完还没砍掉一半，就在原地重复猜同一个数！"
            fault_slot = 1
        else:
            reason = "芯片少走了一步：切完一刀没有“重复以上两步”，切到 50 格就停机了！"
            fault_slot = 2
        res = {
            "ok": False,
            "faultType": "order",
            "faultSlot": fault_slot,
            "misconception": "M2",
            "message": reason,
            "cases": [],
        }
        state["lastChipRun"] = copy.deepcopy(res)
        return res

    # Execute actual simulation on 3 boundary targets in [1..100]: small (23), exact mid (50), large (82)
    test_cases = [
        {"name": "目标偏小 (23)", "target": 23},
        {"name": "刚好正中 (50)", "target": 50},
        {"name": "目标偏大 (82)", "target": 82},
    ]
    case_results = []
    all_passed = True
    first_fail_msg = ""

    for tc in test_cases:
        lo, hi = 1, 100
        target = tc["target"]
        trace = []
        hit = False
        crashed = False
        crash_reason = ""
        for step_no in range(1, 9):
            if lo > hi:
                crashed = True
                crash_reason = f"范围缩空了，目标 {target} 被彻底排除在蓝色死区外！"
                break
            mid = (lo + hi) // 2
            if mid == target:
                trace.append({"step": step_no, "lo": lo, "hi": hi, "mid": mid, "action": "命中目标！"})
                hit = True
                break
            if mid > target:
                # Student's choice for (mid > target)
                go = gt_branch  # "smaller" is right, "larger" is wrong
                if go == "smaller":
                    trace.append({"step": step_no, "lo": lo, "hi": hi, "mid": mid, "action": f"{mid}>{target} → 查小半 {lo}–{mid-1}"})
                    hi = mid - 1
                else:
                    trace.append({"step": step_no, "lo": lo, "hi": hi, "mid": mid, "action": f"{mid}>{target} → 误查大半 {mid+1}–{hi}（撞进蓝区！）", "fault": True})
                    lo = mid + 1
                    crashed = True
                    crash_reason = f"中点 {mid} 已经比目标 {target} 大，芯片却往更大的一半 {lo}–{hi} 找，直接撞进死区！"
                    break
            else:
                # mid < target -> student's choice for else/smaller
                go = lt_branch  # "larger" is right, "smaller" is wrong
                if go == "larger":
                    trace.append({"step": step_no, "lo": lo, "hi": hi, "mid": mid, "action": f"{mid}<{target} → 查大半 {mid+1}–{hi}"})
                    lo = mid + 1
                else:
                    trace.append({"step": step_no, "lo": lo, "hi": hi, "mid": mid, "action": f"{mid}<{target} → 误查小半 {lo}–{mid-1}（撞进蓝区！）", "fault": True})
                    hi = mid - 1
                    crashed = True
                    crash_reason = f"中点 {mid} 比目标 {target} 小，芯片却往更小的一半 {lo}–{hi} 找，直接错过目标！"
                    break
        if not hit:
            all_passed = False
            if not first_fail_msg:
                first_fail_msg = crash_reason or f"8 步内未能找到目标 {target}。"
        case_results.append({
            "name": tc["name"],
            "target": target,
            "passed": hit and not crashed,
            "trace": trace,
            "crashReason": crash_reason,
        })

    if all_passed:
        state["chipDone"] = True
        res = {
            "ok": True,
            "cases": case_results,
            "message": "三组边界全通过！小折成功学会二分三步算法，云端吐出线索：异常取件发生在 08:00–20:00！",
        }
    else:
        res = {
            "ok": False,
            "faultType": "branch",
            "misconception": "M3",
            "cases": case_results,
            "message": first_fail_msg,
        }
    state["lastChipRun"] = copy.deepcopy(res)
    return res


# ==================== S3: 夕阳监控剪辑室（8:00–20:00） ====================

def s3_init_state(student_id: str, retry_count: int = 0) -> dict:
    return {
        "loMin": 8 * 60,
        "hiMin": 20 * 60,
        "incidentMin": s3_incident_for(student_id, retry_count),
        "retryCount": retry_count,
        "battery": 6,
        "maxBattery": 6,
        "triadDone": False,
        "pendingInspectMin": None,
        "pendingStillThere": None,
        "cuts": [],
        "legalCuts": 0,
        "wrongCuts": 0,
        "scrubWarnings": 0,
        "found": False,
        "explainDone": False,
        "misses": {},
    }


def s3_public_prompts(student_id: str) -> dict:
    triad_slots = [
        {
            "key": "object",
            "label": "查找对象",
            "options": deterministic_shuffle([
                {"id": "theft_moment", "text": "盲盒被错拿的时刻与拿错的人"},
                {"id": "camera_brand", "text": "监控摄像头的型号"},
                {"id": "locker_num", "text": "1–100 猜数里的神秘数字"},
            ], f"{student_id}|s3_obj"),
        },
        {
            "key": "range",
            "label": "有序范围",
            "options": deterministic_shuffle([
                {"id": "8_20", "text": "早上 08:00 ～ 晚上 20:00 的监控时间轴"},
                {"id": "whole_city", "text": "整个小区的所有街道"},
                {"id": "1_1000", "text": "1 ～ 1000 的快递单号"},
            ], f"{student_id}|s3_rng"),
        },
        {
            "key": "condition",
            "label": "判断条件",
            "options": deterministic_shuffle([
                {"id": "box_state", "text": "定格画面里，货架上的盲盒“还在”还是“已不在”"},
                {"id": "num_hl", "text": "数字比目标“大了”还是“小了”"},
                {"id": "weather", "text": "窗外太阳亮不亮"},
            ], f"{student_id}|s3_cond"),
        },
    ]
    wrap_q = {
        "prompt": "为什么查 12 小时监控先定格 14:00，比从 08:00 一格格快进快得多？",
        "options": deterministic_shuffle([
            {"id": "cut_half", "text": "看正中间一眼就能确定箱子在之前还是之后丢，直接剪掉一半时间"},
            {"id": "lucky_14", "text": "因为所有拿错快递的事情都一定发生在下午 2 点"},
            {"id": "faster_play", "text": "因为从中间开始播放视频画质更清楚"},
        ], f"{student_id}|s3_wrap"),
    }
    return {"triad": triad_slots, "wrapQuestion": wrap_q}


def eval_s3_triad(state: dict, answers: dict) -> dict:
    expected = {"object": "theft_moment", "range": "8_20", "condition": "box_state"}
    wrong = [k for k, v in expected.items() if answers.get(k) != v]
    if not wrong:
        state["triadDone"] = True
        return {"ok": True, "message": "迁移成功！现在把播放头拨到当前橙色胶片正中间，定格看画面吧！"}
    return {
        "ok": False,
        "wrongKeys": wrong,
        "misconception": "M2",
        "message": "别把刚才猜数的“大了/小了”硬套到监控里哦！想想：监控里我们在什么时间段里看什么状态？",
    }


def eval_s3_inspect(state: dict, minute: int) -> dict:
    """Step A of S3: Student scrubs to a moment and clicks '定格查看'.
    NEVER auto-shrinks the interval! Student MUST decide which half to cut in Step B.
    """
    if not state.get("triadDone"):
        return {"ok": False, "message": "先锁定监控查找的三要素，再开剪辑台哦！"}
    if state.get("found"):
        return {"ok": True, "alreadyFound": True, "message": "已经抓拍到真相啦！"}

    lo = int(state["loMin"])
    hi = int(state["hiMin"])
    minute = max(lo, min(hi, int(minute)))
    # Snap to nearest 15-min mark for clean clock display
    minute = int(round(minute / 15.0) * 15)
    minute = max(lo, min(hi, minute))

    mid = (lo + hi) // 2
    span = hi - lo
    # Generous tolerance: ±12% of current span (at least ±15 min)
    tol = max(15, int(round(span * 0.12)))

    if abs(minute - mid) > tol:
        state["scrubWarnings"] = int(state.get("scrubWarnings", 0)) + 1
        near_start = (minute - lo) <= max(60, span * 0.2)
        return {
            "ok": False,
            "notMidpoint": True,
            "misconception": "M4" if near_start else "M1",
            "minute": minute,
            "timeStr": min_to_hhmm(minute),
            "message": (
                f"你拨到了 {min_to_hhmm(minute)}，太靠开头啦！一格格从头翻要 24 次，电池只够剪 6 刀，先拨到亮橙段正中间试试！"
                if near_start
                else f"{min_to_hhmm(minute)} 离亮橙段（{min_to_hhmm(lo)}–{min_to_hhmm(hi)}）正中间还有点远，往中间移一移再定格！"
            ),
        }

    incident = int(state["incidentMin"])
    still_there = minute < incident
    state["pendingInspectMin"] = minute
    state["pendingStillThere"] = still_there
    return {
        "ok": True,
        "minute": minute,
        "timeStr": min_to_hhmm(minute),
        "stillThere": still_there,
        "frameImage": "/static/assets/cam_yes.jpg" if still_there else "/static/assets/cam_no.jpg",
        "frameCaption": (
            f"{min_to_hhmm(minute)} 监控画面：盲盒箱还稳稳躺在 10 号柜里！"
            if still_there
            else f"{min_to_hhmm(minute)} 监控画面：10 号柜已经空空如也了！"
        ),
        "leftRange": f"{min_to_hhmm(lo)}–{min_to_hhmm(minute)}",
        "rightRange": f"{min_to_hhmm(minute)}–{min_to_hhmm(hi)}",
        "message": "看清监视器里的货架状态后，亲手点下方剪刀，剪掉不可能发生错拿的那一半胶片！",
    }


def eval_s3_cut(state: dict, cut_side: str) -> dict:
    """Step B of S3: Student chooses 'left' (cut lo..mid) or 'right' (cut mid..hi)."""
    if state.get("pendingInspectMin") is None:
        return {"ok": False, "message": "先拖播放头到中点按「定格查看」，看清箱子在不在再落剪哦！"}
    lo = int(state["loMin"])
    hi = int(state["hiMin"])
    mid = int(state["pendingInspectMin"])
    still_there = bool(state["pendingStillThere"])

    # If still_there at mid -> theft happened AFTER mid -> MUST cut LEFT (lo..mid), keep mid..hi
    # If NOT still_there at mid -> theft happened BEFORE mid -> MUST cut RIGHT (mid..hi), keep lo..mid
    correct_side = "left" if still_there else "right"

    if cut_side != correct_side:
        state["wrongCuts"] = int(state.get("wrongCuts", 0)) + 1
        if still_there:
            t_mid_left = min_to_hhmm((lo + mid) // 2)
            replay = [
                {"time": min_to_hhmm(lo), "state": "箱子还在"},
                {"time": t_mid_left, "state": "箱子还在"},
                {"time": min_to_hhmm(mid), "state": "箱子还在"},
            ]
            msg = f"等等！回放你留下的 {min_to_hhmm(lo)}–{min_to_hhmm(mid)}：箱子一路都稳稳躺在柜里，根本还没丢！错拿一定发生在 {min_to_hhmm(mid)} 之后，应剪掉前半段！"
        else:
            t_mid_right = min_to_hhmm((mid + hi) // 2)
            replay = [
                {"time": min_to_hhmm(mid), "state": "柜子已空"},
                {"time": t_mid_right, "state": "柜子已空"},
                {"time": min_to_hhmm(hi), "state": "柜子已空"},
            ]
            msg = f"等等！回放你留下的 {min_to_hhmm(mid)}–{min_to_hhmm(hi)}：柜子一直都是空的，说明早在 {min_to_hhmm(mid)} 之前就被拿走了！应剪掉后半段！"
        return {
            "ok": False,
            "wrongCut": True,
            "misconception": "M4",
            "replayFrames": replay,
            "message": msg,
        }

    # Correct cut!
    if cut_side == "left":
        new_lo, new_hi = mid, hi
        cut_label = f"剪掉前半段 {min_to_hhmm(lo)}–{min_to_hhmm(mid)}"
    else:
        new_lo, new_hi = lo, mid
        cut_label = f"剪掉后半段 {min_to_hhmm(mid)}–{min_to_hhmm(hi)}"

    state["loMin"] = new_lo
    state["hiMin"] = new_hi
    state["legalCuts"] = int(state.get("legalCuts", 0)) + 1
    state["battery"] = max(0, int(state.get("battery", 6)) - 1)
    state["pendingInspectMin"] = None
    state["pendingStillThere"] = None
    cut_rec = {
        "n": state["legalCuts"],
        "inspectMin": mid,
        "inspectStr": min_to_hhmm(mid),
        "stillThere": still_there,
        "cutSide": cut_side,
        "cutLabel": cut_label,
        "remainStr": f"{min_to_hhmm(new_lo)}–{min_to_hhmm(new_hi)}",
        "remainMinutes": new_hi - new_lo,
    }
    state["cuts"].append(cut_rec)

    # Found when narrowed to <= 45 minutes AND at least 3 legal halving cuts!
    if (new_hi - new_lo) <= 45 and state["legalCuts"] >= 3:
        state["found"] = True
        incident_str = min_to_hhmm(int(state["incidentMin"]))
        return {
            "ok": True,
            "found": True,
            "cut": cut_rec,
            "incidentStr": incident_str,
            "caughtImage": "/static/assets/cam_caught.jpg",
            "message": f"咔嚓定格 {incident_str}！破案啦——原来是迷糊老机器“小慢”错抱了 10 号盲盒！只用了 {state['legalCuts']} 刀就查完 12 小时录像！",
        }

    return {
        "ok": True,
        "found": False,
        "cut": cut_rec,
        "loMin": new_lo,
        "hiMin": new_hi,
        "remainStr": f"{min_to_hhmm(new_lo)}–{min_to_hhmm(new_hi)}",
        "message": f"漂亮！{cut_label}，剩下 {min_to_hhmm(new_lo)}–{min_to_hhmm(new_hi)}（缩小了一半！），继续拨中点！",
    }


def eval_s3_wrap(state: dict, choice_id: str) -> dict:
    if not state.get("found"):
        return {"ok": False, "message": "先剪完监控锁定错拿瞬间，再完成案情小结哦！"}
    if choice_id == "cut_half":
        state["explainDone"] = True
        return {"ok": True, "message": "结案盖章！你已彻底掌握如何用二分法解决生活中的查找难题！"}
    return {
        "ok": False,
        "misconception": "M4",
        "message": "再想想：看 14:00 并不是因为东西总在 2 点丢，而是因为它正好在正中间，能一次排除一半时间！",
    }


# ==================== Reward: 10×10 / 16×16 迷雾校园声呐寻箱 ====================

REWARD_TIERS = {
    "tier1": {"size": 10, "maxPings": 99, "label": "暖身 · 10×10 不限步"},
    "tier2": {"size": 10, "maxPings": 5, "label": "精准 · 10×10 限 5 步"},
    "tier3": {"size": 16, "maxPings": 6, "label": "极速 · 16×16 限 6 步"},
}


def reward_new_game(student_id: str, tier: str = "tier1", round_no: int = 1) -> dict:
    cfg = REWARD_TIERS.get(tier, REWARD_TIERS["tier1"])
    n = cfg["size"]
    h = _student_hash_int(student_id, f"sonar|{tier}|{round_no}")
    # Avoid exact center on first ping so players experience directional quadrant elimination!
    mid = n // 2
    r = (h % n)
    c = ((h >> 8) % n)
    if r == mid and c == mid:
        r = (r + 2) % n
        c = (c + 3) % n
    return {
        "tier": tier if tier in REWARD_TIERS else "tier1",
        "size": n,
        "maxPings": cfg["maxPings"],
        "label": cfg["label"],
        "targetR": r,
        "targetC": c,
        "rLo": 0,
        "rHi": n - 1,
        "cLo": 0,
        "cHi": n - 1,
        "pings": [],
        "won": False,
        "outOfPings": False,
    }


def reward_ping(game: dict, r: int, c: int) -> dict:
    n = int(game["size"])
    r = max(0, min(n - 1, int(r)))
    c = max(0, min(n - 1, int(c)))
    if game.get("won"):
        return {"ok": True, "won": True, "message": "已经找回盲盒箱啦，试试更高难度吧！"}

    tr, tc = int(game["targetR"]), int(game["targetC"])
    dr = 0 if r == tr else (1 if tr > r else -1)  # 1 = 下, -1 = 上
    dc = 0 if c == tc else (1 if tc > c else -1)  # 1 = 右, -1 = 左

    if dr == 0 and dc == 0:
        game["rLo"] = game["rHi"] = tr
        game["cLo"] = game["cHi"] = tc
        game["pings"].append({"r": r, "c": c, "dir": "命中", "dr": 0, "dc": 0})
        game["won"] = True
        used = len(game["pings"])
        stars = 3 if used <= math.ceil(math.log2(n)) + 1 else (2 if used <= math.ceil(math.log2(n)) + 3 else 1)
        return {
            "ok": True,
            "won": True,
            "pingsUsed": used,
            "gameStars": stars,
            "message": f"声呐锁定 ({tr+1}行, {tc+1}列)！找回盲盒箱！共用 {used} 发声呐，获得 {stars} 颗探宝星！",
        }

    # Update active bounding box based on 2D directional hint!
    if dr < 0:
        game["rHi"] = min(int(game["rHi"]), r - 1)
    elif dr > 0:
        game["rLo"] = max(int(game["rLo"]), r + 1)
    else:
        game["rLo"] = game["rHi"] = r

    if dc < 0:
        game["cHi"] = min(int(game["cHi"]), c - 1)
    elif dc > 0:
        game["cLo"] = max(int(game["cLo"]), c + 1)
    else:
        game["cLo"] = game["cHi"] = c

    dir_parts = []
    if dr < 0:
        dir_parts.append("上")
    elif dr > 0:
        dir_parts.append("下")
    if dc < 0:
        dir_parts.append("左")
    elif dc > 0:
        dir_parts.append("右")
    dir_text = "".join(dir_parts) + "方"
    game["pings"].append({"r": r, "c": c, "dir": dir_text, "dr": dr, "dc": dc})

    used = len(game["pings"])
    remain_cells = (game["rHi"] - game["rLo"] + 1) * (game["cHi"] - game["cLo"] + 1)
    out_of_pings = used >= int(game["maxPings"])
    if out_of_pings:
        game["outOfPings"] = True

    return {
        "ok": True,
        "won": False,
        "outOfPings": out_of_pings,
        "dir": dir_text,
        "dr": dr,
        "dc": dc,
        "pingsUsed": used,
        "remainCells": remain_cells,
        "bounds": {"rLo": game["rLo"], "rHi": game["rHi"], "cLo": game["cLo"], "cHi": game["cHi"]},
        "message": (
            f"声呐步数用完啦（箱子藏在 {tr+1}行{tc+1}列），点「再来一局」把声呐放到橙区正中央试试！"
            if out_of_pings
            else f"声呐回波：目标在「{dir_text}」！已熄灯排除无效区，剩余 {remain_cells} 格。"
        ),
    }


def reward_wrap_question(student_id: str) -> dict:
    return {
        "prompt": "在 10×10 校园操场放声呐，为什么先放正中央 (5,5) 效率最高？",
        "options": deterministic_shuffle([
            {"id": "2d_halve", "text": "一次就能同时按上下和左右排除一大半甚至 3/4 的区域"},
            {"id": "edge_better", "text": "因为角落里的信号会被墙挡住"},
            {"id": "must_center", "text": "因为盲盒永远只放在正中间"},
        ], f"{student_id}|reward_wrap"),
    }


def eval_reward_wrap(choice_id: str) -> dict:
    ok = choice_id == "2d_halve"
    return {
        "ok": ok,
        "message": (
            "完全正确！这就是把一维二分法升级成二维平面折半查找！"
            if ok
            else "再想想刚才激光熄灯的画面：点在正中央，不管回波指向哪个方向，都能一次性灭掉大片网格！"
        ),
    }
