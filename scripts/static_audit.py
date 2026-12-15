#!/usr/bin/env python3
"""静态门禁审计脚本：覆盖防泄密、Win7 Chrome 109 语法安全、零缺字/资源存在、保留端口与题库完整性。"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from bank import FORBIDDEN_CLIENT_FIELDS, QuestionBank
from server import CLASSROOM_READY, FORBIDDEN_PORTS


def run_audit() -> list[str]:
    errors: list[str] = []

    # 1. classroomReady must stay False until full school hardware acceptance
    cfg = json.loads((ROOT / "data" / "lesson_config.json").read_text(encoding="utf-8"))
    if cfg.get("classroomReady") is not False:
        errors.append("lesson_config.json classroomReady 必须为 false")
    if CLASSROOM_READY is not False:
        errors.append("server.py CLASSROOM_READY 必须为 False")

    # 2. Forbidden classroom ports must be guarded
    for p in (8797, 8809, 8766):
        if p not in FORBIDDEN_PORTS:
            errors.append(f"server.py FORBIDDEN_PORTS 缺少保留端口 {p}")

    # 3. Student static files: ZERO /teacher refs, ZERO teacher_test, ZERO answers/misconception leaks
    student_files = [
        ROOT / "static" / "student.html",
        ROOT / "static" / "exam.html",
        ROOT / "static" / "reward.html",
        ROOT / "static" / "js" / "rpg_world.js",
        ROOT / "intro" / "intro.html",
    ]
    forbidden_student_patterns = [
        (r"/teacher", "学生端源码禁止包含 /teacher 路径"),
        (r"teacher_test", "学生端源码禁止包含 teacher_test"),
        (r"misconception", "学生端源码禁止包含 misconception 字段"),
        (r"classroomReady", "学生端源码禁止暴露 classroomReady"),
        (r"文字态", "学生端源码禁止暴露内部备注「文字态」"),
        (r"非要求手算", "学生端源码禁止暴露内部教研备注"),
    ]
    for fp in student_files:
        if not fp.is_file():
            errors.append(f"缺少学生端必需文件: {fp.relative_to(ROOT)}")
            continue
        txt = fp.read_text(encoding="utf-8")
        for pat, desc in forbidden_student_patterns:
            if re.search(pat, txt, re.IGNORECASE):
                errors.append(f"{fp.relative_to(ROOT)}: {desc} (匹配 {pat})")

    # 4. Win7 Chrome 109 compatibility across ALL static / intro / teacher HTML/CSS/JS
    web_files = []
    for folder in ("static", "intro", "teacher"):
        d = ROOT / folder
        if d.is_dir():
            for p in d.rglob("*"):
                if p.is_file() and p.suffix.lower() in (".html", ".css", ".js"):
                    web_files.append(p)
    re_inset = re.compile(r"\binset\s*:\s*0\b")
    re_hex8 = re.compile(r"#[0-9a-fA-F]{8}\b")
    re_showmodal = re.compile(r"\.showModal\s*\(")
    for fp in web_files:
        txt = fp.read_text(encoding="utf-8")
        if re_inset.search(txt):
            errors.append(f"{fp.relative_to(ROOT)}: Win7 Chrome 109 禁用 inset:0")
        if re_hex8.search(txt):
            errors.append(f"{fp.relative_to(ROOT)}: Win7 Chrome 109 禁用 8 位十六进制色值")
        if re_showmodal.search(txt):
            errors.append(f"{fp.relative_to(ROOT)}: Win7 Chrome 109 禁用无降级 dialog.showModal()")

    # 5. Asset references in HTML/JS exist on disk (and forbid bare ./art/ relative URLs in intro.html)
    intro_txt = (ROOT / "intro" / "intro.html").read_text(encoding="utf-8")
    if "./art/" in intro_txt or "./第10课" in intro_txt:
        errors.append("intro/intro.html 禁止使用相对路径 ./art/ 或 ./第10课，必须使用 /intro/ 绝对路径")
    asset_ref_re = re.compile(r"['\"](/(?:static/assets|intro)/[^'\"?]+)['\"]")
    for fp in web_files:
        txt = fp.read_text(encoding="utf-8")
        for m in asset_ref_re.finditer(txt):
            rel = unquote(m.group(1).lstrip("/"))
            if rel.endswith("/"):
                continue
            if not (ROOT / rel).is_file():
                errors.append(f"{fp.relative_to(ROOT)}: 引用资源不存在 /{rel}")

    # 6. Question bank integrity (B06/B16 color fix, C04 math fix, zero leaked fields in public_paper)
    bank = QuestionBank()
    if bank.base_count != 16 or bank.challenge_count != 4:
        errors.append(f"题库题数异常: base={bank.base_count}, challenge={bank.challenge_count}")
    if bank.pass_min < 13:
        errors.append(f"基础层达标线异常: {bank.pass_min}")
    b06 = bank.by_id["B06"]
    if "橙段是当前范围，蓝段是已排除" not in b06["prompt"]:
        errors.append("B06 未对齐教材 p.60（橙=当前，蓝=已排除）")
    b16 = bank.by_id["B16"]
    if "当前橙段是26–50" not in b16["prompt"]:
        errors.append("B16 未对齐教材 p.60（橙段=26–50）")
    c04 = bank.by_id["C04"]
    if "90" not in c04["answer"]:
        errors.append(f"C04 答案数学未修正为约 90: {c04['answer']}")

    paper = bank.public_paper("501-01", "all")
    for item in paper["items"]:
        leaked = set(item.keys()) & FORBIDDEN_CLIENT_FIELDS
        if leaked:
            errors.append(f"public_paper 题目 {item['id']} 泄露服务端字段: {leaked}")
        blob = json.dumps(item, ensure_ascii=False)
        for bad_word in ("文字态", "非要求手算", "推荐待审", "不作某图判分"):
            if bad_word in blob:
                errors.append(f"public_paper 题目 {item['id']} 含内部教研备注: {bad_word}")

    # 7. v1.41 + v1.42 checks: no uncompleted-count / no exam toggle on teacher; no manual login; all 4 storyboards present
    t_html = (ROOT / "teacher" / "index.html").read_text(encoding="utf-8")
    if "未完成必做站" in t_html or "未完成人数" in t_html:
        errors.append("teacher/index.html 不得显示未完成人数")
    if "examToggleBtn" in t_html or "点击关闭" in t_html:
        errors.append("teacher/index.html v1.41 不再设置「开启/关闭考核」按钮")
    s_html = (ROOT / "static" / "student.html").read_text(encoding="utf-8")
    if "manualName" in s_html or "manualUseBtn" in s_html:
        errors.append("static/student.html v1.41 不再提供名单外手动加名入口")
    for sb in (
        "story_hub_crisis.jpg",
        "story_s1_battery.jpg",
        "story_s2_warehouse.jpg",
        "story_s3_monitor.jpg",
        "map_station_rpg.jpg",
        "bg_warehouse_rpg.jpg",
        "tb_obj_p59.jpg",
        "tb_s1_p60.jpg",
        "tb_s2_p61.jpg",
        "tb_s3_p61.jpg",
        "tb_reward_p62.jpg",
    ):
        if not (ROOT / "static" / "assets" / sb).is_file():
            errors.append(f"缺少必需视觉/教材资源 static/assets/{sb}")

    return errors


def main() -> int:
    errs = run_audit()
    if errs:
        print(f"[static_audit] FAIL ({len(errs)} issues):")
        for e in errs:
            print("  -", e)
        return 1
    print("[static_audit] PASS — 0 errors (防泄密 / Win7 语法 / 题库修正 / 资源完整 / 端口隔离 全通过)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
