#!/usr/bin/env python3
"""五年级第10课《第10号智能驿站大追查》课堂应用服务端（Python 3.9+ 标准库零依赖）。

特性：
- SQLite WAL 持久存储（按日期/课次分库）与 55 台并发安全线程锁
- 启动期 warm_gzip() 静态资源预压缩内存池 + ETag/304 + MP4 HTTP 206 Range
- 严格禁止占用课堂端口 8797 / 8809 / 8766
- /teacher 与管理接口严格限制教师机本机（127.0.0.1 / ::1）或白名单网段，学生机 IP 返 403
- 服务端真实仿真与判分，学生端提交前零答案、零误解标签下发
- classroomReady 保持 False（未通过完整真机与并发验收前不标可上课）
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import mimetypes
import os
import re
import secrets
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse

from bank import QuestionBank
from roster_loader import ALLOWED_CLASSES, TEACHER_TEST_ACCOUNT, make_manual_student_id
from stations import (
    eval_reward_wrap,
    eval_s1_guess,
    eval_s1_observe,
    eval_s1_triad,
    eval_s1_unsorted,
    eval_s2_guess,
    eval_s2_scale_answer,
    eval_s3_cut,
    eval_s3_inspect,
    eval_s3_triad,
    eval_s3_wrap,
    min_to_hhmm,
    reward_new_game,
    reward_ping,
    reward_wrap_question,
    s1_init_state,
    s1_public_prompts,
    s2_init_state,
    s2_public_prompts,
    s3_init_state,
    s3_public_prompts,
    simulate_s2_chip,
)
from store import ClassroomStore, SHOP_CATALOG

ROOT = Path(__file__).resolve().parent
FORBIDDEN_PORTS = {8797, 8809, 8766}
CLASSROOM_READY = False

mimetypes.add_type("video/mp4", ".mp4")
mimetypes.add_type("application/javascript; charset=utf-8", ".js")
mimetypes.add_type("text/css; charset=utf-8", ".css")
mimetypes.add_type("text/html; charset=utf-8", ".html")
mimetypes.add_type("image/svg+xml", ".svg")

COMPRESSIBLE_EXTS = {".html", ".css", ".js", ".json", ".svg", ".txt"}


def bind_port(preferred: int) -> int:
    if preferred in FORBIDDEN_PORTS:
        raise ValueError(f"禁止占用课堂保留端口: {preferred}")
    return preferred


def _teacher_ip_allowed(client_ip: str) -> bool:
    ip = (client_ip or "").strip()
    if ip in ("127.0.0.1", "::1", "::ffff:127.0.0.1", "localhost"):
        return True
    extra = os.getenv("G5L10_TEACHER_IPS", "").strip()
    if extra:
        allowed = [x.strip() for x in extra.split(",") if x.strip()]
        for item in allowed:
            if item.endswith(".") and ip.startswith(item):
                return True
            if ip == item:
                return True
    return False


class StaticPool:
    """Read-only in-memory static file & gzip cache warmed at startup for 55-client concurrency."""

    def __init__(self, root: Path):
        self.root = root
        self.entries: dict[str, dict[str, Any]] = {}
        self.warm_gzip()

    def warm_gzip(self) -> int:
        self.entries.clear()
        dirs = [self.root / "static", self.root / "intro", self.root / "teacher"]
        count = 0
        for d in dirs:
            if not d.is_dir():
                continue
            for p in d.rglob("*"):
                if not p.is_file():
                    continue
                if p.name.startswith(".") or p.suffix.lower() == ".mp4":
                    continue  # MP4 served via HTTP 206 streaming from disk
                rel = "/" + p.relative_to(self.root).as_posix()
                raw = p.read_bytes()
                etag = '"' + hashlib.sha1(raw).hexdigest()[:16] + '"'
                ctype, _ = mimetypes.guess_type(str(p))
                if not ctype:
                    ctype = "application/octet-stream"
                if ctype.startswith("text/") and "charset=" not in ctype:
                    ctype += "; charset=utf-8"
                gz = gzip.compress(raw, compresslevel=6) if p.suffix.lower() in COMPRESSIBLE_EXTS and len(raw) >= 512 else None
                self.entries[rel] = {
                    "raw": raw,
                    "gz": gz,
                    "etag": etag,
                    "ctype": ctype,
                }
                count += 1
        return count

    def get(self, rel_path: str) -> dict[str, Any] | None:
        return self.entries.get(rel_path)


class Application:
    def __init__(self, data_dir: str | Path, test_mode: bool = True, formal: bool = False):
        self.root = ROOT
        self.bank = QuestionBank(ROOT / "data" / "assessment" / "questions.json")
        self.config = json.loads((ROOT / "data" / "lesson_config.json").read_text(encoding="utf-8"))
        self.config["classroomReady"] = CLASSROOM_READY
        self.store = ClassroomStore(data_dir=data_dir, test_mode=test_mode, formal=formal)
        self.static_pool = StaticPool(ROOT)
        self.teacher_gate_token = secrets.token_urlsafe(24)

    def _get_or_init_blob(self, sid: str) -> dict:
        blob = self.store.get_state_blob(sid)
        changed = False
        if "S1" not in blob:
            blob["S1"] = s1_init_state(sid, 0)
            changed = True
        if "S2" not in blob:
            blob["S2"] = s2_init_state(sid, 0)
            changed = True
        if "S3" not in blob:
            blob["S3"] = s3_init_state(sid, 0)
            changed = True
        if changed:
            self.store.save_state_blob(sid, blob)
        return blob

    def sanitize_blob_for_client(self, sid: str, blob: dict, is_teacher_test: bool = False) -> dict:
        """Strip secret targets from S1/S2/S3/Reward before sending to student client!"""
        s1 = dict(blob.get("S1") or s1_init_state(sid, 0))
        s2 = dict(blob.get("S2") or s2_init_state(sid, 0))
        s3 = dict(blob.get("S3") or s3_init_state(sid, 0))
        rew = dict(blob["REWARD"]) if "REWARD" in blob else None

        if not is_teacher_test:
            if not s1.get("found"):
                s1.pop("target", None)
            if not s2.get("found"):
                s2.pop("target", None)
            if not s3.get("found"):
                s3.pop("incidentMin", None)
            if rew and not rew.get("won") and not rew.get("outOfPings"):
                rew.pop("targetR", None)
                rew.pop("targetC", None)

        return {
            "S1": s1,
            "S2": s2,
            "S3": s3,
            "REWARD": rew,
            "prompts": {
                "S1": s1_public_prompts(sid),
                "S2": s2_public_prompts(sid),
                "S3": s3_public_prompts(sid),
                "REWARD": reward_wrap_question(sid),
            },
        }

    def build_diagnostic_hint(self, sid: str, station: str, blob: dict) -> tuple[str, dict]:
        """Read actual station progress & recent error to give targeted guidance (NEVER solves for student!)."""
        profile = self.store.get_student_profile(sid)
        ev = profile.get("evidence") or {}
        if station == "S1":
            s1 = blob.get("S1") or {}
            if not s1.get("found"):
                lo, hi = int(s1.get("lo", 1)), int(s1.get("hi", 100))
                ctx = f"S1_guess_{lo}_{hi}"
                return ctx, {
                    "focus": "s1-slider",
                    "title": "小南的折半诊脉",
                    "why": f"当前亮橙色待查范围是 {lo}～{hi}。如果猜靠边的数，运气不好只能排掉很少几格；若把游标拖到这段正中间，不管提示大了还是小了，都能稳稳砍掉一半！",
                    "nextAction": f"试着估算 {lo} 和 {hi} 中间大约在哪，拖动游标再点「发射脉冲探测」。",
                }
            if not ev.get("order_prereq_ok"):
                return "S1_order", {
                    "focus": "s1-unsorted-btn",
                    "title": "先试试把柜号打乱！",
                    "why": "为什么刚才一刀能灭掉整整半排？因为柜子是从 1 到 100 按顺序排好的。点一下「打乱柜号」试切一刀，看看无序时还能不能排除半边！",
                    "nextAction": "先点击「打乱编号试探」，观察脉冲反应再选出原因。",
                }
            if not ev.get("triad_ok"):
                return "S1_triad", {
                    "focus": "s1-triad",
                    "title": "锁定二分三要素",
                    "why": "用二分法前要想清三件事：要找什么（对象）、它在哪一段有序数据里（范围）、每次比较会得到什么提示（判断条件）。",
                    "nextAction": "回到下方三要素选择框，检查标红或未选的那一项。",
                }
            return "S1_obs", {
                "focus": "s1-observe",
                "title": "对照蓝橙色带看规律",
                "why": "回头看看上面储物墙和教材四行示意图：熄灯变蓝的是排掉的，亮橙色的是剩下的，每次切中点橙段都会缩到约一半。",
                "nextAction": "完成下方蓝橙规律三题并点确认即可进入第二章！",
            }

        if station == "S2":
            s2 = blob.get("S2") or {}
            if not s2.get("found"):
                lo, hi = int(s2.get("lo", 1)), int(s2.get("hi", 1000))
                return f"S2_guess_{lo}_{hi}", {
                    "focus": "s2-slider",
                    "title": "放大十倍，方法完全不变！",
                    "why": f"虽然范围变大到 1000，当前亮橙区是 {lo}～{hi}。继续取这一段的正中间切半，每刀都能把范围腰斩，最多 10 刀就赢过小慢！",
                    "nextAction": f"把游标拖到 {lo}～{hi} 正中间附近，按「极速折半探测」。",
                }
            if not ev.get("scale_advantage_ok"):
                return "S2_scale", {
                    "focus": "s2-scale-lever",
                    "title": "把规模推杆拉到 1 亿看看！",
                    "why": "数据从 1 千涨到 1 亿（放大 10 万倍），顺序找要 3 年，二分法却只从 10 次涨到 27 次！",
                    "nextAction": "拖动规模推杆体验到 1 亿，再选出最符合数据的结论。",
                }
            last_run = s2.get("lastChipRun") or {}
            if last_run.get("faultType") == "branch":
                return "S2_chip_branch", {
                    "focus": "s2-chip-branch",
                    "title": "看看探针刚才为什么撞进蓝区！",
                    "why": "当“中间位置的数 > 目标数”时，说明猜大了，真正的目标一定比中点小，所以要去查比中点「小」的那一半！",
                    "nextAction": "调整第 ② 步芯片里的分支方向，再点「通电试跑」验证。",
                }
            return "S2_chip_order", {
                "focus": "s2-chip-slots",
                "title": "理顺三步执行顺序",
                "why": "机器人必须先「取中点与目标比」，才知道是大是小；再「按大小分半缩小范围」；最后「重复前两步」直到命中。",
                "nextAction": "按顺序把三块芯片装入 ①→②→③ 槽位，再通电试跑。",
            }

        if station == "S3":
            s3 = blob.get("S3") or {}
            if not s3.get("triadDone"):
                return "S3_triad", {
                    "focus": "s3-triad",
                    "title": "把猜数迁移到监控场景",
                    "why": "查监控不是猜数字大小啦！这里要找的是“错拿时刻”，有序范围是 08:00–20:00 时间轴，判断依据是画面里“箱子还在还是已不在”。",
                    "nextAction": "选齐上方监控三要素，解锁胶片剪辑台。",
                }
            if s3.get("pendingInspectMin") is not None:
                mid_str = min_to_hhmm(int(s3["pendingInspectMin"]))
                still = bool(s3.get("pendingStillThere"))
                return f"S3_cut_{mid_str}_{still}", {
                    "focus": "s3-cut-buttons",
                    "title": "根据画面判断该剪哪一半",
                    "why": (
                        f"{mid_str} 画面里箱子还稳稳在柜中，说明在 {mid_str} 之前箱子都没丢！错拿一定发生在 {mid_str} 之后，所以之前那半段可以放心剪掉。"
                        if still
                        else f"{mid_str} 画面里柜子已经空了，说明早在 {mid_str} 之前箱子就被拿走了！{mid_str} 之后一直都是空的，所以后半段可以放心剪掉。"
                    ),
                    "nextAction": "点击下方对应半段的剪刀按钮，剪掉不可能发生错拿的那一半！",
                }
            if not s3.get("found"):
                lo, hi = int(s3.get("loMin", 480)), int(s3.get("hiMin", 1200))
                return f"S3_scrub_{lo}_{hi}", {
                    "focus": "s3-slider",
                    "title": "电池只够看 6 次，先拨正中间！",
                    "why": f"当前待查时段是 {min_to_hhmm(lo)}～{min_to_hhmm(hi)}。把播放头拨到这段亮橙色胶片的正中间定格查看，一次就能排除一半时间！",
                    "nextAction": f"把播放头拖到 {min_to_hhmm(lo)} 和 {min_to_hhmm(hi)} 正中间，点「定格查看画面」。",
                }
            return "S3_wrap", {
                "focus": "s3-wrap",
                "title": "最后一步：盖章结案",
                "why": "回顾刚才只用 4～5 刀就查完 12 小时录像的过程：核心秘密就是每次看正中间、直接剪掉一半不可能的时间！",
                "nextAction": "选出正确的案情总结完成第三章。",
            }

        return "HUB", {
            "focus": "hub-stations",
            "title": "先进入一个任务站吧",
            "why": "按 ① 智能储物墙 → ② 云端总库飙车台 → ③ 监控剪辑室 的顺序推进，完成后自动开启分层考核！",
            "nextAction": "点击当前亮起的任务站进入。",
        }


def make_handler(app: Application):
    class ClassroomHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, fmt: str, *args: Any) -> None:
            if os.getenv("G5L10_QUIET") != "1":
                print("[g5l10]", self.client_address[0], fmt % args)

        def _client_ip(self) -> str:
            return self.client_address[0] if self.client_address else ""

        def _is_teacher(self) -> bool:
            return _teacher_ip_allowed(self._client_ip())

        def _is_valid_teacher_test(self, sid: str) -> bool:
            if sid != TEACHER_TEST_ACCOUNT["id"]:
                return False
            if not self._is_teacher():
                return False
            gate = self.headers.get("X-Teacher-Gate", "")
            return (not gate) or (gate == app.teacher_gate_token)

        def _send_bytes(self, code: int, body: bytes, ctype: str, extra_headers: dict[str, str] | None = None) -> None:
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            if extra_headers:
                for k, v in extra_headers.items():
                    self.send_header(k, v)
            self.end_headers()
            self.wfile.write(body)

        def _send_json(self, code: int, obj: Any) -> None:
            body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
            self._send_bytes(code, body, "application/json; charset=utf-8", {"Cache-Control": "no-store"})

        def _redirect(self, loc: str) -> None:
            self.send_response(302)
            self.send_header("Location", loc)
            self.send_header("Content-Length", "0")
            self.end_headers()

        def _read_json(self) -> dict:
            length = int(self.headers.get("Content-Length", "0") or 0)
            if length <= 0:
                return {}
            if length > 2_000_000:
                return {}
            raw = self.rfile.read(length)
            try:
                val = json.loads(raw.decode("utf-8") or "{}")
                return val if isinstance(val, dict) else {}
            except json.JSONDecodeError:
                return {}

        def _serve_static(self, rel_path: str, inject_teacher_script: bool = False, inject_teacher_gate: bool = False) -> None:
            # Special HTTP 206 byte-range support for MP4 videos
            if rel_path.lower().endswith(".mp4"):
                fp = (app.root / rel_path.lstrip("/")).resolve()
                if not str(fp).startswith(str(app.root.resolve())) or not fp.is_file():
                    self._send_json(404, {"error": "not_found"})
                    return
                size = fp.stat().st_size
                rng = self.headers.get("Range")
                if rng:
                    m = re.match(r"bytes=(\d*)-(\d*)", rng)
                    if m:
                        start = int(m.group(1)) if m.group(1) else 0
                        end = int(m.group(2)) if m.group(2) else size - 1
                        start = max(0, min(start, size - 1))
                        end = max(start, min(end, size - 1))
                        chunk_len = end - start + 1
                        with fp.open("rb") as f:
                            f.seek(start)
                            data = f.read(chunk_len)
                        self.send_response(206)
                        self.send_header("Content-Type", "video/mp4")
                        self.send_header("Accept-Ranges", "bytes")
                        self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
                        self.send_header("Content-Length", str(len(data)))
                        self.end_headers()
                        self.wfile.write(data)
                        return
                data = fp.read_bytes()
                self._send_bytes(200, data, "video/mp4", {"Accept-Ranges": "bytes", "Cache-Control": "public, max-age=300"})
                return

            # Teacher-IP-only dynamic script injection (keeps student files on disk 100% teacher-free!)
            if (inject_teacher_script or inject_teacher_gate) and self._is_teacher():
                entry = app.static_pool.get(rel_path)
                if entry is not None:
                    html = entry["raw"].decode("utf-8")
                else:
                    fp = (app.root / rel_path.lstrip("/")).resolve()
                    if not fp.is_file():
                        self._send_json(404, {"error": "not_found"})
                        return
                    html = fp.read_text(encoding="utf-8")
                tok = json.dumps(app.teacher_gate_token)
                snippet = f'<script>window.__G5L10_EXTRA_HEADERS__={{"X-Teacher-Gate":{tok}}};window.__G5L10_TT_GATE__={tok};</script>'
                if inject_teacher_script:
                    snippet += '<script src="/teacher/test_mode_guide.js"></script>'
                if "</body>" in html:
                    html = html.replace("</body>", snippet + "\n</body>", 1)
                else:
                    html += snippet
                self._send_bytes(200, html.encode("utf-8"), "text/html; charset=utf-8", {"Cache-Control": "no-store"})
                return

            entry = app.static_pool.get(rel_path)
            if entry is None:
                # Fallback live disk read in case a file was added after startup
                fp = (app.root / rel_path.lstrip("/")).resolve()
                allowed_roots = [str((app.root / x).resolve()) for x in ("static", "intro", "teacher")]
                if not any(str(fp).startswith(r) for r in allowed_roots) or not fp.is_file():
                    self._send_json(404, {"error": "not_found"})
                    return
                raw = fp.read_bytes()
                ctype, _ = mimetypes.guess_type(str(fp))
                ctype = ctype or "application/octet-stream"
                if ctype.startswith("text/") and "charset=" not in ctype:
                    ctype += "; charset=utf-8"
                self._send_bytes(200, raw, ctype, {"Cache-Control": "no-cache"})
                return

            inm = self.headers.get("If-None-Match", "")
            if inm and inm == entry["etag"]:
                self.send_response(304)
                self.send_header("ETag", entry["etag"])
                self.send_header("Content-Length", "0")
                self.end_headers()
                return

            accept_enc = self.headers.get("Accept-Encoding", "")
            use_gz = bool(entry["gz"] and "gzip" in accept_enc)
            body = entry["gz"] if use_gz else entry["raw"]
            headers = {
                "ETag": entry["etag"],
                "Cache-Control": "public, max-age=60",
                "Vary": "Accept-Encoding",
            }
            if use_gz:
                headers["Content-Encoding"] = "gzip"
            self._send_bytes(200, body, entry["ctype"], headers)

        def do_HEAD(self) -> None:
            parsed = urlparse(self.path)
            path = unquote(parsed.path)
            if path in ("/", "/student", "/student/", "/index.html"):
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            self.send_response(200)
            self.send_header("Content-Length", "0")
            self.end_headers()

        def do_GET(self) -> None:
            parsed = urlparse(self.path)
            path = unquote(parsed.path)
            qs = parse_qs(parsed.query)

            # Enforce teacher IP isolation BEFORE serving teacher routes or APIs
            if path.startswith("/teacher") or path.startswith("/api/teacher"):
                if not self._is_teacher():
                    self._send_json(403, {"error": "teacher_only", "message": "教师端仅限教师电脑访问"})
                    return

            want_tt = (qs.get("teacher_test") == ["1"]) and self._is_teacher()

            if path in ("/", "/student", "/student/", "/index.html"):
                self._serve_static("/static/student.html", inject_teacher_script=want_tt)
                return
            if path == "/intro":
                target = "/intro/" + (f"?{parsed.query}" if parsed.query else "")
                self._redirect(target)
                return
            if path == "/intro/":
                self._serve_static("/intro/intro.html", inject_teacher_script=want_tt)
                return
            if path in ("/exam", "/exam/"):
                self._serve_static("/static/exam.html", inject_teacher_script=want_tt)
                return
            if path in ("/reward", "/reward/"):
                self._serve_static("/static/reward.html", inject_teacher_script=want_tt)
                return
            if path in ("/teacher", "/teacher/"):
                self._serve_static("/teacher/index.html", inject_teacher_gate=True)
                return
            if path == "/teacher/test.html":
                self._serve_static("/teacher/test.html", inject_teacher_gate=True)
                return

            if path == "/api/roster":
                self._send_json(200, {
                    "classes": list(ALLOWED_CLASSES),
                    "isTestRoster": app.store.is_test_roster,
                    "students": app.store.roster,
                })
                return

            if path == "/api/config":
                self._send_json(200, app.config)
                return

            if path == "/api/shop/catalog":
                self._send_json(200, {"items": SHOP_CATALOG})
                return

            if path == "/api/student/state":
                sid = (qs.get("sid") or [""])[0].strip()
                if not sid:
                    self._send_json(400, {"error": "sid_required"})
                    return
                is_tt = self._is_valid_teacher_test(sid)
                profile = app.store.get_student_profile(sid)
                if not profile and is_tt:
                    profile = app.store.ensure_student(sid, is_test=True)
                if not profile:
                    self._send_json(404, {"error": "student_not_found"})
                    return
                blob = app._get_or_init_blob(sid)
                self._send_json(200, {
                    "profile": profile,
                    "stations": app.sanitize_blob_for_client(sid, blob, is_teacher_test=is_tt),
                })
                return

            if path == "/api/exam/paper":
                sid = (qs.get("sid") or [""])[0].strip()
                tier = (qs.get("tier") or ["base"])[0].strip()
                if tier not in ("base", "challenge"):
                    tier = "base"
                if not sid:
                    self._send_json(400, {"error": "sid_required"})
                    return
                is_tt = self._is_valid_teacher_test(sid)
                profile = app.store.get_student_profile(sid)
                if not profile and is_tt:
                    profile = app.store.ensure_student(sid, is_test=True)
                if not profile:
                    self._send_json(404, {"error": "student_not_found"})
                    return
                if not is_tt:
                    if not app.store.is_exam_open():
                        self._send_json(403, {"error": "exam_closed", "message": "老师暂未开启或已关闭本班考核"})
                        return
                    if not profile.get("examUnlocked"):
                        self._send_json(403, {"error": "stations_incomplete", "message": "请先完成全部三章探究站再开始考核"})
                        return
                    if tier == "challenge" and profile.get("firstBaseScore") is None:
                        self._send_json(403, {"error": "base_required", "message": "请先完成基础层考核再解锁挑战层"})
                        return
                paper = app.bank.public_paper(sid, tier=tier)
                paper["profile"] = profile
                self._send_json(200, paper)
                return

            if path == "/api/teacher":
                self._send_json(200, app.store.teacher_snapshot(app.bank))
                return

            if path == "/api/teacher/answers":
                gate = self.headers.get("X-Teacher-Gate", "") or (qs.get("gate") or [""])[0]
                if gate != app.teacher_gate_token:
                    self._send_json(401, {"error": "teacher_gate_required"})
                    return
                self._send_json(200, {
                    "answers": app.bank.teacher_answers(),
                    "stationGuides": _teacher_station_guides(),
                    "passMin": app.bank.pass_min,
                    "baseCount": app.bank.base_count,
                })
                return

            if path.startswith(("/static/", "/intro/", "/teacher/")):
                is_student_html = path in ("/static/student.html", "/static/exam.html", "/static/reward.html", "/intro/intro.html")
                self._serve_static(path, inject_teacher_script=(want_tt and is_student_html))
                return

            self._send_json(404, {"error": "not_found"})

        def do_POST(self) -> None:
            parsed = urlparse(self.path)
            path = parsed.path

            if path.startswith("/api/teacher") or path == "/api/exam_control":
                if not self._is_teacher():
                    self._send_json(403, {"error": "teacher_only", "message": "教师端接口仅限教师电脑访问"})
                    return

            data = self._read_json()

            if path == "/api/login":
                sid = str(data.get("studentId", "")).strip()
                if sid == TEACHER_TEST_ACCOUNT["id"]:
                    if not self._is_teacher():
                        self._send_json(403, {"error": "teacher_only"})
                        return
                    profile = app.store.ensure_student(sid, is_test=True)
                    blob = app._get_or_init_blob(sid)
                    self._send_json(200, {
                        "ok": True,
                        "profile": profile,
                        "stations": app.sanitize_blob_for_client(sid, blob, is_teacher_test=True),
                    })
                    return
                # v1.41: strictly roster-only student login (no manual/out-of-roster temporary names)
                roster_entry = app.store.roster_by_id.get(sid)
                if not roster_entry:
                    self._send_json(403, {
                        "error": "not_in_roster",
                        "message": "请从本班已导入花名册中搜索并点选你的姓名登录（不支持名单外手填姓名）",
                    })
                    return
                profile = app.store.ensure_student(
                    roster_entry["id"],
                    class_id=roster_entry["classId"],
                    name=roster_entry["name"],
                    is_test=False,
                )
                blob = app._get_or_init_blob(roster_entry["id"])
                self._send_json(200, {
                    "ok": True,
                    "profile": profile,
                    "stations": app.sanitize_blob_for_client(roster_entry["id"], blob, is_teacher_test=False),
                })
                return

            if path == "/api/intro/complete":
                sid = str(data.get("studentId", "")).strip()
                if not sid:
                    self._send_json(400, {"error": "sid_required"})
                    return
                profile = app.store.mark_intro(sid, choice=str(data.get("choice", "")), tried=bool(data.get("tried", False)))
                self._send_json(200, {"ok": True, "profile": profile})
                return

            # ---------- S1 ----------
            if path == "/api/s1/guess":
                sid = str(data.get("studentId", "")).strip()
                guess = int(data.get("guess", 50))
                is_tt = self._is_valid_teacher_test(sid)
                blob = app._get_or_init_blob(sid)
                s1 = blob["S1"]
                res = eval_s1_guess(s1, guess)
                if res.get("misconception"):
                    app.store.record_misconception(sid, res["misconception"], "S1", res.get("message", ""))
                app.store.save_state_blob(sid, blob)
                if res.get("guessEvidenceEarned"):
                    used_hint = bool(s1.get("hintUsedHere"))
                    retest = int(s1.get("retryCount", 0)) > 0 and not used_hint
                    app.store.record_evidence(
                        sid, "guess100_half_ok", True,
                        detail=f"目标{s1['target']}，共{len(s1['steps'])}步，合法折半{s1['legalHalves']}次，偏边{s1['edgeGuesses']}次",
                        hint_used_here=used_hint, transfer_retest=retest,
                    )
                res["profile"] = app.store.get_student_profile(sid)
                res["stations"] = app.sanitize_blob_for_client(sid, blob, is_teacher_test=is_tt)
                self._send_json(200, res)
                return

            if path == "/api/s1/unsorted_test":
                sid = str(data.get("studentId", "")).strip()
                is_tt = self._is_valid_teacher_test(sid)
                blob = app._get_or_init_blob(sid)
                blob["S1"]["unsortedTested"] = True
                app.store.save_state_blob(sid, blob)
                self._send_json(200, {
                    "ok": True,
                    "message": "柜号已打乱！探测到 50 号提示“小了”，但 51～100 分散在整面墙各处，脉冲无法排除任何半边！",
                    "stations": app.sanitize_blob_for_client(sid, blob, is_teacher_test=is_tt),
                })
                return

            if path == "/api/s1/unsorted_answer":
                sid = str(data.get("studentId", "")).strip()
                choice = str(data.get("choice", ""))
                is_tt = self._is_valid_teacher_test(sid)
                blob = app._get_or_init_blob(sid)
                res = eval_s1_unsorted(blob["S1"], choice)
                app.store.save_state_blob(sid, blob)
                if res.get("misconception"):
                    app.store.record_misconception(sid, res["misconception"], "S1", choice)
                app.store.record_evidence(sid, "order_prereq_ok", bool(res["ok"]), detail=choice, hint_used_here=bool(blob["S1"].get("hintUsedHere")))
                res["profile"] = app.store.get_student_profile(sid)
                res["stations"] = app.sanitize_blob_for_client(sid, blob, is_teacher_test=is_tt)
                self._send_json(200, res)
                return

            if path == "/api/s1/triad":
                sid = str(data.get("studentId", "")).strip()
                ans = data.get("answers") or {}
                is_tt = self._is_valid_teacher_test(sid)
                blob = app._get_or_init_blob(sid)
                res = eval_s1_triad(blob["S1"], ans)
                app.store.save_state_blob(sid, blob)
                if res.get("misconception"):
                    app.store.record_misconception(sid, res["misconception"], "S1", json.dumps(ans, ensure_ascii=False))
                app.store.record_evidence(sid, "triad_ok", bool(res["ok"]), detail=json.dumps(ans, ensure_ascii=False), hint_used_here=bool(blob["S1"].get("hintUsedHere")))
                res["profile"] = app.store.get_student_profile(sid)
                res["stations"] = app.sanitize_blob_for_client(sid, blob, is_teacher_test=is_tt)
                self._send_json(200, res)
                return

            if path == "/api/s1/observe":
                sid = str(data.get("studentId", "")).strip()
                ans = data.get("answers") or {}
                is_tt = self._is_valid_teacher_test(sid)
                blob = app._get_or_init_blob(sid)
                res = eval_s1_observe(blob["S1"], ans)
                app.store.save_state_blob(sid, blob)
                if res.get("misconception"):
                    app.store.record_misconception(sid, res["misconception"], "S1", json.dumps(ans, ensure_ascii=False))
                app.store.record_evidence(sid, "half_observe_ok", bool(res["ok"]), detail=json.dumps(ans, ensure_ascii=False), hint_used_here=bool(blob["S1"].get("hintUsedHere")))
                app.store.record_evidence(sid, "half_rule_ok", bool(res["ok"]), detail=str(ans.get("rule", "")), hint_used_here=bool(blob["S1"].get("hintUsedHere")))
                res["profile"] = app.store.get_student_profile(sid)
                res["stations"] = app.sanitize_blob_for_client(sid, blob, is_teacher_test=is_tt)
                self._send_json(200, res)
                return

            if path == "/api/s1/reset":
                sid = str(data.get("studentId", "")).strip()
                is_tt = self._is_valid_teacher_test(sid)
                blob = app._get_or_init_blob(sid)
                prev = blob["S1"]
                next_retry = int(prev.get("retryCount", 0)) + 1
                fresh = s1_init_state(sid, next_retry)
                # Preserve already-completed reflection quizzes if only retrying the locker guess!
                if data.get("guessOnly"):
                    for k in ("unsortedTested", "unsortedAnswered", "triadDone", "observeDone", "ruleDone"):
                        fresh[k] = prev.get(k, False)
                blob["S1"] = fresh
                app.store.save_state_blob(sid, blob)
                self._send_json(200, {
                    "ok": True,
                    "profile": app.store.get_student_profile(sid),
                    "stations": app.sanitize_blob_for_client(sid, blob, is_teacher_test=is_tt),
                })
                return

            # ---------- S2 ----------
            if path == "/api/s2/guess":
                sid = str(data.get("studentId", "")).strip()
                guess = int(data.get("guess", 500))
                is_tt = self._is_valid_teacher_test(sid)
                blob = app._get_or_init_blob(sid)
                res = eval_s2_guess(blob["S2"], guess)
                if res.get("misconception"):
                    app.store.record_misconception(sid, res["misconception"], "S2", res.get("message", ""))
                app.store.save_state_blob(sid, blob)
                res["profile"] = app.store.get_student_profile(sid)
                res["stations"] = app.sanitize_blob_for_client(sid, blob, is_teacher_test=is_tt)
                self._send_json(200, res)
                return

            if path == "/api/s2/scale_answer":
                sid = str(data.get("studentId", "")).strip()
                choice = str(data.get("choice", ""))
                visited = data.get("visitedScales") or []
                is_tt = self._is_valid_teacher_test(sid)
                blob = app._get_or_init_blob(sid)
                res = eval_s2_scale_answer(blob["S2"], choice, visited)
                app.store.save_state_blob(sid, blob)
                if res.get("misconception"):
                    app.store.record_misconception(sid, res["misconception"], "S2", choice)
                if res["ok"] or res.get("misconception"):
                    app.store.record_evidence(sid, "scale_advantage_ok", bool(res["ok"]), detail=choice, hint_used_here=bool(blob["S2"].get("hintUsedHere")))
                res["profile"] = app.store.get_student_profile(sid)
                res["stations"] = app.sanitize_blob_for_client(sid, blob, is_teacher_test=is_tt)
                self._send_json(200, res)
                return

            if path == "/api/s2/chip_run":
                sid = str(data.get("studentId", "")).strip()
                order = [str(x) for x in (data.get("order") or [])]
                gt_branch = str(data.get("gtBranch", "smaller"))
                lt_branch = str(data.get("ltBranch", "larger"))
                is_tt = self._is_valid_teacher_test(sid)
                blob = app._get_or_init_blob(sid)
                res = simulate_s2_chip(blob["S2"], order, gt_branch, lt_branch)
                app.store.save_state_blob(sid, blob)
                if res.get("misconception"):
                    app.store.record_misconception(sid, res["misconception"], "S2", f"order={order},gt={gt_branch},lt={lt_branch}")
                app.store.record_evidence(
                    sid, "algo3_ok", bool(res["ok"]),
                    detail=f"order={order},gt={gt_branch},lt={lt_branch}",
                    hint_used_here=bool(blob["S2"].get("hintUsedHere")),
                )
                res["profile"] = app.store.get_student_profile(sid)
                res["stations"] = app.sanitize_blob_for_client(sid, blob, is_teacher_test=is_tt)
                self._send_json(200, res)
                return

            if path == "/api/s2/reset":
                sid = str(data.get("studentId", "")).strip()
                is_tt = self._is_valid_teacher_test(sid)
                blob = app._get_or_init_blob(sid)
                next_retry = int(blob["S2"].get("retryCount", 0)) + 1
                blob["S2"] = s2_init_state(sid, next_retry)
                app.store.save_state_blob(sid, blob)
                self._send_json(200, {
                    "ok": True,
                    "profile": app.store.get_student_profile(sid),
                    "stations": app.sanitize_blob_for_client(sid, blob, is_teacher_test=is_tt),
                })
                return

            # ---------- S3 ----------
            if path == "/api/s3/triad":
                sid = str(data.get("studentId", "")).strip()
                ans = data.get("answers") or {}
                is_tt = self._is_valid_teacher_test(sid)
                blob = app._get_or_init_blob(sid)
                res = eval_s3_triad(blob["S3"], ans)
                app.store.save_state_blob(sid, blob)
                if res.get("misconception"):
                    app.store.record_misconception(sid, res["misconception"], "S3", json.dumps(ans, ensure_ascii=False))
                app.store.record_evidence(sid, "s3_triad_ok", bool(res["ok"]), detail=json.dumps(ans, ensure_ascii=False), hint_used_here=bool(blob["S3"].get("hintUsedHere")))
                res["profile"] = app.store.get_student_profile(sid)
                res["stations"] = app.sanitize_blob_for_client(sid, blob, is_teacher_test=is_tt)
                self._send_json(200, res)
                return

            if path == "/api/s3/inspect":
                sid = str(data.get("studentId", "")).strip()
                minute = int(data.get("minute", 14 * 60))
                is_tt = self._is_valid_teacher_test(sid)
                blob = app._get_or_init_blob(sid)
                res = eval_s3_inspect(blob["S3"], minute)
                if res.get("misconception"):
                    app.store.record_misconception(sid, res["misconception"], "S3", res.get("message", ""))
                app.store.save_state_blob(sid, blob)
                res["profile"] = app.store.get_student_profile(sid)
                res["stations"] = app.sanitize_blob_for_client(sid, blob, is_teacher_test=is_tt)
                self._send_json(200, res)
                return

            if path == "/api/s3/cut":
                sid = str(data.get("studentId", "")).strip()
                side = str(data.get("side", ""))
                is_tt = self._is_valid_teacher_test(sid)
                blob = app._get_or_init_blob(sid)
                res = eval_s3_cut(blob["S3"], side)
                if res.get("misconception"):
                    app.store.record_misconception(sid, res["misconception"], "S3", res.get("message", ""))
                app.store.save_state_blob(sid, blob)
                res["profile"] = app.store.get_student_profile(sid)
                res["stations"] = app.sanitize_blob_for_client(sid, blob, is_teacher_test=is_tt)
                self._send_json(200, res)
                return

            if path == "/api/s3/wrap":
                sid = str(data.get("studentId", "")).strip()
                choice = str(data.get("choice", ""))
                is_tt = self._is_valid_teacher_test(sid)
                blob = app._get_or_init_blob(sid)
                res = eval_s3_wrap(blob["S3"], choice)
                app.store.save_state_blob(sid, blob)
                if res.get("misconception"):
                    app.store.record_misconception(sid, res["misconception"], "S3", choice)
                if res["ok"] or res.get("misconception"):
                    app.store.record_evidence(
                        sid, "timeline_half_ok", bool(res["ok"]),
                        detail=f"共剪{blob['S3']['legalCuts']}刀，错剪{blob['S3']['wrongCuts']}次，案发{min_to_hhmm(blob['S3']['incidentMin'])}",
                        hint_used_here=bool(blob["S3"].get("hintUsedHere")),
                    )
                res["profile"] = app.store.get_student_profile(sid)
                res["stations"] = app.sanitize_blob_for_client(sid, blob, is_teacher_test=is_tt)
                self._send_json(200, res)
                return

            if path == "/api/s3/reset":
                sid = str(data.get("studentId", "")).strip()
                is_tt = self._is_valid_teacher_test(sid)
                blob = app._get_or_init_blob(sid)
                next_retry = int(blob["S3"].get("retryCount", 0)) + 1
                fresh = s3_init_state(sid, next_retry)
                if data.get("keepTriad"):
                    fresh["triadDone"] = bool(blob["S3"].get("triadDone"))
                blob["S3"] = fresh
                app.store.save_state_blob(sid, blob)
                self._send_json(200, {
                    "ok": True,
                    "profile": app.store.get_student_profile(sid),
                    "stations": app.sanitize_blob_for_client(sid, blob, is_teacher_test=is_tt),
                })
                return

            # ---------- Diagnostic Talisman ----------
            if path == "/api/hint":
                sid = str(data.get("studentId", "")).strip()
                station = str(data.get("station", "HUB")).strip()
                blob = app._get_or_init_blob(sid)
                ctx_key, guidance = app.build_diagnostic_hint(sid, station, blob)
                charge = app.store.use_hint(sid, ctx_key)
                if not charge["ok"]:
                    self._send_json(200, {
                        "ok": False,
                        "hintRemaining": 0,
                        "hintUsed": charge["hintUsed"],
                        "message": "本课 3 次通关法宝已用完，可以免费重看先学卡或用撤回键自己再试一次！",
                    })
                    return
                if station in ("S1", "S2", "S3"):
                    blob[station]["hintUsedHere"] = True
                    app.store.save_state_blob(sid, blob)
                self._send_json(200, {
                    "ok": True,
                    "charged": charge["charged"],
                    "hintUsed": charge["hintUsed"],
                    "hintRemaining": charge["hintRemaining"],
                    "guidance": guidance,
                    "profile": app.store.get_student_profile(sid),
                })
                return

            # ---------- Exam Submit (Server-Side Grading) ----------
            if path == "/api/exam/submit":
                sid = str(data.get("studentId", "")).strip()
                tier = str(data.get("tier", "base")).strip()
                answers = data.get("answers") or {}
                if tier not in ("base", "challenge"):
                    tier = "base"
                is_tt = self._is_valid_teacher_test(sid)
                profile = app.store.get_student_profile(sid)
                if not profile and is_tt:
                    profile = app.store.ensure_student(sid, is_test=True)
                if not profile:
                    self._send_json(404, {"error": "student_not_found"})
                    return
                if not is_tt:
                    if not app.store.is_exam_open():
                        self._send_json(403, {"error": "exam_closed", "message": "老师已关闭本班考核"})
                        return
                    if not profile.get("examUnlocked"):
                        self._send_json(403, {"error": "stations_incomplete", "message": "三章探究未全部完成"})
                        return
                graded = app.bank.grade(tier, answers)
                new_profile = app.store.record_exam_attempt(sid, graded, answers)
                # Strip internal misconception codes from student response!
                student_result = {
                    "ok": True,
                    "tier": graded["tier"],
                    "correct": graded["correct"],
                    "total": graded["total"],
                    "score": graded["score"],
                    "passMin": graded["passMin"],
                    "passed": graded["passed"],
                    "rewardUnlocked": bool(new_profile.get("rewardUnlocked")),
                    "review": graded["review"],
                    "profile": new_profile,
                }
                self._send_json(200, student_result)
                return

            # ---------- Reward: 10×10 / 16×16 Sonar ----------
            if path == "/api/reward/start":
                sid = str(data.get("studentId", "")).strip()
                tier = str(data.get("tier", "tier1")).strip()
                is_tt = self._is_valid_teacher_test(sid)
                profile = app.store.get_student_profile(sid)
                if not profile and is_tt:
                    profile = app.store.ensure_student(sid, is_test=True)
                if not profile:
                    self._send_json(404, {"error": "student_not_found"})
                    return
                if not is_tt and not profile.get("rewardUnlocked"):
                    self._send_json(403, {"error": "reward_locked", "message": "基础层考核达到 80%（≥13/16）后解锁声呐寻箱！"})
                    return
                blob = app._get_or_init_blob(sid)
                rnd = int(blob.get("REWARD_ROUND", 0)) + 1
                blob["REWARD_ROUND"] = rnd
                blob["REWARD"] = reward_new_game(sid, tier=tier, round_no=rnd)
                app.store.save_state_blob(sid, blob)
                self._send_json(200, {
                    "ok": True,
                    "profile": profile,
                    "stations": app.sanitize_blob_for_client(sid, blob, is_teacher_test=is_tt),
                })
                return

            if path == "/api/reward/ping":
                sid = str(data.get("studentId", "")).strip()
                r = int(data.get("r", 0))
                c = int(data.get("c", 0))
                is_tt = self._is_valid_teacher_test(sid)
                profile = app.store.get_student_profile(sid)
                if not profile or (not is_tt and not profile.get("rewardUnlocked")):
                    self._send_json(403, {"error": "reward_locked"})
                    return
                blob = app._get_or_init_blob(sid)
                if "REWARD" not in blob:
                    blob["REWARD"] = reward_new_game(sid, "tier1", 1)
                res = reward_ping(blob["REWARD"], r, c)
                app.store.save_state_blob(sid, blob)
                if res.get("won"):
                    profile = app.store.record_reward_finish(sid, int(res.get("gameStars", 1)), blob["REWARD"]["tier"])
                res["profile"] = profile
                res["stations"] = app.sanitize_blob_for_client(sid, blob, is_teacher_test=is_tt)
                self._send_json(200, res)
                return

            if path == "/api/reward/wrap":
                choice = str(data.get("choice", ""))
                self._send_json(200, eval_reward_wrap(choice))
                return

            # ---------- Coins & Equipment/Cosmetic Shop ----------
            if path == "/api/shop/buy":
                sid = str(data.get("studentId", "")).strip()
                item_id = str(data.get("itemId", "")).strip()
                if not sid:
                    self._send_json(400, {"ok": False, "error": "sid_required", "message": "请先登录"})
                    return
                if self._is_valid_teacher_test(sid):
                    app.store.ensure_student(sid, is_test=True)
                res = app.store.buy_shop_item(sid, item_id)
                self._send_json(200, res)
                return

            if path == "/api/shop/equip":
                sid = str(data.get("studentId", "")).strip()
                slot = str(data.get("slot", "")).strip()
                item_id = str(data.get("itemId", "")).strip()
                if not sid:
                    self._send_json(400, {"ok": False, "error": "sid_required", "message": "请先登录"})
                    return
                res = app.store.equip_shop_item(sid, slot, item_id)
                self._send_json(200, res)
                return

            # ---------- Teacher Control & Test Mode ----------
            if path == "/api/exam_control":
                # v1.41: exams remain always open per class (auto-unlocked once required stations pass)
                self._send_json(200, {"ok": True, "examOpen": True})
                return

            if path == "/api/teacher/test_session":
                sid = TEACHER_TEST_ACCOUNT["id"]
                profile = app.store.ensure_student(sid, is_test=True)
                blob = app._get_or_init_blob(sid)
                self._send_json(200, {
                    "ok": True,
                    "sid": sid,
                    "gate": app.teacher_gate_token,
                    "profile": profile,
                    "stations": app.sanitize_blob_for_client(sid, blob, is_teacher_test=True),
                })
                return

            if path == "/api/teacher/test_preset":
                sid = TEACHER_TEST_ACCOUNT["id"]
                preset = str(data.get("preset", "stations_all"))
                profile = app.store.preset_teacher_test(sid, preset)
                self._send_json(200, {"ok": True, "profile": profile})
                return

            if path == "/api/teacher/test_reset":
                sid = TEACHER_TEST_ACCOUNT["id"]
                profile = app.store.reset_teacher_test_account(sid)
                blob = app._get_or_init_blob(sid)
                self._send_json(200, {
                    "ok": True,
                    "profile": profile,
                    "stations": app.sanitize_blob_for_client(sid, blob, is_teacher_test=True),
                })
                return

            self._send_json(404, {"error": "not_found"})

    return ClassroomHandler


def _teacher_station_guides() -> dict:
    return {
        "intro": {
            "title": "独立导入（/intro）",
            "steps": [
                "点「播放」观看阿星求助短片（默认不自动播、可暂停/跳过）。",
                "在 15 秒限电试猜里点 2 次体验胡猜耗电，再点击「带着问题出发」浏览本课三站预告。",
            ],
            "answer": "无唯一对错题，仅激发问题意识与体验胡猜局限。",
        },
        "S1": {
            "title": "第一章 · 1–100 智能储物墙",
            "steps": [
                "拖动机械游标到当前亮橙段正中间（如首次 50 → 小了 → 75 → 大了 → 62 → 大了 → 56 → 小了 → 58），至少 2 次合法折半并真正命中目标柜号。",
                "点击「打乱编号试探」观察无序失效，作答「因为编号无序，比 50 大的号也可能藏在左边」。",
                "完成三要素配对（对象=快递柜号 / 范围=1～100有序柜 / 条件=大了小了对了）与蓝橙色带规律三题（蓝=已排除 / 橙=待查 / 每次缩约一半）。",
            ],
            "answer": "标准首轮目标为 58（对应教材 p.60 四行图）；三要素与色带题均已按生打乱。",
        },
        "S2": {
            "title": "第二章 · 云端物流总库飙车台",
            "steps": [
                "在 1–1000 轨道上与顺序机器人小慢同屏飙车，取中点切半冲线找到单号。",
                "拖动「规模暴走推杆」一路推到 1 亿（见证 3 年 vs 27 秒），选出「数据规模越大，选对高效算法节省的时间越惊人」。",
                "依次装配三步芯片：①取中间位置的数与目标比较 → ②不相等就以中点分两半（中点>目标查小半，否则查大半）→ ③重复以上两步，点「通电试跑」过 3 组边界。",
            ],
            "answer": "芯片序：mid_cmp → split_half (中点>目标→查小半，中点<目标→查大半) → repeat。",
        },
        "S3": {
            "title": "第三章 · 夕阳监控剪辑室",
            "steps": [
                "先锁定监控三要素（对象=错拿时刻与人 / 范围=08:00–20:00时间轴 / 条件=盲盒还在或已不在）。",
                "将播放头拖到亮橙段正中间（首次 14:00）点「定格查看画面」。",
                "看清监控真图后亲手落剪：若「箱子还在」→ 剪掉前半段；若「柜子已空」→ 剪掉后半段！连续 3～4 刀缩至 ≤45 分钟抓拍小慢结案，完成小结。",
            ],
            "answer": "箱子还在→剪前半段（往后查）；柜子已空→剪后半段（往前查）。案发时刻按生动态生成。",
        },
        "exam": {
            "title": "分层考核（基础 16 ＋ 挑战 4）",
            "steps": [
                "基础层 16 题全体必做，服务端判分达到 ≥13/16（80%）即达标并自动解锁挑战层与奖励小游戏。",
                "未达标可看通俗解析并高亮「重新作答」，刷新重登保留最高基础分，挑战层不覆盖基础分。",
            ],
            "answer": "见下方题库标准答案与解析（测试浮窗会随当前题号自动高亮标准答案）。",
        },
        "reward": {
            "title": "考后奖励 · 迷雾校园 10×10 声呐寻箱",
            "steps": [
                "点击橙色待查区域的正中央投放声呐，按「上/下/左/右」回波让激光熄灭大片无效网格。",
                "过关后可切换「精准 10×10 限 5 步」或「极速 16×16 限 6 步」挑战，并完成 1 题二维折半小结。",
            ],
            "answer": "每步尽量投在当前亮橙矩形中心，结课小结选「一次就能同时按上下和左右排除一大半甚至 3/4 的区域」。",
        },
    }


class ClassroomHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True
    request_queue_size = 128


def make_server(app: Application, host: str, port: int) -> ThreadingHTTPServer:
    bind_port(port)
    return ClassroomHTTPServer((host, port), make_handler(app))


def main() -> None:
    parser = argparse.ArgumentParser(description="五年级第10课《第10号智能驿站大追查》课堂服务")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8846)
    parser.add_argument("--classroom", action="store_true", help="使用正式名单并允许局域网学生访问")
    parser.add_argument("--data-dir", default=os.getenv("G5L10_DATA_DIR") or str(ROOT / "data"))
    args = parser.parse_args()

    app = Application(data_dir=args.data_dir, test_mode=not args.classroom, formal=args.classroom)
    httpd = make_server(app, args.host, args.port)
    print(f"[g5l10] 第10号智能驿站大追查 http://{args.host}:{args.port}/  "
          f"(/intro  /teacher  /teacher/test.html)  db={app.store.db_path}  "
          f"static_pool={len(app.static_pool.entries)}  classroomReady={CLASSROOM_READY}", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
        app.store.close()


if __name__ == "__main__":
    main()
