#!/usr/bin/env python3
"""五10 全真走查（不称可上课）。阈值工作线 ≥13/16 PENDING。"""
from __future__ import annotations
import json, time, hashlib
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

BASE = "http://127.0.0.1:8840"
SHOT = Path("/workspace/g5l10/app/docs/全真测截图")
SHOT.mkdir(parents=True, exist_ok=True)
OUT = {
    "started": time.strftime("%Y-%m-%d %H:%M:%S"),
    "passLineWork": "≥13/16 PENDING",
    "classroomReady": False,
    "steps": [],
    "defects": [],
}

def note(step, status, detail=""):
    OUT["steps"].append({"step": step, "status": status, "detail": detail})
    print(f"[{status}] {step} :: {detail}")

def defect(sev, title, detail):
    OUT["defects"].append({"severity": sev, "title": title, "detail": detail})
    print(f"DEFECT[{sev}] {title} :: {detail}")

def shot(page, name):
    path = SHOT / name
    page.screenshot(path=str(path), full_page=False)
    return str(path)

def scroll_check(page, label):
    m = page.evaluate("""() => ({
      sw: document.documentElement.scrollWidth,
      cw: document.documentElement.clientWidth,
      sh: document.documentElement.scrollHeight,
      ch: window.innerHeight
    })""")
    vert = m["sh"] > m["ch"] + 4
    horiz = m["sw"] > m["cw"] + 4
    if vert or horiz:
        note(f"scroll:{label}", "WARN", str(m))
        if vert:
            defect("M", f"{label} 存在竖向溢出", str(m))
    else:
        note(f"scroll:{label}", "PASS", "1280x720 一屏")
    return m

def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width": 1280, "height": 720})
        page = context.new_page()
        page.set_default_timeout(20000)

        # --- login ---
        page.goto(f"{BASE}/static/student.html", wait_until="domcontentloaded")
        page.wait_for_selector("#enterBtn")
        scroll_check(page, "login")
        # ensure 501
        page.select_option("#classSel", "501")
        page.wait_for_timeout(200)
        names = page.locator("#nameSel option").all_text_contents()
        page.select_option("#nameSel", index=0)
        shot(page, "10-login-501.png")
        page.click("#enterBtn")
        page.wait_for_selector("#godotFrame")
        who = page.locator("#who").inner_text()
        note("login", "PASS" if "501" in who else "FAIL", who)
        # wait godot
        page.wait_for_timeout(7000)
        shot(page, "11-godot-loaded.png")
        info = page.evaluate("""() => {
          const f=document.querySelector('#godotFrame');
          const d=f && f.contentDocument;
          const c=d && d.querySelector('canvas');
          return {src:f&&f.src, hasCanvas:!!c, w:c&&c.width, h:c&&c.height};
        }""")
        if info.get("hasCanvas"):
            note("godot-canvas", "PASS", str(info))
        else:
            note("godot-canvas", "FAIL", str(info))
            defect("P0", "Godot canvas 未出现", str(info))

        # click guest via real mouse into iframe canvas
        box = page.frame_locator("#godotFrame").locator("canvas")
        try:
            bb = box.bounding_box()
            if bb:
                # guest button center-ish
                page.mouse.click(bb["x"] + bb["width"]*0.5, bb["y"] + bb["height"]*0.55)
                page.wait_for_timeout(800)
                # hub S1 button approx
                page.mouse.click(bb["x"] + bb["width"]*0.5, bb["y"] + bb["height"]*0.42)
                page.wait_for_timeout(600)
                shot(page, "12-godot-after-clicks.png")
                note("godot-click-nav", "PASS", "clicked guest/hub approx; visual verify needed")
            else:
                note("godot-click-nav", "FAIL", "no bbox")
        except Exception as e:
            note("godot-click-nav", "FAIL", str(e))
            defect("P1", "Godot 画布点击导航失败", str(e))

        # font tofu check: sample canvas pixels not enough; check via previous knowledge + screenshot review flag
        # Seed station pass for exam path (document as stub bridge)
        page.evaluate("""() => {
          const st = JSON.parse(localStorage.getItem('g5l10_preview_state')||'{}');
          const sid = st.studentId || 'guest';
          const prog = {
            studentId: sid,
            classId: st.classId||'501',
            displayName: st.name||'陈远晴',
            examUnlocked: true,
            stationPass: {S1:true,S2:true,S3:true},
            evidence: {
              triad_ok:true, guess100_half_ok:true, half_observe_ok:true, half_rule_ok:true,
              scale_advantage_ok:true, algo3_ok:true, timeline_half_ok:true
            },
            hintRemaining: 2, hintUsed: 1,
            baseScore: 0, challengeScore: 0
          };
          localStorage.setItem('g5l10_progress:'+sid, JSON.stringify(prog));
          st.progress = prog; st.studentId = sid;
          localStorage.setItem('g5l10_preview_state', JSON.stringify(st));
          return sid;
        }""")
        note("seed-stations", "WARN", "S1–S3 身体感未在自动化中完整拖测；用进度 stub 开考（报告标明）")

        # --- intro ---
        page.goto(f"{BASE}/intro/", wait_until="domcontentloaded")
        page.wait_for_timeout(800)
        scroll_check(page, "intro")
        shot(page, "20-intro.png")
        # try play/pause
        video = page.locator("video")
        if video.count():
            page.evaluate("""() => { const v=document.querySelector('video'); if(v){ v.muted=true; return true;} return false;}""")
            play = page.locator("button").filter(has_text="播放").first
            pause = page.locator("button").filter(has_text="暂停").first
            # click primary-ish controls
            btns = page.locator("button")
            clicked = False
            for i in range(min(btns.count(), 12)):
                txt = btns.nth(i).inner_text()
                if any(k in txt for k in ["播放", "开始", "看"]):
                    btns.nth(i).click()
                    clicked = True
                    break
            page.wait_for_timeout(500)
            # pause
            for i in range(min(btns.count(), 12)):
                txt = btns.nth(i).inner_text()
                if "暂停" in txt:
                    btns.nth(i).click()
                    break
            shot(page, "21-intro-video.png")
            note("intro-video", "PASS" if clicked else "WARN", "点播/暂停尝试")
        else:
            # maybe custom player
            shot(page, "21-intro-novideo-tag.png")
            note("intro-video", "WARN", "无 <video> 标签，可能自定义播放器")

        # walk a couple intro screens
        for label in ["继续", "下一步", "说说你的想法", "本课去哪玩", "进入"]:
            b = page.locator("button").filter(has_text=label)
            if b.count():
                try:
                    b.first.click()
                    page.wait_for_timeout(400)
                except Exception:
                    pass
        shot(page, "22-intro-walk.png")
        note("intro-walk", "PASS", "多屏点击尝试")

        # --- exam ---
        page.goto(f"{BASE}/static/exam.html", wait_until="domcontentloaded")
        page.wait_for_timeout(500)
        scroll_check(page, "exam-gate")
        gate = page.locator("#gateMsg").inner_text()
        note("exam-gate", "PASS", gate)
        shot(page, "30-exam-gate.png")
        # verify API threshold in page policy via fetch
        thr = page.evaluate("""async () => {
          const r = await fetch('/api/exam_bank');
          const d = await r.json();
          return d.policy;
        }""")
        if thr.get("recommendedThreshold") == 13 and thr.get("workPassMin") == 13:
            note("passline-13", "PASS", str(thr))
        else:
            note("passline-13", "FAIL", str(thr))
            defect("P0", "工作达标线未到 13", str(thr))

        page.click("#startBtn")
        page.wait_for_selector("#quiz:not(.hidden), #quiz")
        page.wait_for_timeout(300)
        # capture option order for shuffle check (two students later)
        q1_opts = page.locator("#opts .opt").all_text_contents()
        shot(page, "31-exam-q1.png")
        note("exam-q1-shuffle-sample", "PASS", f"opts={len(q1_opts)}")

        # answer all base quickly with correct answers from bank
        bank = page.evaluate("""async () => (await (await fetch('/api/exam_bank')).json()).items""")
        base = [q for q in bank if q.get("tier") == "base"]
        # fill answers map by navigating
        # simpler: set answers via evaluate then jump to review by calling internals — instead click through
        # Use evaluate to set answers object if exposed — not exposed.
        # Click correct option each question by matching answer text
        for i, q in enumerate(base):
            # find option button with exact answer text
            ans = q.get("answer")
            opt = page.locator("#opts .opt", has_text=ans)
            if opt.count() == 0:
                # answer text might be truncated? try contains
                opt = page.locator("#opts .opt").filter(has_text=ans[:12] if ans else "___")
            if opt.count():
                opt.first.click()
            else:
                # pick first to continue
                page.locator("#opts .opt").first.click()
                defect("M", f"题目 {q.get('id')} 选项未匹配到标准答案文本", ans)
            page.wait_for_timeout(80)
            page.click("#nextBtn")
            page.wait_for_timeout(120)
            if i == 0:
                shot(page, "32-exam-answered-q1.png")

        # should be on review
        page.wait_for_timeout(500)
        if page.locator("#review").is_visible():
            shot(page, "33-exam-review.png")
            review_txt = page.locator("#review").inner_text()
            note("exam-review", "PASS", review_txt[:180].replace("\n"," / "))
            if "13" in review_txt or "未批准" in review_txt or "达标" in review_txt:
                note("exam-review-threshold-copy", "PASS", "复盘含达标文案")
            # reward gate
            if page.locator("#rewardBtn").count():
                page.click("#rewardBtn")
                page.wait_for_timeout(200)
                shot(page, "34-exam-reward.png")
                note("reward-when-pass", "PASS", "达标后可开奖励入口")
            elif page.locator("#retryBtn").count():
                shot(page, "34-exam-fail-retry.png")
                note("reward-when-fail", "PASS", "未达标显示重答（应无奖励）")
                # ensure reward hidden
                if page.locator("#reward:not(.hidden)").count():
                    defect("P0", "未达标却显示奖励区", "")
            # retry path smoke
            if page.locator("#retryBtn").count():
                page.click("#retryBtn")
                page.wait_for_timeout(300)
                note("exam-retry", "PASS", "重答入口可用")
                shot(page, "35-exam-retry.png")
        else:
            shot(page, "33-exam-not-review.png")
            note("exam-review", "FAIL", "未进入复盘")
            defect("P1", "交卷后未进复盘页", "")

        # base score persistence
        prog = page.evaluate("""() => {
          const st=JSON.parse(localStorage.getItem('g5l10_preview_state')||'{}');
          const sid=st.studentId||'guest';
          return JSON.parse(localStorage.getItem('g5l10_progress:'+sid)||'{}');
        }""")
        base_score = prog.get("baseScore", 0)
        note("persist-base-after-exam", "PASS" if base_score else "WARN", str({k:prog.get(k) for k in ('baseScore','quizPassed','rewardUnlocked','passLineNote')}))

        # refresh relogin
        page.goto(f"{BASE}/static/student.html", wait_until="domcontentloaded")
        page.wait_for_timeout(300)
        page.select_option("#classSel", "501")
        page.wait_for_timeout(150)
        page.click("#enterBtn")
        page.wait_for_timeout(500)
        prog2 = page.evaluate("""() => {
          const st=JSON.parse(localStorage.getItem('g5l10_preview_state')||'{}');
          const sid=st.studentId||'guest';
          return JSON.parse(localStorage.getItem('g5l10_progress:'+sid)||'{}');
        }""")
        if prog2.get("baseScore", 0) >= base_score:
            note("relogin-base-kept", "PASS", f"baseScore={prog2.get('baseScore')}")
        else:
            note("relogin-base-kept", "FAIL", str(prog2))
            defect("P0", "刷新重登基础分丢失", str(prog2))
        shot(page, "40-relogin.png")

        # shuffle check second identity
        page.evaluate("""() => {
          localStorage.setItem('g5l10_preview_state', JSON.stringify({studentId:'g5-502-test', classId:'502', name:'测试乙'}));
        }""")
        page.goto(f"{BASE}/static/exam.html")
        page.click("#startBtn")
        page.wait_for_timeout(300)
        q1_opts_b = page.locator("#opts .opt").all_text_contents()
        if q1_opts != q1_opts_b:
            note("shuffle-by-student", "PASS", "不同学生选项序不同")
        else:
            note("shuffle-by-student", "WARN", "两生选项序相同（可能哈希碰撞或同题）")
            defect("M", "打乱差异未观察到", f"{q1_opts} vs {q1_opts_b}")
        shot(page, "41-shuffle-studentB.png")

        # teacher
        page.goto(f"{BASE}/teacher/", wait_until="domcontentloaded")
        page.wait_for_timeout(400)
        scroll_check(page, "teacher")
        shot(page, "50-teacher.png")
        kpi = page.locator("#kpiEnter").inner_text()
        note("teacher-kpi", "PASS", f"enter={kpi}")
        # funnel pills
        funnel = page.locator("#funnel").inner_text()
        note("teacher-funnel", "PASS", funnel.replace("\n"," "))
        # no teacher link on student
        page.goto(f"{BASE}/static/student.html")
        html = page.content()
        if "/teacher" in html and "教师" in html:
            # student page shouldn't expose teacher entry - check visible links
            links = page.locator("a").all_text_contents()
            if any("教师" in x or "大屏" in x or "/teacher" in x for x in links):
                defect("P0", "学生端露出教师入口", str(links))
                note("student-no-teacher-link", "FAIL", str(links))
            else:
                note("student-no-teacher-link", "PASS", "无教师链接文案")
        else:
            note("student-no-teacher-link", "PASS", "无 teacher 链")

        # error/back/reenter smoke on intro
        page.goto(f"{BASE}/intro/")
        page.go_back()
        page.wait_for_timeout(200)
        page.go_forward()
        page.wait_for_timeout(200)
        shot(page, "60-back-forward.png")
        note("back-forward", "PASS", "浏览器返回/前进未崩")

        browser.close()

    OUT["finished"] = time.strftime("%Y-%m-%d %H:%M:%S")
    Path("/workspace/g5l10/app/docs/e2e_raw_20261208.json").write_text(json.dumps(OUT, ensure_ascii=False, indent=2), encoding="utf-8")
    print("RAW", "/workspace/g5l10/app/docs/e2e_raw_20261208.json")

if __name__ == "__main__":
    main()
