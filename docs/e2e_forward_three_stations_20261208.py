#!/usr/bin/env python3
"""真机三站正向：经 G5L10Forward 调站内真实方法写证据；禁止仅 stub stationPass。"""
from __future__ import annotations
import json, time
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8840"
OUT = Path("/workspace/g5l10/app/docs/全真测截图/forward_20261208")
OUT.mkdir(parents=True, exist_ok=True)
report = {"shots": [], "checks": {}, "evidence_timeline": []}

def shot(page, name):
    path = OUT / f"{name}.png"
    page.screenshot(path=str(path), full_page=True)
    report["shots"].append(str(path))
    print("SHOT", name, flush=True)

def wait_fwd(page, timeout=15000):
    page.wait_for_function("() => !!(window.G5L10Forward)", timeout=timeout)

def run_cmds(page, cmds, pause=0.35):
    page.evaluate("(arr) => window.G5L10Forward.run(arr.join('|'))", cmds)
    # wait until queue drains
    page.wait_for_function("() => (window.G5L10Forward.pending()===0)", timeout=60000)
    page.wait_for_timeout(int(pause * 1000))

def read_state(page):
    return page.evaluate("""() => {
      const st = JSON.parse(localStorage.getItem('g5l10_preview_state')||'{}');
      const sid = st.studentId || 'guest';
      const prog = JSON.parse(localStorage.getItem('g5l10_progress:'+sid)||'{}');
      return {
        shell: st,
        progress: prog,
        jsEvidence: window.__g5l10_last_evidence || null,
        jsStation: window.__g5l10_last_station || null,
      };
    }""")

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    ctx = browser.new_context(viewport={"width": 1280, "height": 900})
    page = ctx.new_page()
    page.goto(f"{BASE}/static/student.html", wait_until="networkidle")
    page.evaluate("() => { localStorage.clear(); }")
    page.reload(wait_until="networkidle")
    page.wait_for_function("() => document.querySelectorAll('#nameSel option').length>0")
    page.select_option("#classSel", "501")
    opts = page.eval_on_selector_all("#nameSel option", "els => els.map(e => ({v:e.value,t:e.textContent}))")
    # pick 许嘉儿 for clean-ish forward
    target = next((o for o in opts if "许嘉儿" in o["t"]), opts[1] if len(opts)>1 else opts[0])
    page.select_option("#nameSel", target["v"])
    page.click("#enterBtn")
    page.wait_for_selector("#game", state="visible")
    page.wait_for_timeout(6500)
    wait_fwd(page)
    report["checks"]["who"] = page.locator("#who").inner_text()
    shot(page, "01-hub-after-login")

    # --- S1 real path ---
    run_cmds(page, ["S1", "s1_close_learn"], 0.6)
    shot(page, "02-s1-enter")
    run_cmds(page, ["s1_triad"], 0.4)
    # binary search to 58 + ensure >=2 halves
    for i in range(12):
        run_cmds(page, ["s1_mid_submit"], 0.25)
        st = read_state(page)
        ev = (st.get("progress") or {}).get("evidence") or st.get("jsEvidence") or {}
        report["evidence_timeline"].append({"step": f"s1_{i}", "evidence": ev, "station": (st.get("progress") or {}).get("stationPass")})
        if ev.get("guess100_half_ok") and (st.get("jsStation") or {}).get("S1") is False:
            # continue until found visually; guess100 may set early
            pass
        # stop mid loop once found flag-ish: half count high or feedback — use evidence + station after observe
        if i >= 1 and ev.get("guess100_half_ok"):
            # keep going a few more to actually locate 58
            if i >= 7:
                break
    shot(page, "03-s1-after-halves")
    run_cmds(page, ["s1_observe", "s1_rule"], 0.5)
    st1 = read_state(page)
    report["checks"]["after_s1"] = {
        "evidence": (st1.get("progress") or {}).get("evidence") or st1.get("jsEvidence"),
        "stationPass": (st1.get("progress") or {}).get("stationPass") or st1.get("jsStation"),
    }
    shot(page, "04-s1-pass")

    # --- S2 ---
    run_cmds(page, ["S2", "s2_close_learn"], 0.5)
    shot(page, "05-s2-enter")
    for i in range(14):
        run_cmds(page, ["s2_mid_submit"], 0.2)
    run_cmds(page, ["s2_scale_adv", "s2_algo"], 0.5)
    st2 = read_state(page)
    report["checks"]["after_s2"] = {
        "evidence": (st2.get("progress") or {}).get("evidence") or st2.get("jsEvidence"),
        "stationPass": (st2.get("progress") or {}).get("stationPass") or st2.get("jsStation"),
    }
    shot(page, "06-s2-pass")

    # --- S3 ---
    run_cmds(page, ["S3", "s3_close_learn"], 0.5)
    shot(page, "07-s3-enter")
    for i in range(6):
        run_cmds(page, ["s3_mid_check"], 0.3)
        st = read_state(page)
        ev = (st.get("progress") or {}).get("evidence") or st.get("jsEvidence") or {}
        if ev.get("timeline_half_ok"):
            break
    st3 = read_state(page)
    report["checks"]["after_s3"] = {
        "evidence": (st3.get("progress") or {}).get("evidence") or st3.get("jsEvidence"),
        "stationPass": (st3.get("progress") or {}).get("stationPass") or st3.get("jsStation"),
    }
    shot(page, "08-s3-pass")

    # teacher funnel
    api = page.evaluate("async () => await (await fetch('/api/teacher')).json()")
    report["checks"]["teacher"] = {"funnel": api.get("funnel"), "sample": (api.get("students") or [None])[0]}
    tpage = ctx.new_page()
    tpage.goto(f"{BASE}/teacher/", wait_until="networkidle")
    tpage.wait_for_timeout(600)
    shot(tpage, "09-teacher-after-forward")
    tpage.close()

    # exam gate open
    run_cmds(page, ["exam"], 0.4)
    shot(page, "10-exam-layer")
    epage = ctx.new_page()
    epage.goto(f"{BASE}/static/exam.html", wait_until="networkidle")
    epage.wait_for_timeout(500)
    gate = epage.locator("#gateMsg").inner_text()
    report["checks"]["exam_gate"] = gate
    shot(epage, "11-exam-gate")
    # answer enough to pass (>=13) quickly for full-path note — optional light pass
    epage.click("#startBtn")
    epage.wait_for_selector("#quiz .prompt")
    bank = epage.evaluate("async () => await (await fetch('/api/exam_bank')).json()")
    items = [q for q in bank.get("items", []) if q.get("tier") == "base"]
    # answer first 13 correct, rest wrong — prove forward unlock only
    for i, q in enumerate(items):
        opts = epage.locator("#quiz .opt")
        ans = q.get("answer")
        n = opts.count()
        for j in range(n):
            if opts.nth(j).inner_text() == ans:
                if i < 13:
                    opts.nth(j).click()
                else:
                    # wrong
                    pass
                break
        if i >= 13:
            for j in range(n):
                if opts.nth(j).inner_text() != ans:
                    opts.nth(j).click()
                    break
        epage.click("#nextBtn")
        epage.wait_for_timeout(60)
    epage.wait_for_selector("#review h2", timeout=10000)
    rev = epage.locator("#review").inner_text().split("\n")[:6]
    report["checks"]["exam_review_head"] = rev
    report["checks"]["exam_has_reward"] = epage.locator("#rewardBtn").count() > 0
    shot(epage, "12-exam-review-passish")
    epage.close()

    # integrity: evidence keys must be true, not only stationPass
    final = read_state(page)
    ev = (final.get("progress") or {}).get("evidence") or {}
    sp = (final.get("progress") or {}).get("stationPass") or {}
    need = ["triad_ok","guess100_half_ok","half_observe_ok","half_rule_ok","scale_advantage_ok","algo3_ok","timeline_half_ok"]
    report["checks"]["evidence_all"] = {k: bool(ev.get(k)) for k in need}
    report["checks"]["station_all"] = {k: bool(sp.get(k)) for k in ("S1","S2","S3")}
    report["checks"]["not_stub_only"] = all(ev.get(k) for k in need) and all(sp.get(k) for k in ("S1","S2","S3"))
    shot(page, "13-final-hub-or-exam")
    browser.close()

outj = OUT / "forward_report.json"
outj.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps(report["checks"], ensure_ascii=False, indent=2), flush=True)
print("WROTE", outj, flush=True)
print("FORWARD_OK" if report["checks"].get("not_stub_only") else "FORWARD_GAP", flush=True)
