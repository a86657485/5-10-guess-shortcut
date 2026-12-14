/* 教师全流程测试模式随屏浮窗（仅由服务端在教师本机 IP + ?teacher_test=1 时动态注入，学生端零引用） */
(function () {
  'use strict';
  if (window.__G5L10_TT_MOUNTED__) return;
  window.__G5L10_TT_MOUNTED__ = true;

  var gate = window.__G5L10_TT_GATE__ || '';
  var corners = ['br', 'tr', 'bl', 'tl'];
  var cornerIdx = 0;
  var collapsed = false;
  var showAllAnswers = false;
  var answersById = {};
  var allAnswers = [];
  var stationGuides = {};
  var lastView = { view: 'HUB' };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function minStr(m) {
    if (m == null) return '--:--';
    var h = Math.floor(m / 60), mm = m % 60;
    return (h < 10 ? '0' : '') + h + ':' + (mm < 10 ? '0' : '') + mm;
  }

  var style = document.createElement('style');
  style.textContent = ''
    + '#g5l10TtDock{position:fixed;z-index:9999;width:360px;max-width:92vw;max-height:76vh;display:flex;flex-direction:column;'
    + 'background:#FFFDF7;border:2px solid #D9621C;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,0.24);'
    + 'font-family:"PingFang SC","Microsoft YaHei",sans-serif;font-size:12.5px;color:#241F1A;overflow:hidden}'
    + '#g5l10TtDock.br{right:14px;bottom:14px}#g5l10TtDock.tr{right:14px;top:60px}'
    + '#g5l10TtDock.bl{left:14px;bottom:14px}#g5l10TtDock.tl{left:14px;top:60px}'
    + '#g5l10TtDock.mini{width:auto;max-height:none}'
    + '.tt-bar{background:#D9621C;color:#FFF;padding:7px 10px;display:flex;align-items:center;justify-content:space-between;gap:6px;font-weight:900}'
    + '.tt-bar button{border:1px solid rgba(255,255,255,0.45);background:rgba(255,255,255,0.16);color:#FFF;border-radius:6px;padding:2px 7px;font-size:11.5px;cursor:pointer;font-weight:800}'
    + '.tt-nav{display:flex;flex-wrap:wrap;gap:4px;padding:7px 9px;background:#FAF3E6;border-bottom:1px solid #E5D7C0}'
    + '.tt-nav a,.tt-nav button{padding:3px 7px;border-radius:6px;border:1px solid #D8C7AC;background:#FFF;color:#241F1A;text-decoration:none;font-size:11.5px;font-weight:800;cursor:pointer}'
    + '.tt-nav a:hover,.tt-nav button:hover{border-color:#D9621C;color:#D9621C}'
    + '.tt-body{padding:9px 11px;overflow-y:auto;display:flex;flex-direction:column;gap:8px}'
    + '.tt-ans{background:#E8F7F0;border:1px solid #8AD0B4;border-radius:9px;padding:8px 10px;color:#15533C;line-height:1.45}'
    + '.tt-step{background:#FFF8EC;border:1px solid #ECC796;border-radius:9px;padding:8px 10px;line-height:1.45}';
  document.head.appendChild(style);

  var dock = document.createElement('aside');
  dock.id = 'g5l10TtDock';
  dock.className = 'br';
  dock.setAttribute('aria-label', '教师测试引导浮窗');
  document.body.appendChild(dock);

  function renderDock() {
    var posCls = corners[cornerIdx] + (collapsed ? ' mini' : '');
    dock.className = posCls;
    if (collapsed) {
      dock.innerHTML = '<div class="tt-bar"><span>🧪 测试助手</span>'
        + '<button type="button" id="ttExpandBtn">展开</button></div>';
      document.getElementById('ttExpandBtn').onclick = function () { collapsed = false; renderDock(); };
      return;
    }

    var v = lastView.view || 'HUB';
    var contentHtml = '';
    if (v === 'EXAM') {
      var qid = lastView.qid || '';
      var qa = answersById[qid];
      if (qa) {
        contentHtml += '<div class="tt-ans">'
          + '<div><b>当前第 ' + (lastView.qIndex || '?') + ' 题（' + esc(qa.id) + ' · ' + esc((qa.goalIds || []).join('/')) + '）</b></div>'
          + '<div style="margin-top:4px">标准答案：<b>' + esc(qa.answer || JSON.stringify(qa.accept)) + '</b></div>'
          + '<div style="margin-top:4px;font-size:11.5px;color:#2D4A3E">解析：' + esc(qa.explain) + '</div></div>';
      } else {
        contentHtml += '<div class="tt-step">当前处于考核复盘或加载中，点击下方按钮可展开全卷 20 题答案。</div>';
      }
      contentHtml += '<button type="button" id="ttToggleAllAns" style="padding:5px 9px;border-radius:7px;border:1px solid #D9621C;background:#FFF;color:#D9621C;font-weight:800;cursor:pointer">'
        + (showAllAnswers ? '收起全卷 20 题答案 ▲' : '展开全卷 20 题标准答案 ▼') + '</button>';
      if (showAllAnswers) {
        contentHtml += '<div style="max-height:210px;overflow-y:auto;border:1px solid #E4D7C0;border-radius:8px;padding:6px;background:#FFF">'
          + allAnswers.map(function (x) {
              return '<div style="padding:4px 0;border-bottom:1px solid #F2EAD9;font-size:11.5px">'
                + '<b>' + esc(x.id) + '：</b><span style="color:#1F7A5A">' + esc(x.answer || JSON.stringify(x.accept)) + '</span></div>';
            }).join('') + '</div>';
      }
    } else if (v === 'REWARD') {
      var g = lastView.game || {};
      var targetStr = (g.targetR != null && g.targetC != null) ? ('第 ' + (g.targetR + 1) + ' 行, 第 ' + (g.targetC + 1) + ' 列') : '加载中';
      var rg = stationGuides.reward || {};
      contentHtml += '<div class="tt-ans"><b>当前局盲盒实时坐标：</b>' + targetStr + '<br><b>结课小结答案：</b>一次就能同时按上下和左右排除一大半甚至 3/4 的区域</div>';
      if (rg.steps) contentHtml += '<div class="tt-step"><b>通关指引：</b>' + esc(rg.steps.join(' ')) + '</div>';
    } else {
      var stKey = (v === 'S1' || v === 'S2' || v === 'S3') ? v : 'S1';
      var guide = stationGuides[stKey] || {};
      var sts = lastView.stations || {};
      var secretLine = '';
      if (v === 'S1' && sts.S1 && sts.S1.target != null) secretLine = '本轮 S1 秘密柜号：<b>' + sts.S1.target + '</b>（有序前提选“编号无序”，蓝=已排除，橙=待查）';
      else if (v === 'S2' && sts.S2 && sts.S2.target != null) secretLine = '本轮 S2 云端单号：<b>' + sts.S2.target + '</b>（推杆拉到 1 亿；芯片：取中点→分半[中点>目标查小半/否则查大半]→重复）';
      else if (v === 'S3' && sts.S3 && sts.S3.incidentMin != null) secretLine = '本轮 S3 案发时刻：<b>' + minStr(sts.S3.incidentMin) + '</b>（箱子还在→剪前半段；柜子已空→剪后半段）';
      else secretLine = '当前位于：' + esc(v) + '（点上方快捷按钮可直达任意站点或考核）';
      contentHtml += '<div class="tt-ans">' + secretLine + '</div>';
      if (guide.steps) {
        contentHtml += '<div class="tt-step"><b>' + esc(guide.title || v) + ' 标准操作：</b><ol style="margin:4px 0 0 16px;padding:0">'
          + guide.steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol></div>';
      }
    }

    dock.innerHTML = ''
      + '<div class="tt-bar">'
      + '  <span>🧪 教师测试模式 · 501-99</span>'
      + '  <span style="display:flex;gap:4px">'
      + '    <button type="button" id="ttCornerBtn" title="切换停靠角落">换角</button>'
      + '    <button type="button" id="ttMinBtn">收起</button>'
      + '  </span>'
      + '</div>'
      + '<div class="tt-nav">'
      + '  <a href="/intro/?teacher_test=1&sid=501-99">导入</a>'
      + '  <a href="/static/student.html?teacher_test=1&sid=501-99&jump=HUB">大厅</a>'
      + '  <a href="/static/student.html?teacher_test=1&sid=501-99&jump=S1">S1</a>'
      + '  <a href="/static/student.html?teacher_test=1&sid=501-99&jump=S2">S2</a>'
      + '  <a href="/static/student.html?teacher_test=1&sid=501-99&jump=S3">S3</a>'
      + '  <a href="/static/exam.html?teacher_test=1&sid=501-99&tier=base">基础考</a>'
      + '  <a href="/static/exam.html?teacher_test=1&sid=501-99&tier=challenge">挑战考</a>'
      + '  <a href="/static/reward.html?teacher_test=1&sid=501-99">奖励</a>'
      + '  <button type="button" id="ttResetBtn">重置号</button>'
      + '  <a href="/teacher/test.html">测试页</a>'
      + '  <a href="/teacher">大屏</a>'
      + '</div>'
      + '<div class="tt-body">' + contentHtml + '</div>';

    document.getElementById('ttCornerBtn').onclick = function () { cornerIdx = (cornerIdx + 1) % corners.length; renderDock(); };
    document.getElementById('ttMinBtn').onclick = function () { collapsed = true; renderDock(); };
    document.getElementById('ttResetBtn').onclick = function () {
      fetch('/api/teacher/test_reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
        .then(function () { location.reload(); });
    };
    var togBtn = document.getElementById('ttToggleAllAns');
    if (togBtn) togBtn.onclick = function () { showAllAnswers = !showAllAnswers; renderDock(); };
  }

  window.addEventListener('g5l10:view', function (e) {
    lastView = (e && e.detail) || lastView;
    renderDock();
  });

  fetch('/api/teacher/answers', { headers: { 'X-Teacher-Gate': gate } })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      allAnswers = d.answers || [];
      allAnswers.forEach(function (q) { answersById[q.id] = q; });
      stationGuides = d.stationGuides || {};
      renderDock();
    })
    .catch(function () { renderDock(); });
})();
