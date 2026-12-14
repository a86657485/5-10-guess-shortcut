#!/usr/bin/env python3
"""人手拖中点／拨轴片：真实 mouse 事件打到 Godot canvas；禁止 s1_mid_submit／s3_mid_check 冒充。"""
from __future__ import annotations
import json, time
from datetime import datetime
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8840"
STAMP = datetime.now().strftime("%H%M")  # Asia/Shanghai on box
OUT = Path(f"/workspace/g5l10/app/docs/全真测截图/hand_drag_{STAMP}")
OUT.mkdir(parents=True, exist_ok=True)

report = {
    "hand_drag": True,
    "method_chain_contrast": True,
    "used_s1_mid_submit": False,
    "used_s3_mid_check": False,
    "used_forced_mid_write": False,
    "classroomReady": False,
    "stamp": STAMP,
    "who": None,
    "shots": [],
    "s1_steps": [],
    "s3_steps": [],
    "checks": {},
    "errors": [],
    "pass": False,
}

def shot(page, name):
    path = OUT / f"{name}.png"
    page.screenshot(path=str(path), full_page=True)
    report["shots"].append(str(path))
    print("SHOT", name, flush=True)
    return str(path)

def wait_fwd(page, timeout=20000):
    page.wait_for_function("() => !!(window.G5L10Forward && window.G5L10Forward.getSlider)", timeout=timeout)

def run_cmds(page, cmds, pause=0.4):
    # integrity: never enqueue forced mid writes in this script
    bad = {"s1_mid_submit", "s3_mid_check", "s2_mid_submit"}
    for c in cmds:
        if c in bad:
            report["errors"].append(f"refused forbidden cmd {c}")
            raise RuntimeError(f"forbidden cmd {c}")
    page.evaluate("(arr) => window.G5L10Forward.run(arr.join('|'))", cmds)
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
        slider: (window.G5L10Forward && window.G5L10Forward.getSlider) ? window.G5L10Forward.getSlider() : (window.__g5l10_slider||null),
      };
    }""")

def probe(page):
    page.evaluate("() => { window.__g5l10_slider = null; if (window.G5L10Forward.clearSlider) window.G5L10Forward.clearSlider(); }")
    run_cmds(page, ["probe_slider"], 0.35)
    page.wait_for_function("() => !!(window.__g5l10_slider && window.__g5l10_slider.ts)", timeout=10000)
    return page.evaluate("() => window.G5L10Forward.getSlider()")

def iframe_offset(page):
    box = page.locator("#godotFrame").bounding_box()
    if not box:
        raise RuntimeError("no godotFrame bbox")
    return box

def value_to_page_xy(probe_data, iframe_box, value):
    """Map slider value -> absolute page coords for thumb center."""
    r = probe_data["rect"]
    vmin = float(probe_data["min"])
    vmax = float(probe_data["max"])
    span = max(1e-9, vmax - vmin)
    ratio = (float(value) - vmin) / span
    # probe rect is iframe-local (canvas client coords)
    x = iframe_box["x"] + r["x"] + ratio * r["w"]
    y = iframe_box["y"] + r["y"] + r["h"] * 0.5
    return x, y

def mouse_drag_to_value(page, probe_data, iframe_box, target_value, steps=18):
    """Real mouse down/move/up on page coords covering the Godot canvas thumb."""
    cur = float(probe_data.get("value", probe_data["min"]))
    x0, y0 = value_to_page_xy(probe_data, iframe_box, cur)
    x1, y1 = value_to_page_xy(probe_data, iframe_box, target_value)
    page.mouse.move(x0, y0)
    page.mouse.down()
    for i in range(1, steps + 1):
        t = i / steps
        page.mouse.move(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)
        page.wait_for_timeout(16)
    page.mouse.up()
    page.wait_for_timeout(250)

def drag_away_then_to_mid(page, station_tag):
    """Move thumb off mid (prove value change), then drag to mid with real mouse."""
    ib = iframe_offset(page)
    before = probe(page)
    if not before or not before.get("ok"):
        raise RuntimeError(f"{station_tag} probe failed: {before}")
    mid = float(before["mid"])
    vmin = float(before["min"])
    vmax = float(before["max"])
    step = float(before.get("step") or 1)
    # away: toward low side of *game* range if possible, else slider min+span*0.15
    glo = float(before.get("game_lo", vmin))
    ghi = float(before.get("game_hi", vmax))
    # pick a non-mid within slider track; prefer game_lo edge mapped into slider coords
    away = glo if abs(glo - mid) > step else max(vmin, mid - max(step * 3, (ghi - glo) * 0.25))
    if abs(away - mid) < step:
        away = min(vmax, mid + max(step * 3, (vmax - vmin) * 0.2))
    mouse_drag_to_value(page, before, ib, away)
    mid_probe_pre = probe(page)
    value_before = mid_probe_pre.get("value")
    mouse_drag_to_value(page, mid_probe_pre, ib, mid)
    after = probe(page)
    value_after = after.get("value")
    return {
        "probe_before_away": before,
        "value_before_mid_drag": value_before,
        "value_after_mid_drag": value_after,
        "target_mid": mid,
        "probe_after": after,
        "near_mid": abs(float(value_after) - mid) <= max(step, 1.0 if station_tag == "S1" else 30.0),
    }

def evidence_of(st):
    return (st.get("progress") or {}).get("evidence") or st.get("jsEvidence") or {}

def halves_s1(st, slider=None):
    # prefer probe half counters when present
    if slider and slider.get("half_s1") is not None:
        return int(slider["half_s1"])
    ev = evidence_of(st)
    return 1 if ev.get("guess100_half_ok") else 0

try:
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
    target = next((o for o in opts if "陈远晴" in o["t"]), None) or next((o for o in opts if "许嘉儿" in o["t"]), None) or (opts[1] if len(opts)>1 else opts[0])
    page.select_option("#nameSel", target["v"])
    page.click("#enterBtn")
    page.wait_for_selector("#game", state="visible")
    page.wait_for_timeout(7000)
    wait_fwd(page)
    report["who"] = page.locator("#who").inner_text()
    shot(page, "01-hub-after-login")

    # --- S1 hand drag ---
    run_cmds(page, ["S1", "s1_close_learn"], 0.7)
    shot(page, "02-s1-enter")
    run_cmds(page, ["s1_triad"], 0.4)
    s1_ok_halves = 0
    for i in range(10):
        try:
            drag = drag_away_then_to_mid(page, "S1")
        except Exception as e:
            report["errors"].append(f"s1_drag_{i}: {e}")
            break
        shot_name = f"03-s1-hand-mid-{i+1}"
        shot(page, shot_name)
        run_cmds(page, ["s1_submit_only"], 0.45)
        st = read_state(page)
        sl = st.get("slider") or drag.get("probe_after")
        step_rec = {
            "i": i,
            "shot": str(OUT / f"{shot_name}.png"),
            "value_before": drag["value_before_mid_drag"],
            "value_after": drag["value_after_mid_drag"],
            "target_mid": drag["target_mid"],
            "near_mid": drag["near_mid"],
            "half_s1": (sl or {}).get("half_s1"),
            "evidence": evidence_of(st),
            "forced_mid_cmd": False,
        }
        report["s1_steps"].append(step_rec)
        # count legal halves via probe after another probe
        pr = probe(page)
        half = int((pr or {}).get("half_s1") or 0)
        if half > s1_ok_halves:
            s1_ok_halves = half
        if s1_ok_halves >= 2 and evidence_of(st).get("guess100_half_ok"):
            # keep going a few more to locate target if needed
            if i >= 1 and (s1_ok_halves >= 2):
                if i >= 6 or evidence_of(st).get("guess100_half_ok") and half >= 2 and i >= 3:
                    # continue until found or enough halves demonstrated
                    pass
        if evidence_of(st).get("guess100_half_ok") and half >= 2 and i >= 1:
            # enough for hand-drag proof; try a couple more if not found yet
            if half >= 2 and i >= 4:
                break
        if half >= 7:
            break

    # ensure observe/rule if halves ok
    pr = probe(page)
    if int((pr or {}).get("half_s1") or 0) >= 2:
        run_cmds(page, ["s1_observe", "s1_rule"], 0.5)
    st1 = read_state(page)
    report["checks"]["after_s1"] = {
        "evidence": evidence_of(st1),
        "stationPass": (st1.get("progress") or {}).get("stationPass") or st1.get("jsStation"),
        "legal_halves_probe": (pr or {}).get("half_s1"),
        "hand_drag_steps": len(report["s1_steps"]),
    }
    shot(page, "04-s1-after-hand")

    # --- S3 hand scrub ---
    run_cmds(page, ["S3", "s3_close_learn"], 0.7)
    shot(page, "05-s3-enter")
    s3_ok = 0
    for i in range(8):
        try:
            drag = drag_away_then_to_mid(page, "S3")
        except Exception as e:
            report["errors"].append(f"s3_drag_{i}: {e}")
            break
        shot_name = f"06-s3-hand-mid-{i+1}"
        shot(page, shot_name)
        run_cmds(page, ["s3_check_only"], 0.5)
        st = read_state(page)
        pr = probe(page)
        half = int((pr or {}).get("half_s3") or 0)
        step_rec = {
            "i": i,
            "shot": str(OUT / f"{shot_name}.png"),
            "value_before": drag["value_before_mid_drag"],
            "value_after": drag["value_after_mid_drag"],
            "target_mid": drag["target_mid"],
            "near_mid": drag["near_mid"],
            "half_s3": half,
            "evidence": evidence_of(st),
            "forced_mid_cmd": False,
        }
        report["s3_steps"].append(step_rec)
        if half > s3_ok:
            s3_ok = half
        if half >= 2 and evidence_of(st).get("timeline_half_ok"):
            break
        if half >= 2 and i >= 3:
            break

    st3 = read_state(page)
    report["checks"]["after_s3"] = {
        "evidence": evidence_of(st3),
        "stationPass": (st3.get("progress") or {}).get("stationPass") or st3.get("jsStation"),
        "legal_halves_probe": s3_ok,
        "hand_drag_steps": len(report["s3_steps"]),
    }
    shot(page, "07-s3-after-hand")

    # light teacher funnel
    try:
        api = page.evaluate("async () => await (await fetch('/api/teacher')).json()")
        funnel = api.get("funnel") or []
        report["checks"]["teacher_funnel"] = funnel
        report["checks"]["teacher_funnel_nonzero"] = any((x.get("count") or 0) > 0 for x in funnel)
    except Exception as e:
        report["errors"].append(f"teacher: {e}")

    # intro independent art smoke (SHA via response)
    try:
        ip = ctx.new_page()
        ip.goto(f"{BASE}/intro/", wait_until="networkidle")
        ip.wait_for_timeout(500)
        shot(ip, "08-intro")
        # fetch art bytes sha
        import hashlib
        art_checks = {}
        for name, expect in [
            ("scene_empty_shelf.jpg", "6a29414e9e0a069e9cd0da1bf627a219cab870dd80d19a08a1e6bfcbb88c39a2"),
            ("scene_midpoint.jpg", "4bf160fa19a04a20947517c3d3928fdacfec85557cb209e7ab45ae5977e40563"),
            ("scene_monitor_scrub.jpg", "aa232865d0085b65d50eee05270194338768ab447bbb9cfda0b4e23635faa7d6"),
        ]:
            resp = ip.request.get(f"{BASE}/intro/art/{name}")
            body = resp.body()
            sha = hashlib.sha256(body).hexdigest()
            art_checks[name] = {"sha": sha, "match": sha == expect, "status": resp.status}
        report["checks"]["intro_art"] = art_checks
        shot(ip, "09-intro-art-page")
        ip.close()
    except Exception as e:
        report["errors"].append(f"intro: {e}")

    # exam gate smoke (negative path reference / unlock gate text)
    try:
        ep = ctx.new_page()
        ep.goto(f"{BASE}/static/exam.html", wait_until="networkidle")
        ep.wait_for_timeout(400)
        gate = ep.locator("#gateMsg").inner_text()
        report["checks"]["exam_gate"] = gate
        shot(ep, "10-exam-gate")
        ep.close()
    except Exception as e:
        report["errors"].append(f"exam: {e}")

    s1_hand_ok = sum(1 for s in report["s1_steps"] if s.get("near_mid") and s.get("value_before") != s.get("value_after")) >= 2
    # at least 2 steps where we dragged to near mid; also require half counter >=2 if possible
    s1_half_ok = int((report["checks"].get("after_s1") or {}).get("legal_halves_probe") or 0) >= 2
    s3_hand_ok = sum(1 for s in report["s3_steps"] if s.get("near_mid") and s.get("value_before") != s.get("value_after")) >= 2
    s3_half_ok = int((report["checks"].get("after_s3") or {}).get("legal_halves_probe") or 0) >= 2
    report["checks"]["s1_hand_drag_ok"] = s1_hand_ok
    report["checks"]["s1_legal_halves_ge2"] = s1_half_ok
    report["checks"]["s3_hand_drag_ok"] = s3_hand_ok
    report["checks"]["s3_legal_halves_ge2"] = s3_half_ok
    report["checks"]["no_forced_mid_cmds"] = (not report["used_s1_mid_submit"]) and (not report["used_s3_mid_check"])
    report["pass"] = bool(s1_hand_ok and s1_half_ok and s3_hand_ok and s3_half_ok and report["checks"]["no_forced_mid_cmds"] and not report["errors"])
    shot(page, "11-final")
    browser.close()
except Exception as e:
    report["errors"].append(f"fatal: {e}")
    report["pass"] = False

outj = OUT / "hand_drag_report.json"
outj.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps({k: report[k] for k in ("pass","hand_drag","method_chain_contrast","used_forced_mid_write","checks","errors","who","stamp")}, ensure_ascii=False, indent=2), flush=True)
print("WROTE", outj, flush=True)
print("HAND_DRAG_OK" if report["pass"] else "HAND_DRAG_GAP", flush=True)
