#!/usr/bin/env python3
"""P1 verify: font/identity, station→teacher funnel, negative exam reward lock."""
from __future__ import annotations
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8840"
OUT = Path("/workspace/g5l10/app/docs/全真测截图/verify_2221")
OUT.mkdir(parents=True, exist_ok=True)
report = {"shots": [], "checks": {}}

def shot(page, name):
    p = OUT / f"{name}.png"
    page.screenshot(path=str(p), full_page=True)
    report["shots"].append(str(p))
    print("SHOT", p, flush=True)

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    page = ctx.new_page()

    page.goto(f"{BASE}/static/student.html", wait_until="networkidle")
    page.wait_for_selector("#enterBtn", state="visible")
    page.wait_for_function("() => document.querySelectorAll('#nameSel option').length > 0")
    opts = page.eval_on_selector_all("#nameSel option", "els => els.map(e => ({v:e.value,t:e.textContent}))")
    target = next((o for o in opts if "陈远晴" in o["t"]), opts[0])
    page.select_option("#classSel", "501")
    page.wait_for_timeout(200)
    page.select_option("#nameSel", target["v"])
    page.click("#enterBtn")
    page.wait_for_selector("#game", state="visible")
    who = page.locator("#who").inner_text()
    report["checks"]["shell_who"] = who
    shot(page, "70-shell-after-login")

    page.wait_for_timeout(5500)
    shell_stu = page.evaluate("() => window.G5L10Bridge && window.G5L10Bridge.getShellStudent()")
    report["checks"]["bridge_getShellStudent"] = shell_stu
    shot(page, "71-godot-hub-identity")

    box = page.locator("#godotFrame").bounding_box()
    if box:
        for dx, dy in [(0.30, 0.45), (0.50, 0.45), (0.25, 0.55), (0.55, 0.52), (0.40, 0.62)]:
            page.mouse.click(box["x"] + box["width"] * dx, box["y"] + box["height"] * dy)
            page.wait_for_timeout(500)
        page.wait_for_timeout(1500)
        shot(page, "72-godot-s1-or-hub")

    seeded = page.evaluate("""() => {
      const st = JSON.parse(localStorage.getItem('g5l10_preview_state')||'{}');
      const sid = st.studentId || 'guest';
      window.G5L10Bridge.reportStation('S1', true);
      window.G5L10Bridge.reportStation('S2', true);
      window.G5L10Bridge.reportStation('S3', true);
      return {sid, name: st.name, classId: st.classId};
    }""")
    report["checks"]["seeded"] = seeded
    page.wait_for_timeout(1000)

    tpage = ctx.new_page()
    tpage.goto(f"{BASE}/teacher/", wait_until="networkidle")
    tpage.wait_for_timeout(800)
    funnel_txt = tpage.locator("#funnel").inner_text()
    report["checks"]["teacher_funnel_text"] = funnel_txt
    api = tpage.evaluate("async () => await (await fetch('/api/teacher')).json()")
    report["checks"]["teacher_api"] = {"funnel": api.get("funnel"), "n": len(api.get("students") or [])}
    # sample first student funnel string
    studs = api.get("students") or []
    report["checks"]["teacher_sample"] = studs[0] if studs else None
    shot(tpage, "73-teacher-funnel")
    tpage.close()

    epage = ctx.new_page()
    epage.goto(f"{BASE}/static/exam.html", wait_until="networkidle")
    epage.wait_for_timeout(600)
    shot(epage, "74-exam-gate")
    epage.click("#startBtn")
    epage.wait_for_selector("#quiz .prompt")
    bank = epage.evaluate("async () => await (await fetch('/api/exam_bank')).json()")
    items = [q for q in bank.get("items", []) if q.get("tier") == "base"]
    report["checks"]["base_n"] = len(items)

    epage.on("dialog", lambda d: d.accept())
    for i in range(len(items)):
        badge = epage.locator("#quiz .badge").inner_text()
        q = next((x for x in items if x["id"] in badge), items[i])
        opts_loc = epage.locator("#quiz .opt")
        n = opts_loc.count()
        ans = q.get("answer")
        picked = False
        for j in range(n):
            txt = opts_loc.nth(j).inner_text()
            if txt != ans:
                opts_loc.nth(j).click()
                picked = True
                break
        if not picked and n:
            opts_loc.nth(0).click()
        epage.click("#nextBtn")
        epage.wait_for_timeout(80)

    epage.wait_for_selector("#review h2", timeout=10000)
    review = epage.locator("#review").inner_text()
    report["checks"]["neg_review_head"] = review.split("\n")[:8]
    has_retry = epage.locator("#retryBtn").count() > 0
    has_reward = epage.locator("#rewardBtn").count() > 0
    reward_open = epage.locator("#reward").evaluate("el => !el.classList.contains('hidden')")
    report["checks"]["neg_has_retry"] = has_retry
    report["checks"]["neg_has_reward_btn"] = has_reward
    report["checks"]["neg_reward_section_open"] = reward_open
    prog = epage.evaluate("""() => {
      const st=JSON.parse(localStorage.getItem('g5l10_preview_state')||'{}');
      const sid=st.studentId||'guest';
      return JSON.parse(localStorage.getItem('g5l10_progress:'+sid)||'{}');
    }""")
    report["checks"]["neg_progress"] = {
        "lastBaseCorrect": prog.get("lastBaseCorrect"),
        "lastBaseTotal": prog.get("lastBaseTotal"),
        "rewardUnlocked": prog.get("rewardUnlocked"),
        "quizPassed": prog.get("quizPassed"),
        "knowledgePassed": prog.get("knowledgePassed"),
    }
    shot(epage, "75-exam-neg-review")
    if has_retry:
        epage.click("#retryBtn")
        epage.wait_for_timeout(400)
        shot(epage, "76-exam-neg-retry")
    epage.close()

    api2 = page.evaluate("async () => await (await fetch('/api/teacher')).json()")
    report["checks"]["teacher_api_after"] = api2.get("funnel")
    browser.close()

outj = OUT / "verify_report.json"
outj.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps(report["checks"], ensure_ascii=False, indent=2), flush=True)
print("WROTE", outj, flush=True)
# pass criteria summary
c = report["checks"]
ok_funnel = any((f.get("count") or 0) > 0 for f in (c.get("teacher_api") or {}).get("funnel") or [])
ok_neg = (c.get("neg_progress") or {}).get("rewardUnlocked") is False and c.get("neg_has_retry") and not c.get("neg_has_reward_btn")
ok_bridge = "陈远晴" in str(c.get("shell_who","")) and "陈远晴" in str(c.get("bridge_getShellStudent",""))
print("SUMMARY", {"identity": ok_bridge, "funnel_nonzero": ok_funnel, "neg_reward_locked": ok_neg}, flush=True)
