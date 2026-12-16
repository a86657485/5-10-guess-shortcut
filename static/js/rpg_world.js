/* 第10号智能驿站大追查 · 60fps 全屏 2D RPG 探索与三章深度交互引擎（严格兼容 Win7 Chrome 109） */
(function () {
  'use strict';

  var STORAGE_KEY = 'g5l10_v2_student';
  var SEEN_STORY_KEY = 'g5l10_v2_story_seen';
  var CW = 1280;
  var CH = 672;

  /* ==================== Global State ==================== */
  var state = {
    roster: [],
    classes: ['501', '502', '503', '504'],
    selectedClass: '501',
    selectedStudentId: '',
    profile: null,
    stations: null,
    view: 'LOGIN',
    undoStack: [],
    storySeen: {},
    modalLockFirstTime: false,
    modalKind: '',
    busy: false,

    // HUB walkable RPG state
    hub: {
      px: 640, py: 530,
      tx: null, ty: null,
      facing: 1,
      walkPhase: 0,
      moving: false,
      pendingTarget: null,
      nearSpot: null,
      hoverSpot: null,
      clickRipple: null,
      xiaomanX: 835,
      xiaomanDir: 1,
      dialog: null // { speaker, role, face, tone, lines, idx, onDone }
    },

    // S1 Laser Locker Hall state
    s1: {
      hoverNum: null,
      aimNum: 50,
      xiaonanX: 640,
      unsortedMode: false,
      chaosMap: [],
      leverHover: false,
      xiaomanRaid: null, // { x, phase, active }
      triadStep: 0,
      triadAns: {},
      obsStep: 0,
      obsAns: {},
      beam: null, // { x1, y1, x2, y2, t, color }
      contrast: null,
      jrpgMode: '', // '' | 'unsorted' | 'triad' | 'observe' | 'contrast'
      jrpgFb: '',
      jrpgFbTone: ''
    },

    // S2 Cloud Warehouse Race + Scale Lever + Chip Runway
    s2: {
      aimNum: 500,
      dragging: false,
      combo: 0,
      scale: 1000,
      visitedScales: [1000],
      scaleAns: '',
      scaleFb: '',
      chipOrder: [],
      gtBranch: '',
      ltBranch: '',
      chipFb: '',
      chipFbTone: '',
      faultSlot: -1,
      lastChipRun: null,
      botAnim: null, // { cases, caseIdx, stepIdx, timer, x, y, crashed, done }
      hoverNotch: -1,
      slashFx: null
    },

    // S3 Sunset CRT Surveillance + 35mm Filmstrip + Scissors
    s3: {
      triadStep: 0,
      triadAns: {},
      triadFb: '',
      scrubMin: 840, // 14:00
      dragging: false,
      pending: null,
      hoverCut: '', // 'left' | 'right' | ''
      shutterFlash: 0,
      fallingStrip: null, // { x, y, w, h, vy, rot, vrot, t, label }
      replayAnim: null, // { frames, idx, timer, message }
      wrapAns: '',
      wrapFb: '',
      caughtTheaterShown: false
    }
  };

  try {
    state.storySeen = JSON.parse(localStorage.getItem(SEEN_STORY_KEY) || '{}') || {};
  } catch (e) {
    state.storySeen = {};
  }

  /* ==================== HUB Interactive Map Hotspots (Pixel-Aligned to map_station_rpg.jpg) ==================== */
  var HUB_SPOTS = [
    { id: 'S1', kind: 'door', x: 392, y: 215, rx: 95, ry: 95, standX: 392, standY: 332, badgeY: 132, label: '① 储物长廊', sub: '1–100 激光墙' },
    { id: 'S2', kind: 'door', x: 710, y: 210, rx: 120, ry: 95, standX: 710, standY: 332, badgeY: 122, label: '② 云端总库', sub: '双轨飙车与芯片' },
    { id: 'S3', kind: 'door', x: 1024, y: 215, rx: 95, ry: 95, standX: 1024, standY: 332, badgeY: 132, label: '③ 监控剪辑室', sub: '12小时胶片追查' },
    { id: 'AXING', kind: 'npc', x: 252, y: 440, rx: 64, ry: 78, standX: 342, standY: 478, label: '阿星（驿站管理员）', sub: '查看空10号柜与彩带' },
    { id: 'XIAOMAN', kind: 'npc', x: 835, y: 425, rx: 68, ry: 72, standX: 745, standY: 455, label: '小慢（顺序扫描机）', sub: '聊聊查快递趣事' },
    { id: 'BOOKSTAND', kind: 'prop', x: 1030, y: 505, rx: 64, ry: 75, standX: 932, standY: 535, badgeY: 410, label: '📖 教材先学栏', sub: '查阅严谨教材原文' },
    { id: 'EXAM', kind: 'prop', x: 205, y: 595, rx: 115, ry: 55, standX: 345, standY: 585, badgeY: 528, label: '📋 分层考核台', sub: '三章通关自动开启' },
    { id: 'REWARD', kind: 'prop', x: 1172, y: 525, rx: 85, ry: 85, standX: 1065, standY: 595, badgeY: 372, label: '🎯 操场声呐寻箱', sub: '基础考核 ≥80% 解锁' }
  ];

  /* ==================== Visual FX Pools ==================== */
  var particles = [];
  var floatTexts = [];
  var ambientDust = [];
  for (var di = 0; di < 26; di++) {
    ambientDust.push({
      x: Math.random() * CW,
      y: Math.random() * CH,
      r: 1.5 + Math.random() * 2.4,
      vx: 6 + Math.random() * 10,
      vy: -3 + Math.random() * 6,
      a: 0.16 + Math.random() * 0.28
    });
  }

  /* ==================== Image Asset Preloader ==================== */
  var IMG_URLS = {
    hubMap: '/static/assets/map_station_rpg.jpg',
    hubFallback: '/static/assets/bg_hub.jpg',
    s1Bg: '/static/assets/bg_axis.jpg',
    s2Bg: '/static/assets/bg_warehouse_rpg.jpg',
    s2Fallback: '/static/assets/story_s2_warehouse.jpg',
    s3Bg: '/static/assets/bg_timeline.jpg',
    xiaonan: '/static/assets/char_xiaonan.png',
    axing: '/static/assets/char_axing.png',
    xiaoman: '/static/assets/char_xiaoman.png',
    camYes: '/static/assets/cam_yes.jpg',
    camNo: '/static/assets/cam_no.jpg',
    camCaught: '/static/assets/cam_caught.jpg',
    poster: '/static/assets/poster_locker.jpg'
  };
  var IMGS = {};
  Object.keys(IMG_URLS).forEach(function (k) {
    var im = new Image();
    im.loaded = false;
    im.failed = false;
    im.onload = function () { im.loaded = true; };
    im.onerror = function () { im.failed = true; };
    im.src = IMG_URLS[k];
    IMGS[k] = im;
  });

  function imgReady(k) {
    return IMGS[k] && IMGS[k].loaded && !IMGS[k].failed && IMGS[k].naturalWidth > 0;
  }

  /* ==================== DOM & Utility Helpers ==================== */
  var canvas = document.getElementById('rpgCanvas');
  var ctx = canvas.getContext('2d');
  var keysDown = {};

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function minToStr(m) {
    var hh = Math.floor(m / 60);
    var mm = m % 60;
    return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
  }
  function announce(msg) {
    var el = $('srAnnouncer');
    if (el) el.textContent = msg;
  }
  function canvasXY(evt) {
    var rect = canvas.getBoundingClientRect();
    return {
      x: (evt.clientX - rect.left) * (CW / Math.max(1, rect.width)),
      y: (evt.clientY - rect.top) * (CH / Math.max(1, rect.height))
    };
  }
  function notifyHostView(extra) {
    var detail = Object.assign({
      view: state.view,
      studentId: state.profile ? state.profile.studentId : '',
      stationPass: state.profile ? state.profile.stationPass : {},
      stations: state.stations || {}
    }, extra || {});
    try {
      window.dispatchEvent(new CustomEvent('g5l10:view', { detail: detail }));
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: 'g5l10_view', detail: detail }, '*');
      }
    } catch (e) {}
  }
  function api(url, opts) {
    var headers = Object.assign({ 'Content-Type': 'application/json' }, (opts && opts.headers) || {});
    if (window.__G5L10_EXTRA_HEADERS__) Object.assign(headers, window.__G5L10_EXTRA_HEADERS__);
    return fetch(url, Object.assign({}, opts || {}, { headers: headers })).then(function (r) {
      return r.json().then(function (j) { return { status: r.status, data: j }; });
    });
  }
  function preserveQuery(path, extra) {
    var out = new URLSearchParams(location.search);
    if (extra) {
      Object.keys(extra).forEach(function (k) {
        if (extra[k] == null) out.delete(k);
        else out.set(k, extra[k]);
      });
    }
    var s = out.toString();
    return path + (s ? ('?' + s) : '');
  }

  /* ==================== Lightweight Retro RPG Synth SFX ==================== */
  var audioCtx = null;
  function getAudio() {
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      if (!audioCtx) audioCtx = new Ctx();
      return audioCtx;
    } catch (e) { return null; }
  }
  function playSfx(kind) {
    var ac = getAudio();
    if (!ac) return;
    try {
      var now = ac.currentTime;
      var osc = ac.createOscillator();
      var g = ac.createGain();
      if (kind === 'laser') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(760, now);
        osc.frequency.exponentialRampToValueAtTime(340, now + 0.14);
        g.gain.setValueAtTime(0.08, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        osc.connect(g); g.connect(ac.destination);
        osc.start(now); osc.stop(now + 0.17);
      } else if (kind === 'snip') {
        osc.type = 'square';
        osc.frequency.setValueAtTime(1180, now);
        osc.frequency.exponentialRampToValueAtTime(520, now + 0.08);
        g.gain.setValueAtTime(0.07, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
        osc.connect(g); g.connect(ac.destination);
        osc.start(now); osc.stop(now + 0.11);
      } else if (kind === 'ok') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(523, now);
        osc.frequency.setValueAtTime(659, now + 0.07);
        osc.frequency.setValueAtTime(784, now + 0.14);
        g.gain.setValueAtTime(0.08, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        osc.connect(g); g.connect(ac.destination);
        osc.start(now); osc.stop(now + 0.29);
      } else if (kind === 'err') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(135, now + 0.2);
        g.gain.setValueAtTime(0.08, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        osc.connect(g); g.connect(ac.destination);
        osc.start(now); osc.stop(now + 0.23);
      } else {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(580, now);
        osc.frequency.exponentialRampToValueAtTime(720, now + 0.06);
        g.gain.setValueAtTime(0.05, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
        osc.connect(g); g.connect(ac.destination);
        osc.start(now); osc.stop(now + 0.09);
      }
    } catch (e) {}
  }

  /* ==================== Particle & Floating Popup Spawners ==================== */
  function spawnBurst(x, y, color, count) {
    var n = count || 16;
    for (var i = 0; i < n; i++) {
      var ang = (Math.PI * 2 * i / n) + (Math.random() * 0.4);
      var spd = 70 + Math.random() * 190;
      particles.push({
        x: x, y: y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 45,
        r: 2.5 + Math.random() * 3.8,
        color: color || '#F5A345',
        life: 0.55 + Math.random() * 0.35,
        maxLife: 0.9
      });
    }
  }
  function spawnSmoke(x, y, count) {
    for (var i = 0; i < (count || 4); i++) {
      particles.push({
        x: x + (Math.random() - 0.5) * 20,
        y: y + (Math.random() - 0.5) * 10,
        vx: (Math.random() - 0.5) * 28,
        vy: -32 - Math.random() * 35,
        r: 7 + Math.random() * 8,
        color: '#E5ECF2',
        life: 0.75 + Math.random() * 0.35,
        maxLife: 1.1,
        smoke: true
      });
    }
  }
  function spawnFloat(x, y, text, color) {
    floatTexts.push({
      x: x, y: y,
      text: text,
      color: color || '#FFE28A',
      life: 1.45,
      maxLife: 1.45
    });
  }

  /* ==================== Accessible Modals & Celebration ==================== */
  function stopAnyModalVideo() {
    var v = $('modalBody') && $('modalBody').querySelector('video');
    if (v) { try { v.pause(); } catch (e) {} }
  }
  function openModal(title, htmlContent, opts) {
    var lockFirst = !!(opts && opts.lockFirst);
    var kind = (opts && opts.kind) || '';
    state.modalLockFirstTime = lockFirst;
    state.modalKind = kind;
    $('modalTitle').textContent = title;
    $('modalBody').innerHTML = htmlContent;
    var card = $('modalCard');
    card.classList.remove('theater', 'textbook', 'coach-err', 'shop');
    if (kind === 'theater') card.classList.add('theater');
    if (kind === 'textbook') card.classList.add('textbook');
    if (kind === 'coach-err') card.classList.add('coach-err');
    if (kind === 'shop') card.classList.add('shop');
    $('modalCloseBtn').style.display = lockFirst ? 'none' : 'inline-flex';
    $('modalOverlay').classList.add('show');
    if (!lockFirst) $('modalCloseBtn').focus();
  }
  function closeModal() {
    if (state.modalLockFirstTime) return;
    stopAnyModalVideo();
    $('modalOverlay').classList.remove('show');
    $('modalCard').classList.remove('theater', 'textbook', 'coach-err', 'shop');
    state.modalKind = '';
  }
  $('modalCloseBtn').onclick = closeModal;

  /* Prominent Center-Top Progress Spotlight (High-Visibility Next-Step Prompt) */
  var spotlightTimer = null;
  function hideProgressSpotlight() {
    if (spotlightTimer) { clearTimeout(spotlightTimer); spotlightTimer = null; }
    var el = $('progressSpotlight');
    if (el) { el.classList.remove('show', 'warn', 'ok'); el.innerHTML = ''; }
  }
  function showProgressSpotlight(opts) {
    var el = $('progressSpotlight');
    if (!el || !opts) return;
    if (spotlightTimer) { clearTimeout(spotlightTimer); spotlightTimer = null; }
    el.classList.remove('warn', 'ok');
    if (opts.tone === 'warn') el.classList.add('warn');
    if (opts.tone === 'ok') el.classList.add('ok');
    var face = opts.face || '/static/assets/bust_xiaonan.png';
    var ctaHtml = opts.ctaLabel
      ? '<button type="button" class="btn primary focus-ring" id="psCtaBtn" style="min-height:32px;padding:0 12px;font-size:12.5px">' + esc(opts.ctaLabel) + '</button>'
      : '';
    el.innerHTML = ''
      + '<img src="' + face + '" alt="提示角色">'
      + '<div class="ps-body">'
      + '  <div class="ps-tag">' + esc(opts.tag || '📣 重要进度提示') + '</div>'
      + '  <div class="ps-title">' + esc(opts.title || '') + '</div>'
      + '  <div class="ps-text">' + esc(opts.text || '') + '</div>'
      + '</div>'
      + '<div class="ps-actions">'
      +    ctaHtml
      + '  <button type="button" class="btn dark" id="psCloseBtn" style="min-height:28px;padding:0 10px;font-size:11.5px">知道了</button>'
      + '</div>';
    el.classList.add('show');
    $('psCloseBtn').onclick = hideProgressSpotlight;
    if ($('psCtaBtn') && opts.onCta) {
      $('psCtaBtn').onclick = function () { hideProgressSpotlight(); opts.onCta(); };
    }
    if (opts.autoMs && opts.autoMs > 0) {
      spotlightTimer = setTimeout(hideProgressSpotlight, opts.autoMs);
    }
  }

  /* 3-Part Scientific Error Coaching Modal (Scene Consequence + Knowledge Explanation + Correction Guide) */
  function showErrorCoachModal(cfg) {
    playSfx('err');
    var face = (cfg && cfg.face) || '/static/assets/bust_xiaonan.png';
    var speaker = (cfg && cfg.speaker) || '小南 · 错因原理讲堂';
    var html = ''
      + '<div class="story-dialog" style="margin-top:0;margin-bottom:10px;border-color:#FECACA">'
      + '  <img class="story-portrait" src="' + face + '" alt="' + esc(speaker) + '">'
      + '  <div>'
      + '    <div style="font-size:12.5px;font-weight:900;color:#B91C1C">' + esc(speaker) + '</div>'
      + '    <p class="story-text" style="font-size:14px">' + esc(cfg.summary || '刚才这步操作触发了异常，我们先一起看懂背后原理再修正！') + '</p>'
      + '  </div>'
      + '</div>'
      + '<div class="coach-sec what"><h3>📍 刚才发生了什么</h3><p>' + esc(cfg.what || '') + '</p></div>'
      + '<div class="coach-sec why"><h3>📖 背后学科原理（教材知识点）</h3><p>' + esc(cfg.why || '') + '</p></div>'
      + '<div class="coach-sec fix"><h3>👉 下一步修正指引</h3><p>' + esc(cfg.fix || '') + '</p></div>'
      + '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px">'
      + '  <button type="button" class="btn ghost" id="coachLearnBtn">📖 查阅教材先学卡</button>'
      + '  <button type="button" class="btn primary focus-ring" id="coachFixBtn">' + esc(cfg.btnLabel || '明白原理，去修正 →') + '</button>'
      + '</div>';
    openModal(cfg.title || '⚠️ 操作诊断与知识讲解', html, { lockFirst: false, kind: 'coach-err' });
    $('coachLearnBtn').onclick = function () { showLearnCard(state.view); };
    $('coachFixBtn').onclick = function () {
      closeModal();
      if (typeof cfg.onFix === 'function') cfg.onFix();
    };
  }

  function showCelebrate(icon, title, desc, btnLabel, onContinue, coinAward) {
    playSfx('ok');
    $('fxIcon').textContent = icon || '🎉';
    $('fxTitle').textContent = title;
    $('fxDesc').textContent = desc;
    var pill = $('fxCoinPill');
    var curCoins = (state.profile && state.profile.coins) || 0;
    if (pill) {
      if (coinAward && coinAward > 0) {
        pill.textContent = '🪙 通关奖励 +' + coinAward + ' 金币！当前共 ' + curCoins + ' 🪙（可兑换装备/装扮）';
        pill.classList.remove('hidden');
      } else {
        pill.textContent = '🪙 当前背包金币：' + curCoins + ' 🪙（可前往装扮屋换装）';
        pill.classList.remove('hidden');
      }
    }
    var btn = $('fxContinueBtn');
    btn.textContent = btnLabel || '继续冒险 →';
    btn.onclick = function () {
      $('fxOverlay').classList.remove('show');
      if (onContinue) onContinue();
    };
    var shopBtn = $('fxShopBtn');
    if (shopBtn) {
      shopBtn.onclick = function () {
        $('fxOverlay').classList.remove('show');
        showShopModal();
      };
    }
    $('fxOverlay').classList.add('show');
    var colors = ['#D9621C', '#F28C28', '#FACC15', '#345982', '#1F7A5A', '#EC4899'];
    for (var i = 0; i < 24; i++) {
      var p = document.createElement('div');
      p.className = 'confetti-piece';
      p.style.left = (4 + Math.random() * 92) + '%';
      p.style.background = colors[i % colors.length];
      p.style.animationDelay = (Math.random() * 0.36) + 's';
      document.body.appendChild(p);
      (function (node) {
        setTimeout(function () { if (node.parentNode) node.parentNode.removeChild(node); }, 2050);
      })(p);
    }
  }

  /* ==================== Coin Equipment & Cosmetic Shop Modal ==================== */
  function getEquipped() {
    return (state.profile && state.profile.equipped) || {};
  }

  function showShopModal(feedbackMsg, feedbackTone) {
    if (!state.profile) return;
    var coins = state.profile.coins || 0;
    var owned = state.profile.ownedItems || [];
    var eq = getEquipped();
    var catalog = state.profile.shopCatalog || [];

    var cardsHtml = catalog.map(function (it) {
      var isOwned = owned.indexOf(it.id) >= 0;
      var isEq = eq[it.slot] === it.id;
      var canAfford = coins >= it.price;
      var actionHtml = '';
      if (isEq) {
        actionHtml = '<button type="button" class="btn ghost" data-unequip="' + esc(it.slot) + '" style="min-height:30px;padding:0 10px;font-size:12px">卸下</button>';
      } else if (isOwned) {
        actionHtml = '<button type="button" class="btn green" data-equip-slot="' + esc(it.slot) + '" data-equip-id="' + esc(it.id) + '" style="min-height:30px;padding:0 11px;font-size:12px">✨ 立即穿戴</button>';
      } else if (canAfford) {
        actionHtml = '<button type="button" class="btn primary focus-ring" data-buy="' + esc(it.id) + '" style="min-height:30px;padding:0 11px;font-size:12px">🪙 ' + it.price + ' 兑换</button>';
      } else {
        actionHtml = '<button type="button" class="btn ghost" disabled style="min-height:30px;padding:0 10px;font-size:11.5px">差 ' + (it.price - coins) + ' 🪙</button>';
      }
      return '<div class="shop-item' + (isEq ? ' equipped' : '') + '">'
        + '  <div class="shop-item-top">'
        + '    <span class="shop-icon" style="border-color:' + esc(it.accent || '#F3C77C') + '">' + esc(it.icon) + '</span>'
        + '    <span class="shop-slot">' + esc(it.slotLabel) + (isEq ? ' · ✅穿戴中' : '') + '</span>'
        + '  </div>'
        + '  <div class="shop-name">' + esc(it.name) + '</div>'
        + '  <div class="shop-desc">' + esc(it.desc) + '</div>'
        + '  <div class="shop-foot">'
        + '    <span style="font-size:12.5px;font-weight:900;color:#B45309">' + (isOwned ? '已拥有' : ('🪙 ' + it.price + ' 金币')) + '</span>'
        +      actionHtml
        + '  </div>'
        + '</div>';
    }).join('');

    var fbHtml = feedbackMsg
      ? '<div class="fb-banner ' + (feedbackTone || 'ok') + '" style="margin-bottom:10px">' + esc(feedbackMsg) + '</div>'
      : '';

    var html = ''
      + '<div class="shop-head-bar">'
      + '  <div>'
      + '    <div style="font-size:16px;font-weight:900;color:#FDE047">🪙 当前可用金币：' + coins + ' 枚</div>'
      + '    <div style="font-size:11.5px;color:#E7D5B8;margin-top:2px">赚币途径：过①章+60 · 过②章+80 · 过③章+100 · 考核达标+100 · 声呐首胜+60（与测评成绩独立）</div>'
      + '  </div>'
      + '  <span style="font-size:12px;font-weight:800;color:#87F0C5">兑换后实时穿戴在 2D 小南与工具上！</span>'
      + '</div>'
      + fbHtml
      + '<div class="shop-grid">' + cardsHtml + '</div>';

    openModal('🛍 驿站装备与装扮屋', html, { lockFirst: false, kind: 'shop' });

    Array.prototype.forEach.call($('modalBody').querySelectorAll('[data-buy]'), function (btn) {
      btn.onclick = function () {
        var itemId = this.getAttribute('data-buy');
        api('/api/shop/buy', {
          method: 'POST',
          body: JSON.stringify({ studentId: state.profile.studentId, itemId: itemId })
        }).then(function (r) {
          if (r.status !== 200) return;
          if (r.data.profile) state.profile = r.data.profile;
          syncHud();
          if (r.data.ok) {
            playSfx('ok');
            spawnBurst(state.hub.px, state.hub.py - 60, '#FACC15', 26);
            showShopModal(r.data.message, 'ok');
          } else {
            playSfx('err');
            showShopModal(r.data.message, 'warn');
          }
        });
      };
    });
    Array.prototype.forEach.call($('modalBody').querySelectorAll('[data-equip-id]'), function (btn) {
      btn.onclick = function () {
        var sl = this.getAttribute('data-equip-slot');
        var id = this.getAttribute('data-equip-id');
        api('/api/shop/equip', {
          method: 'POST',
          body: JSON.stringify({ studentId: state.profile.studentId, slot: sl, itemId: id })
        }).then(function (r) {
          if (r.status !== 200) return;
          if (r.data.profile) state.profile = r.data.profile;
          syncHud();
          playSfx('ok');
          showShopModal(r.data.message, 'ok');
        });
      };
    });
    Array.prototype.forEach.call($('modalBody').querySelectorAll('[data-unequip]'), function (btn) {
      btn.onclick = function () {
        var sl = this.getAttribute('data-unequip');
        api('/api/shop/equip', {
          method: 'POST',
          body: JSON.stringify({ studentId: state.profile.studentId, slot: sl, itemId: '' })
        }).then(function (r) {
          if (r.status !== 200) return;
          if (r.data.profile) state.profile = r.data.profile;
          syncHud();
          playSfx('click');
          showShopModal(r.data.message, 'warn');
        });
      };
    });
  }

  /* ==================== Immersive Storyboard Theater ==================== */
  var STORY_THEATERS = {
    HUB: {
      title: '序幕 · 第 10 号智能驿站紧急失窃案',
      cta: '进入 2D 驿站大厅，开始追查 →',
      allowVideo: true,
      frames: [
        {
          scene: '/static/assets/story_hub_crisis.jpg',
          tag: '序幕 1/4 · 放学后的突发警报',
          who: '阿星', role: '驿站管理员', portrait: '/static/assets/bust_axing.png', tone: 'blue',
          text: '糟了！明天校园科技节要展示的神秘盲盒就寄存在 10 号柜里。我刚放学来取，柜门竟大开着，箱子没了，地上只剩一条彩带！'
        },
        {
          scene: '/static/assets/scene_empty_shelf.jpg',
          tag: '序幕 2/4 · 三条关键线索',
          who: '小南', role: '驿站小工程师', portrait: '/static/assets/bust_xiaonan.png', tone: 'orange',
          text: '门口日志显示今天有人误开了 10 号柜。我们要连闯三处现场：先在储物长廊取回执卡，再进云端总库查时段，最后剪监控抓现行！'
        },
        {
          scene: '/static/assets/story_s1_battery.jpg',
          tag: '序幕 3/4 · 电量与时间双告急',
          who: '阿星', role: '驿站管理员', portrait: '/static/assets/bust_axing.png', tone: 'blue',
          text: '偏偏今晚电路检修：百格墙只剩 7 格电，云端总库堆了 1000 条单号，监控录像足足 12 小时……从头挨个查根本来不及！'
        },
        {
          scene: '/static/assets/map_station_rpg.jpg',
          tag: '序幕 4/4 · 摆在你面前的难题',
          who: '小南', role: '驿站小工程师', portrait: '/static/assets/bust_xiaonan.png', tone: 'orange',
          text: '马上进入驿站大厅！你可以用方向键 / WASD 或直接点击地面操作我四处走动，和大家聊聊，再依次推开三扇大门破解捷径！',
          question: '🔍 情景问题：面对 100 个柜子、1000 条记录和 12 小时监控，为什么“从头挨个找”肯定行不通？怎样才能在极少步数内锁定目标？'
        }
      ]
    },
    S1: {
      title: '第一章 · 百格储物长廊电量告急',
      cta: '拿起激光脉冲器，开始破锁 →',
      frames: [
        {
          scene: '/static/assets/story_s1_battery.jpg',
          tag: '第一章 1/3 · 电表红灯狂闪',
          who: '阿星', role: '驿站管理员', portrait: '/static/assets/bust_axing.png', tone: 'blue',
          text: '盲盒单号回执卡就锁在这面 1～100 号储物墙里！可备用电池只剩最后 7 格电，最多只能发射 7 次探测脉冲！'
        },
        {
          scene: '/static/assets/story_s1_battery.jpg',
          tag: '第一章 2/3 · 编号按顺序排好',
          who: '小南', role: '驿站小工程师', portrait: '/static/assets/bust_xiaonan.png', tone: 'orange',
          text: '别从 1 号挨个试！柜号从 1 到 100 按顺序排列，每次发射激光脉冲都会告诉你猜的号比目标“大了”还是“小了”。'
        },
        {
          scene: '/static/assets/bg_axis.jpg',
          tag: '第一章 3/3 · 亲手发射折半脉冲',
          who: '小南', role: '驿站小工程师', portrait: '/static/assets/bust_xiaonan.png', tone: 'orange',
          text: '直接点击发光的橙色柜门即可发射激光脉冲！你也可以先故意打一个靠边的柜子，看看排除格数和切正中差多少！',
          question: '🔍 情景问题：100 个有序柜子只剩 7 次脉冲，第一枪打向哪里，才能无论提示“大了”还是“小了”都稳稳灭掉最多柜子？如果柜号乱了呢？'
        }
      ]
    },
    S2: {
      title: '第二章 · 云端物流总库千单堵车',
      cta: '踏上磁浮滑板，迎战小慢 →',
      frames: [
        {
          scene: '/static/assets/story_s2_warehouse.jpg',
          tag: '第二章 1/3 · 老机器小慢累冒烟了',
          who: '阿星', role: '驿站管理员', portrait: '/static/assets/bust_axing.png', tone: 'blue',
          text: '回执密码到手！但云端总库今天排了 1～1000 号记录，老式顺序扫描机「小慢」从第 1 条逐一核对，才刚起步头顶就已经冒白烟了！'
        },
        {
          scene: '/static/assets/story_s2_warehouse.jpg',
          tag: '第二章 2/3 · 规模放大到 1 亿条会怎样？',
          who: '小慢', role: '顺序扫描老机器', portrait: '/static/assets/bust_xiaoman.png', tone: 'blue',
          text: '呼哧……呼哧……1000 条我最多翻 1000 次！要是双十一涨到 1 万条、100 万条甚至 1 亿条，我连翻 3 年也查不完呀……'
        },
        {
          scene: '/static/assets/bg_warehouse_rpg.jpg',
          tag: '第二章 3/3 · 双轨飙车并装配三步芯片',
          who: '小南', role: '驿站小工程师', portrait: '/static/assets/bust_xiaonan.png', tone: 'orange',
          text: '我们先在双轨赛道上用折半滑板飙赢小慢，再拉满 1 亿规模推杆，最后亲手装配三步算法芯片，让小折在测试跑道上通电实战！',
          question: '🔍 情景问题：范围扩大到 1000 甚至 1 亿，二分法只需要多花几步？怎样把二分法写成机器也能严格执行的三步算法？'
        }
      ]
    },
    S3: {
      title: '第三章 · 夕阳监控剪辑室 12 小时困局',
      cta: '拿起银色剪刀，进入剪辑室 →',
      frames: [
        {
          scene: '/static/assets/story_s3_monitor.jpg',
          tag: '第三章 1/3 · 锁定 12 小时录像带',
          who: '阿星', role: '驿站管理员', portrait: '/static/assets/bust_axing.png', tone: 'blue',
          text: '总库芯片查到了关键线索：10 号柜的异常开柜，就发生在今天 08:00 到 20:00 之间！整整 12 小时监控胶片都在眼前！'
        },
        {
          scene: '/static/assets/story_s3_monitor.jpg',
          tag: '第三章 2/3 · 没有大小提示，只剩 6 格电',
          who: '小南', role: '驿站小工程师', portrait: '/static/assets/bust_xiaonan.png', tone: 'orange',
          text: '监控机备用电池只剩 6 格电，最多定格 6 次画面！而且没有数字大小提示，我们只能看画面里盲盒「还在柜里」还是「已空了」。'
        },
        {
          scene: '/static/assets/story_s3_monitor.jpg',
          tag: '第三章 3/3 · 定格画面、亲手落剪',
          who: '阿星', role: '驿站管理员', portrait: '/static/assets/bust_axing.png', tone: 'blue',
          text: '先帮剪辑机确认监控三要素，再拖动播放头定格画面，最后挥动胶片上方的银色剪刀，把不可能出事的那半卷录像剪掉！',
          question: '🔍 情景问题：定格某一时刻，若看到盲盒“还在”或“已空”，分别说明错拿发生在之前还是之后？应当剪掉哪一半胶片？'
        }
      ]
    },
    S3_CAUGHT: {
      title: '🎬 破案大揭秘 · 抓到错抱盲盒的家伙啦！',
      cta: '回到剪辑室盖章结案 →',
      frames: [
        {
          scene: '/static/assets/cam_caught.jpg',
          tag: '破案瞬间 1/2 · 监控高清定格',
          who: '阿星', role: '驿站管理员', portrait: '/static/assets/bust_axing.png', tone: 'blue',
          text: '快看定格画面！！抱着 10 号盲盒悄悄溜走的竟然不是小偷，而是迷糊老机器「小慢」——它误以为这是要送往操场科技节展台的普通快递！'
        },
        {
          scene: '/static/assets/cam_caught.jpg',
          tag: '破案瞬间 2/2 · 终极彩蛋指向迷雾操场',
          who: '小慢', role: '迷糊老机器', portrait: '/static/assets/bust_xiaoman.png', tone: 'blue',
          text: '对不起呀！刚才操场起了大雾，我把箱子放在 10×10 操场网格里忘记记位置了……完成驿站分层考核后，就能带上声呐雷达帮我找回它！',
          question: '🎉 太棒了！你只用几刀就查清了 12 小时录像！现在完成结案一问，就能开启分层考核并解锁《迷雾校园声呐寻箱》！'
        }
      ]
    }
  };

  function showStory(key, forceReplay, onDone) {
    var theater = STORY_THEATERS[key] || STORY_THEATERS.HUB;
    var frames = theater.frames;
    var alreadySeen = !!state.storySeen[key];
    var isTestUser = !!(state.profile && state.profile.isTest);
    var canCloseNow = !!(forceReplay || alreadySeen || isTestUser);
    var idx = 0;
    var videoMode = false;

    function finishStory() {
      state.storySeen[key] = true;
      try { localStorage.setItem(SEEN_STORY_KEY, JSON.stringify(state.storySeen)); } catch (e) {}
      state.modalLockFirstTime = false;
      closeModal();
      if (typeof onDone === 'function') onDone();
    }

    function renderStep() {
      var cur = frames[idx];
      var isLast = idx >= frames.length - 1;
      var dotsHtml = frames.map(function (_, i) {
        return '<span class="story-dot' + (i <= idx ? ' on' : '') + '"></span>';
      }).join('');
      var stageInner = '';
      if (videoMode && theater.allowVideo) {
        stageInner = '<video class="story-vid" controls muted playsinline preload="metadata" poster="' + cur.scene + '">'
          + '<source src="/intro/%E7%AC%AC10%E8%AF%BE%E5%AF%BC%E5%85%A5%E7%89%87_%E5%90%88%E6%88%90%E7%89%88_v1.mp4" type="video/mp4">'
          + '</video>';
      } else {
        stageInner = '<img class="story-img" src="' + cur.scene + '" alt="' + esc(cur.tag) + '">';
      }
      var vidBtn = theater.allowVideo
        ? '<button type="button" class="story-vid-btn" id="storyVidToggle">' + (videoMode ? '🖼 切回剧情分镜' : '🎬 播放导入视频（静音）') + '</button>'
        : '';
      var qHtml = cur.question ? ('<div class="story-question">' + esc(cur.question) + '</div>') : '';
      var html = ''
        + '<div class="story-stage">' + stageInner
        + '  <span class="story-scene-pill">' + esc(cur.tag) + '</span>' + vidBtn
        + '  <div class="story-dots">' + dotsHtml + '</div>'
        + '</div>'
        + '<div class="story-dialog">'
        + '  <img class="story-portrait ' + (cur.tone === 'blue' ? 'blue' : '') + '" src="' + cur.portrait + '" alt="' + esc(cur.who) + '">'
        + '  <div>'
        + '    <div style="font-size:12px;font-weight:900;color:' + (cur.tone === 'blue' ? '#2F557F' : '#D9621C') + '">' + esc(cur.who) + ' · ' + esc(cur.role) + '</div>'
        + '    <p class="story-text">' + esc(cur.text) + '</p>'
        + '  </div>'
        + '</div>'
        + qHtml
        + '<div class="story-foot">'
        + '  <div style="display:flex;gap:8px;align-items:center">'
        +      (idx > 0 ? '<button type="button" class="btn ghost" id="storyPrevBtn">← 上一幕</button>' : '<span style="font-size:12px;color:#52657A;font-weight:700">第 ' + (idx + 1) + ' / ' + frames.length + ' 幕</span>')
        +      (canCloseNow ? '<button type="button" class="btn ghost" id="storySkipBtn">直接关闭</button>' : '')
        + '  </div>'
        + '  <button type="button" class="btn primary focus-ring" id="storyNextBtn">' + (isLast ? esc(theater.cta) : '下一幕 →') + '</button>'
        + '</div>';
      openModal(theater.title, html, { lockFirst: !canCloseNow, kind: 'theater' });
      var vt = $('storyVidToggle');
      if (vt) vt.onclick = function () { stopAnyModalVideo(); videoMode = !videoMode; renderStep(); };
      var pb = $('storyPrevBtn');
      if (pb) pb.onclick = function () { stopAnyModalVideo(); videoMode = false; idx = Math.max(0, idx - 1); renderStep(); };
      var sb = $('storySkipBtn');
      if (sb) sb.onclick = function () { finishStory(); };
      $('storyNextBtn').onclick = function () {
        if (isLast) finishStory();
        else { stopAnyModalVideo(); videoMode = false; idx += 1; playSfx('click'); renderStep(); }
      };
    }
    renderStep();
  }

  /* ==================== Rigorous Scientific Textbook Learn Cards ==================== */
  var LEARN_CARDS = {
    HUB: {
      tab: '总览 · p.59',
      title: '教材原文与学习目标 · 第 10 课《猜数游戏有捷径》',
      img: '/static/assets/tb_obj_p59.jpg',
      caption: '浙教版《信息科技》五年级上册 · 第 59 页 原文（纯学生版裁图）',
      sections: [
        {
          h: '一、本课学习目标（教材原文）',
          list: [
            '通过猜数游戏，初步了解二分法。',
            '通过体验用二分法猜数，加深对二分法的理解，并能迁移应用。'
          ]
        },
        {
          h: '二、核心科学概念',
          text: '二分法（又称折半查找）是一种针对有序数据序列的高效查找算法：每次选取当前待查范围的中间元素与目标比较，依据比较结果排除不可能包含目标的一半范围，直至命中目标。'
        },
        {
          h: '三、本课探究任务结构',
          list: [
            '第一章（储物长廊）：在 1～100 有序序列中体验二分法，理解有序前提与查找三要素。',
            '第二章（云端总库）：分析规模扩大时的查找次数变化，规范描述二分法三步算法。',
            '第三章（监控剪辑）：将二分法迁移到 08:00～20:00 连续时间轴的查找问题。'
          ]
        }
      ]
    },
    S1: {
      tab: '第一章 · p.60',
      title: '教材先学卡 · 二分法的概念与适用前提（第 60 页）',
      img: '/static/assets/tb_s1_p60.jpg',
      caption: '浙教版《信息科技》五年级上册 · 第 60 页 二分法概念与猜数过程图示',
      sections: [
        {
          h: '一、二分法的定义（教材原文）',
          text: '二分法是指将查找的范围每次缩小一半，直至找到满足条件的数的方法。'
        },
        {
          h: '二、适用前提与查找三要素',
          list: [
            '适用前提（必要条件）：待查找数据必须按一定顺序排列（有序性）；若序列无序，则无法根据单次比较结果排除半数元素。',
            '查找对象：需要定位的目标元素（如目标数字或目标快递柜编号）。',
            '有序范围：按序排列的数据区间（如 1～100 的整数序列）。',
            '判断条件：将所选中间位置的值与目标值比较后得到的反馈（大于、小于或等于）。'
          ]
        },
        {
          h: '三、教材图示语义说明',
          text: '教材示意图以蓝色线段表示已经排除的范围，以橙色线段表示当前剩余的待查范围；每次取待查范围中点探测后，有效查找区间缩小约一半，查找概率相应提高。'
        }
      ]
    },
    S2: {
      tab: '第二章 · p.61',
      title: '教材先学卡 · 二分法效率与三步算法描述（第 61 页）',
      img: '/static/assets/tb_s2_p61.jpg',
      caption: '浙教版《信息科技》五年级上册 · 第 61 页 规模对比与算法步骤原文',
      sections: [
        {
          h: '一、数据规模与最坏查找次数对比',
          list: [
            '1 ～ 100：顺序查找最多 100 次；二分法最多 7 次。',
            '1 ～ 1 000：顺序查找最多 1 000 次；二分法最多 10 次。',
            '1 ～ 10 000：顺序查找最多 10 000 次；二分法最多 14 次。',
            '1 ～ 1 000 000：顺序查找最多 1 000 000 次；二分法最多 20 次。',
            '结论：数据规模越大，二分法相较顺序查找的效率优势越显著。'
          ]
        },
        {
          h: '二、二分法猜数算法的规范描述（教材原文）',
          ordered: [
            '每次取中间位置的数与目标数进行比较，如果相等，说明查找成功；',
            '如果不相等，则以该中间位置为界将当前范围分成两半：如果中间位置的数大于目标数，则在数值较小的一半中继续查找；否则，在数值较大的一半中继续查找；',
            '重复以上两个步骤，直至找到满足条件的数。'
          ]
        }
      ]
    },
    S3: {
      tab: '第三章 · p.61',
      title: '教材先学卡 · 二分法解决生活问题（第 61 页）',
      img: '/static/assets/tb_s3_p61.jpg',
      caption: '浙教版《信息科技》五年级上册 · 第 61 页 学习活动 3 原文',
      sections: [
        {
          h: '一、生活问题的抽象建模（以监控录像检索为例）',
          list: [
            '查找对象：快件状态由「存在」变为「不存在」的具体发生时刻。',
            '有序范围：按时间先后顺序连续排列的监控时间区间（08:00～20:00）。',
            '判断条件：查看当前区间中点时刻的监控画面中快件是否仍在柜内。'
          ]
        },
        {
          h: '二、区间折半排除逻辑',
          list: [
            '若中点时刻快件仍在柜中，说明错拿事件必然发生在该时刻之后，可排除前半段区间；',
            '若中点时刻快件已不在柜中，说明错拿事件必然发生在该时刻之前，可排除后半段区间；',
            '重复选取剩余时间区间的中点查看，即可在极少次数内将 12 小时录像精准收敛至案发时刻。'
          ]
        }
      ]
    }
  };

  function showLearnCard(stKey) {
    var key = LEARN_CARDS[stKey] ? stKey : (LEARN_CARDS[state.view] ? state.view : 'HUB');
    var c = LEARN_CARDS[key];
    var tabsHtml = ['HUB', 'S1', 'S2', 'S3'].map(function (k) {
      var active = k === key ? 'background:#2F557F;color:#FFF;border-color:#2F557F;' : 'background:#EEF4FA;color:#2F557F;border-color:#C8D7E8;';
      return '<button type="button" data-tbk="' + k + '" style="padding:5px 11px;border-radius:999px;border:1.5px solid;font-size:12px;font-weight:800;' + active + '">' + esc(LEARN_CARDS[k].tab) + '</button>';
    }).join('');
    var secHtml = c.sections.map(function (s) {
      var inner = '';
      if (s.text) inner = '<p>' + esc(s.text) + '</p>';
      else if (s.ordered) inner = '<ol>' + s.ordered.map(function (li) { return '<li>' + esc(li) + '</li>'; }).join('') + '</ol>';
      else if (s.list) inner = '<ul>' + s.list.map(function (li) { return '<li>' + esc(li) + '</li>'; }).join('') + '</ul>';
      return '<div class="tb-sci-box"><h3>' + esc(s.h) + '</h3>' + inner + '</div>';
    }).join('');

    var html = ''
      + '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">' + tabsHtml + '</div>'
      + '<div class="tb-layout">'
      + '  <div class="tb-page-frame">'
      + '    <img src="' + c.img + '" alt="' + esc(c.caption) + '">'
      + '    <div class="tb-caption">' + esc(c.caption) + '</div>'
      + '  </div>'
      + '  <div>' + secHtml + '</div>'
      + '</div>';
    openModal(c.title, html, { lockFirst: false, kind: 'textbook' });
    Array.prototype.forEach.call($('modalBody').querySelectorAll('[data-tbk]'), function (btn) {
      btn.onclick = function () { showLearnCard(this.getAttribute('data-tbk')); };
    });
  }

  /* ==================== HUD Sync & View Switching ==================== */
  function isStationUnlocked(st) {
    if (!state.profile) return false;
    if (state.profile.isTest) return true;
    var sp = state.profile.stationPass || {};
    if (st === 'S1') return true;
    if (st === 'S2') return !!sp.S1;
    if (st === 'S3') return !!sp.S2;
    if (st === 'EXAM') return !!state.profile.examUnlocked;
    if (st === 'REWARD') return !!state.profile.rewardUnlocked;
    return true;
  }

  function nextRecommendedSpotId() {
    if (!state.profile) return 'S1';
    var sp = state.profile.stationPass || {};
    if (!sp.S1) return 'S1';
    if (!sp.S2) return 'S2';
    if (!sp.S3) return 'S3';
    if (!state.profile.rewardUnlocked) return 'EXAM';
    return 'REWARD';
  }

  function syncHud() {
    var logged = !!state.profile;
    $('navPills').classList.toggle('hidden', !logged);
    $('whoChip').classList.toggle('hidden', !logged);
    $('starChip').classList.toggle('hidden', !logged);
    if ($('coinChip')) $('coinChip').classList.toggle('hidden', !logged);
    if ($('shopBtn')) $('shopBtn').classList.toggle('hidden', !logged);
    $('learnBtn').classList.toggle('hidden', !logged);
    $('undoBtn').classList.toggle('hidden', !logged || state.view === 'HUB' || state.view === 'LOGIN');
    $('hintBtn').classList.toggle('hidden', !logged);
    $('switchUserBtn').classList.toggle('hidden', !logged);
    $('questBanner').classList.toggle('hidden', !logged);
    $('roomTools').classList.toggle('hidden', !logged);
    $('roomResetBtn').classList.toggle('hidden', state.view !== 'S1' && state.view !== 'S2' && state.view !== 'S3');
    $('roomBackHubBtn').classList.toggle('hidden', state.view === 'HUB' || state.view === 'LOGIN');

    if (!logged) return;
    $('whoChip').textContent = state.profile.classId + '班 · ' + state.profile.name;
    $('starChip').textContent = '★ ' + (state.profile.stars || 0);
    var coins = state.profile.coins || 0;
    if ($('coinChip')) $('coinChip').textContent = '🪙 ' + coins;
    if ($('shopBtn')) {
      var owned = state.profile.ownedItems || [];
      var catalog = state.profile.shopCatalog || [];
      var canBuyAny = catalog.some(function (it) { return owned.indexOf(it.id) < 0 && coins >= it.price; });
      $('shopBtn').classList.toggle('can-buy', canBuyAny);
    }
    var rem = state.profile.hintRemaining;
    $('hintBtn').textContent = '✨ 法宝 ' + rem;
    $('hintBtn').disabled = rem <= 0;

    var sp = state.profile.stationPass || {};
    Array.prototype.forEach.call($('navPills').querySelectorAll('.rpg-pill'), function (btn) {
      var g = btn.getAttribute('data-go');
      btn.classList.toggle('active', g === state.view);
      var unlocked = isStationUnlocked(g);
      btn.classList.toggle('locked', !unlocked);
      var done = (g === 'S1' && sp.S1) || (g === 'S2' && sp.S2) || (g === 'S3' && sp.S3) || (g === 'EXAM' && state.profile.basePassed);
      btn.classList.toggle('done', !!done && g !== state.view);
    });
  }

  function setQuestBanner(faceUrl, title, text) {
    $('questFace').src = faceUrl || '/static/assets/bust_xiaonan.png';
    $('questTitle').textContent = title;
    $('questText').textContent = text;
  }

  function hideOverlays() {
    hideProgressSpotlight();
    $('jrpgBar').classList.remove('show');
    $('jrpgBar').innerHTML = '';
    $('chipDock').classList.remove('show');
    $('chipDock').innerHTML = '';
    $('actionDock').classList.add('hidden');
    $('actionDock').innerHTML = '';
  }

  function switchView(nextView, opts) {
    if (nextView === 'EXAM') {
      if (!isStationUnlocked('EXAM')) {
        var rec = nextRecommendedSpotId();
        showProgressSpotlight({
          tone: 'warn',
          face: '/static/assets/bust_axing.png',
          tag: '🔒 重要进度提示 · 考核尚未解锁',
          title: '先完成三章追查任务，分层考核将自动开启！',
          text: '你还需要先完成前面未通关的追查章节，完成后系统自动解锁考核并奖励通关金币。',
          ctaLabel: rec === 'S1' ? '前往 ① 储物长廊 →' : (rec === 'S2' ? '前往 ② 云端总库 →' : '前往 ③ 监控剪辑室 →'),
          onCta: function () { switchView(rec); }
        });
        playSfx('err');
        return;
      }
      location.href = preserveQuery('/static/exam.html', { jump: null });
      return;
    }
    if (nextView === 'REWARD') {
      if (!isStationUnlocked('REWARD')) {
        var canExam = isStationUnlocked('EXAM');
        showProgressSpotlight({
          tone: 'warn',
          face: '/static/assets/bust_xiaoman.png',
          tag: '🔒 重要进度提示 · 声呐寻箱待解锁',
          title: '基础层考核达到 80%（≥13/16 题）后自动解锁！',
          text: '抓到迷糊小慢后，通过分层考核基础层即可带上二维声呐进入操场寻箱，首胜还能再赚 +60 🪙！',
          ctaLabel: canExam ? '立即前往 📋 分层考核 →' : '先推进主线任务 →',
          onCta: function () { switchView(canExam ? 'EXAM' : nextRecommendedSpotId()); }
        });
        playSfx('err');
        return;
      }
      location.href = preserveQuery('/static/reward.html', { jump: null });
      return;
    }
    if ((nextView === 'S2' || nextView === 'S3') && !isStationUnlocked(nextView)) {
      var prev = nextView === 'S2' ? 'S1' : 'S2';
      showProgressSpotlight({
        tone: 'warn',
        face: '/static/assets/bust_axing.png',
        tag: '🔒 重要进度提示 · 大门暂未解锁',
        title: nextView === 'S2' ? '先拿到「① 储物长廊」的云端单号卡！' : '先在「② 云端总库」装好三步算法芯片！',
        text: nextView === 'S2'
          ? '目前还没拿到盲盒单号存根，请先完成第一章激光百格墙追查，通关还能领取 +60 🪙 金币！'
          : '还没查到异常开柜时间段，请先完成第二章飙车与三步芯片测试，通关领取 +80 🪙 金币！',
        ctaLabel: prev === 'S1' ? '前往 ① 储物长廊 →' : '前往 ② 云端总库 →',
        onCta: function () { switchView(prev); }
      });
      playSfx('err');
      return;
    }

    state.view = nextView;
    state.undoStack = [];
    hideOverlays();
    $('loginLayer').classList.toggle('on', nextView === 'LOGIN');
    syncHud();

    if (nextView === 'HUB') {
      state.hub.dialog = null;
      state.hub.tx = null;
      state.hub.ty = null;
      state.hub.pendingTarget = null;
      refreshHubUI();
      if (!(opts && opts.skipStory) && !state.storySeen.HUB && !(state.profile && state.profile.isTest)) {
        showStory('HUB', false);
      }
    } else if (nextView === 'S1') {
      initS1RoomState();
      refreshS1UI();
      if (!(opts && opts.skipStory) && !state.storySeen.S1 && !(state.profile && state.profile.isTest)) {
        showStory('S1', false);
      }
    } else if (nextView === 'S2') {
      initS2RoomState();
      refreshS2UI();
      if (!(opts && opts.skipStory) && !state.storySeen.S2 && !(state.profile && state.profile.isTest)) {
        showStory('S2', false);
      }
    } else if (nextView === 'S3') {
      initS3RoomState();
      refreshS3UI();
      if (!(opts && opts.skipStory) && !state.storySeen.S3 && !(state.profile && state.profile.isTest)) {
        showStory('S3', false);
      }
    }
    notifyHostView();
  }

  function showHubToast(msg) {
    playSfx('err');
    spawnFloat(state.hub.px, state.hub.py - 80, msg, '#FFA59E');
    setQuestBanner('/static/assets/bust_axing.png', '阿星提醒', msg);
  }

  /* ==================== Login (Strict Roster-Only v1.41) ==================== */
  function initLogin() {
    api('/api/roster').then(function (res) {
      var list = res.data && (res.data.students || res.data.roster);
      if (res.status !== 200 || !list) return;
      state.roster = list;
      state.classes = res.data.classes || ['501', '502', '503', '504'];
      renderClassTabs();
      renderNameGrid();

      // Check URL auto-login (teacher test or jump)
      var qs = new URLSearchParams(location.search);
      var qSid = qs.get('sid');
      var qJump = qs.get('jump');
      if (qSid) {
        doLogin(qSid, qJump);
        return;
      }
      try {
        var saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
        if (saved && saved.studentId && state.roster.some(function (r) { return r.id === saved.studentId; })) {
          state.selectedClass = saved.classId || state.selectedClass;
          state.selectedStudentId = saved.studentId;
          renderClassTabs();
          renderNameGrid();
        }
      } catch (e) {}
    });
  }

  function renderClassTabs() {
    $('classTabs').innerHTML = state.classes.map(function (c) {
      return '<button type="button" class="class-tab' + (c === state.selectedClass ? ' on' : '') + '" data-cls="' + esc(c) + '">' + esc(c) + ' 班</button>';
    }).join('');
    Array.prototype.forEach.call($('classTabs').querySelectorAll('button'), function (b) {
      b.onclick = function () {
        state.selectedClass = this.getAttribute('data-cls');
        state.selectedStudentId = '';
        renderClassTabs();
        renderNameGrid();
      };
    });
  }

  function renderNameGrid() {
    var kw = ($('nameSearch').value || '').trim();
    var list = state.roster.filter(function (r) {
      return r.classId === state.selectedClass && (!kw || r.name.indexOf(kw) >= 0);
    });
    if (!list.length) {
      $('nameGrid').innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:18px;color:#52657A;font-size:13px">本班花名册中未找到匹配姓名，请清空搜索框重新点选。</div>';
      return;
    }
    $('nameGrid').innerHTML = list.map(function (r) {
      return '<button type="button" class="name-btn' + (r.id === state.selectedStudentId ? ' on' : '') + '" data-sid="' + esc(r.id) + '">' + esc(r.name) + '</button>';
    }).join('');
    Array.prototype.forEach.call($('nameGrid').querySelectorAll('button'), function (b) {
      b.onclick = function () {
        state.selectedStudentId = this.getAttribute('data-sid');
        $('loginErr').textContent = '';
        renderNameGrid();
      };
    });
  }

  $('nameSearch').oninput = renderNameGrid;
  $('loginGoBtn').onclick = function () {
    if (!state.selectedStudentId) {
      $('loginErr').textContent = '请先在上方本班花名册中点选你的姓名再进入！';
      playSfx('err');
      return;
    }
    doLogin(state.selectedStudentId, null);
  };

  function doLogin(sid, jumpView) {
    $('loginErr').textContent = '';
    api('/api/login', { method: 'POST', body: JSON.stringify({ studentId: sid }) }).then(function (res) {
      if (res.status !== 200 || !res.data.ok) {
        $('loginErr').textContent = (res.data && res.data.message) || '登录失败，请从本班花名册重新点选姓名。';
        return;
      }
      state.profile = res.data.profile;
      state.stations = res.data.stations;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
          studentId: state.profile.studentId,
          classId: state.profile.classId,
          name: state.profile.name
        }));
      } catch (e) {}
      playSfx('ok');
      var target = (jumpView && /^(HUB|S1|S2|S3)$/.test(jumpView)) ? jumpView : 'HUB';
      switchView(target, { skipStory: !!jumpView });
    });
  }

  /* ==================== Top Bar & Tool Button Bindings ==================== */
  Array.prototype.forEach.call($('navPills').querySelectorAll('.rpg-pill'), function (b) {
    b.onclick = function () { switchView(this.getAttribute('data-go')); };
  });
  if ($('shopBtn')) $('shopBtn').onclick = function () { showShopModal(); };
  $('learnBtn').onclick = function () { showLearnCard(state.view); };
  $('switchUserBtn').onclick = function () {
    state.profile = null;
    state.stations = null;
    switchView('LOGIN', { skipStory: true });
  };
  $('roomReplayBtn').onclick = function () {
    if (state.view === 'HUB' || state.view === 'S1' || state.view === 'S2' || state.view === 'S3') {
      showStory(state.view, true);
    }
  };
  $('roomBackHubBtn').onclick = function () { switchView('HUB', { skipStory: true }); };
  $('roomResetBtn').onclick = function () {
    if (!state.profile) return;
    if (state.view === 'S1') resetStation('S1', false);
    else if (state.view === 'S2') resetStation('S2', false);
    else if (state.view === 'S3') resetStation('S3', false);
  };

  function resetStation(st, partial) {
    var body = { studentId: state.profile.studentId };
    if (st === 'S1' && partial) body.guessOnly = true;
    if (st === 'S3' && partial) body.keepTriad = true;
    api('/api/' + st.toLowerCase() + '/reset', { method: 'POST', body: JSON.stringify(body) }).then(function (r) {
      if (r.status !== 200 || !r.data.ok) return;
      state.profile = r.data.profile;
      state.stations = r.data.stations;
      playSfx('click');
      switchView(st, { skipStory: true });
    });
  }

  $('hintBtn').onclick = function () {
    if (!state.profile) return;
    api('/api/hint', {
      method: 'POST',
      body: JSON.stringify({ studentId: state.profile.studentId, station: state.view })
    }).then(function (r) {
      if (r.status !== 200) return;
      if (!r.data.ok) {
        openModal('✨ 通关法宝提醒', '<div class="fb-banner warn">' + esc(r.data.message) + '</div>');
        return;
      }
      if (r.data.profile) state.profile = r.data.profile;
      syncHud();
      var g = r.data.guidance || {};
      var html = ''
        + '<div class="story-dialog" style="margin-top:0">'
        + '  <img class="story-portrait" src="/static/assets/bust_xiaonan.png" alt="小南">'
        + '  <div>'
        + '    <div style="font-size:13px;font-weight:900;color:#D9621C">' + esc(g.title || '小南的诊脉锦囊') + '</div>'
        + '    <p class="story-text" style="font-size:14px">' + esc(g.why || '') + '</p>'
        + '  </div>'
        + '</div>'
        + '<div class="story-question">👉 下一步建议：' + esc(g.nextAction || '') + '</div>'
        + '<div style="margin-top:10px;display:flex;justify-content:space-between;align-items:center">'
        + '  <span style="font-size:12px;color:#52657A;font-weight:700">' + (r.data.freeRepeat ? '同一步骤重复查看不重复扣次' : '本课法宝剩余 ' + r.data.hintRemaining + ' 次') + '</span>'
        + '  <button type="button" class="btn primary" id="hintOkBtn">明白了，继续闯关</button>'
        + '</div>';
      openModal('✨ 通关法宝 · 现场诊脉', html, { lockFirst: false });
      $('hintOkBtn').onclick = closeModal;
    });
  };

  function doUndo() {
    if (state.view === 'S1') {
      if (state.s1.jrpgMode === 'triad' && state.s1.triadStep > 0) {
        state.s1.triadStep -= 1;
        renderS1Jrpg();
        playSfx('click');
        return;
      }
      if (state.s1.jrpgMode === 'observe' && state.s1.obsStep > 0) {
        state.s1.obsStep -= 1;
        renderS1Jrpg();
        playSfx('click');
        return;
      }
    } else if (state.view === 'S2') {
      if (state.s2.chipOrder.length > 0) {
        state.s2.chipOrder.pop();
        state.s2.faultSlot = -1;
        renderS2ChipDock();
        playSfx('click');
        return;
      }
    } else if (state.view === 'S3') {
      if (!state.stations.S3.triadDone && state.s3.triadStep > 0) {
        state.s3.triadStep -= 1;
        renderS3TriadJrpg();
        playSfx('click');
        return;
      }
    }
  }
  $('undoBtn').onclick = doUndo;

  /* ==================== SCENE: HUB (Walkable 2D RPG Lobby) ==================== */
  function refreshHubUI() {
    var rec = nextRecommendedSpotId();
    var tip = rec === 'S1' ? '走近左后方「① 储物长廊」大门，或先找阿星、小慢聊一聊！'
      : rec === 'S2' ? '太棒了！单号卡到手，走近中间「② 云端总库」大门迎战小慢！'
      : rec === 'S3' ? '总库线索指向 08:00–20:00！快走近右后方「③ 监控剪辑室」抓真相！'
      : rec === 'EXAM' ? '三章追查全部破案！走向左下角「📋 分层考核台」验收本领吧！'
      : '恭喜考核达标！快从右下角拱门进入「🎯 迷雾操场声呐寻箱」！';
    setQuestBanner('/static/assets/bust_xiaonan.png', '驿站大厅 · 自由探索（WASD / 方向键 / 点击走动）', tip);
    renderHubActionDock();
  }

  function renderHubActionDock() {
    if (state.view !== 'HUB' || state.hub.dialog) {
      $('actionDock').classList.add('hidden');
      return;
    }
    var near = state.hub.nearSpot;
    var leftHtml = '<div style="background:rgba(30,21,15,0.86);color:#F5E5CC;border:1.5px solid rgba(224,178,108,0.55);border-radius:11px;padding:6px 12px;font-size:12.5px;font-weight:800">'
      + '🎮 方向键 / WASD 或点地面行走　·　靠近人物/大门按 <b>E</b> 或直接点击互动</div>';
    var rightHtml = '';
    if (near) {
      rightHtml = '<button type="button" class="btn primary focus-ring" id="hubInteractBtn">✨ 与「' + esc(near.label) + '」互动（E）</button>';
    }
    $('actionDock').innerHTML = leftHtml + rightHtml;
    $('actionDock').classList.remove('hidden');
    var ib = $('hubInteractBtn');
    if (ib) ib.onclick = function () { triggerHubSpot(near); };
  }

  function openHubDialog(speaker, role, face, tone, lines, ctaLabel, onDone) {
    state.hub.dialog = { speaker: speaker, role: role, face: face, tone: tone, lines: lines, idx: 0, ctaLabel: ctaLabel, onDone: onDone };
    $('actionDock').classList.add('hidden');
    renderHubDialog();
  }

  function renderHubDialog() {
    var d = state.hub.dialog;
    if (!d) {
      $('jrpgBar').classList.remove('show');
      renderHubActionDock();
      return;
    }
    var isLast = d.idx >= d.lines.length - 1;
    $('jrpgBar').innerHTML = ''
      + '<div class="jrpg-top">'
      + '  <img class="jrpg-face ' + (d.tone === 'blue' ? 'blue' : '') + '" src="' + d.face + '" alt="' + esc(d.speaker) + '">'
      + '  <div style="flex:1">'
      + '    <span class="jrpg-name ' + (d.tone === 'blue' ? 'blue' : '') + '">' + esc(d.speaker) + ' · ' + esc(d.role) + '</span>'
      + '    <p class="jrpg-line">' + esc(d.lines[d.idx]) + '</p>'
      + '  </div>'
      + '</div>'
      + '<div class="jrpg-foot">'
      + '  <span class="jrpg-fb">第 ' + (d.idx + 1) + ' / ' + d.lines.length + ' 拍</span>'
      + '  <div style="display:flex;gap:8px">'
      + '    <button type="button" class="btn dark" id="hubDlgClose">先逛逛</button>'
      + '    <button type="button" class="btn primary focus-ring" id="hubDlgNext">' + (isLast ? esc(d.ctaLabel || '明白啦') : '继续 →') + '</button>'
      + '  </div>'
      + '</div>';
    $('jrpgBar').classList.add('show');
    $('hubDlgClose').onclick = function () { state.hub.dialog = null; renderHubDialog(); };
    $('hubDlgNext').onclick = function () {
      playSfx('click');
      if (isLast) {
        var cb = d.onDone;
        state.hub.dialog = null;
        renderHubDialog();
        if (cb) cb();
      } else {
        d.idx += 1;
        renderHubDialog();
      }
    };
  }

  function triggerHubSpot(spot) {
    if (!spot) return;
    playSfx('click');
    if (spot.id === 'S1' || spot.id === 'S2' || spot.id === 'S3' || spot.id === 'EXAM' || spot.id === 'REWARD') {
      switchView(spot.id);
      return;
    }
    if (spot.id === 'BOOKSTAND') {
      showLearnCard('HUB');
      return;
    }
    var sp = (state.profile && state.profile.stationPass) || {};
    if (spot.id === 'AXING') {
      if (!sp.S1) {
        openHubDialog('阿星', '驿站管理员', '/static/assets/bust_axing.png', 'blue', [
          '小南你可算来了！10 号柜里的科技节盲盒不见了，只留下一张没写名字的开柜记录！',
          '回执单卡锁在左边「① 储物长廊」的 1–100 柜墙里，备用电池只剩 7 格电，快带脉冲器去试一试吧！'
        ], '直接去 ① 储物长廊 →', function () { switchView('S1'); });
      } else if (!sp.S2) {
        openHubDialog('阿星', '驿站管理员', '/static/assets/bust_axing.png', 'blue', [
          '太厉害了！你真的用折半捷径在 7 格电内打开了 100 号储物墙！',
          '拿着单号密码快进中间的「② 云端总库」，小慢在 1000 条单号前快冒烟啦！'
        ], '直接去 ② 云端总库 →', function () { switchView('S2'); });
      } else if (!sp.S3) {
        openHubDialog('阿星', '驿站管理员', '/static/assets/bust_axing.png', 'blue', [
          '总库三步芯片立大功，查出异常取件就在今天 08:00–20:00！',
          '只差最后一关啦——快进右边「③ 监控剪辑室」，用 6 格电剪出真相吧！'
        ], '直接去 ③ 监控剪辑室 →', function () { switchView('S3'); });
      } else {
        openHubDialog('阿星', '驿站管理员', '/static/assets/bust_axing.png', 'blue', [
          '哈哈，原来是迷糊老机器小慢错抱了盲盒！你用二分法连破三关实在太帅了！',
          '快去左下角「📋 分层考核台」验收本领，基础层达 80% 就能解锁操场声呐寻箱哦！'
        ], '前往分层考核 →', function () { switchView('EXAM'); });
      }
      return;
    }
    if (spot.id === 'XIAOMAN') {
      if (!sp.S3) {
        openHubDialog('小慢', '顺序扫描老机器', '/static/assets/bust_xiaoman.png', 'blue', [
          '呼哧……呼哧……我是第 10 号驿站最勤劳的顺序扫描机小慢！',
          '不管 100 个柜子还是 1000 条单号，我都坚持从第 1 个挨个查到最后一个……哎哟我的齿轮怎么又冒白烟了？'
        ], '去给小慢展示二分捷径！');
      } else {
        openHubDialog('小慢', '迷糊老机器', '/static/assets/bust_xiaoman.png', 'blue', [
          '不好意思小南！我早上顺手把 10 号盲盒抱去操场，结果大雾一吹忘记放哪一格啦！',
          '只要你通过考核解锁右下角「🎯 迷雾操场声呐寻箱」，用二维折半声呐几下就能找回它！'
        ], '没问题，马上找回来！');
      }
    }
  }

  /* ==================== SCENE: S1 (Playable Laser Locker Hall) ==================== */
  function s1GridLayout() {
    // 10 columns x 10 rows beveled locker wall centered nicely in Canvas
    var cols = 10, rows = 10;
    var cellW = 76, cellH = 38, gapX = 6, gapY = 5;
    var totalW = cols * cellW + (cols - 1) * gapX;
    var totalH = rows * cellH + (rows - 1) * gapY;
    var startX = Math.round((CW - totalW) / 2) - 18;
    var startY = 82;
    return { cols: cols, rows: rows, cellW: cellW, cellH: cellH, gapX: gapX, gapY: gapY, startX: startX, startY: startY, totalW: totalW, totalH: totalH };
  }

  function s1LockerRect(num) {
    var g = s1GridLayout();
    var idx = num - 1;
    var r = Math.floor(idx / 10);
    var c = idx % 10;
    return {
      x: g.startX + c * (g.cellW + g.gapX),
      y: g.startY + r * (g.cellH + g.gapY),
      w: g.cellW,
      h: g.cellH
    };
  }

  function s1LeverRect() {
    return { x: 1085, y: 185, w: 148, h: 175 };
  }

  function buildChaosMap() {
    var arr = [];
    for (var i = 1; i <= 100; i++) arr.push(i);
    for (var j = arr.length - 1; j > 0; j--) {
      var k = (j * 37 + 13) % (j + 1);
      var t = arr[j]; arr[j] = arr[k]; arr[k] = t;
    }
    return arr;
  }

  function initS1RoomState() {
    var s1 = state.stations.S1;
    state.s1.aimNum = clamp(s1.cursorInit || Math.floor((s1.lo + s1.hi) / 2), s1.lo, s1.hi);
    state.s1.hoverNum = null;
    state.s1.contrast = null;
    state.s1.jrpgMode = '';
    state.s1.jrpgFb = '';
    state.s1.triadStep = 0;
    state.s1.obsStep = 0;
    state.s1.unsortedMode = false;
    state.s1.xiaomanRaid = null;
    if (!state.s1.chaosMap.length) state.s1.chaosMap = buildChaosMap();
  }

  function s1Evidence() {
    return (state.profile && state.profile.evidence) || {};
  }

  function refreshS1UI() {
    if (state.view !== 'S1') return;
    var s1 = state.stations.S1;
    var ev = s1Evidence();
    var lo = s1.lo, hi = s1.hi;
    state.s1.aimNum = clamp(state.s1.aimNum, lo, hi);

    if (!s1.found || !ev.guess100_half_ok) {
      state.s1.jrpgMode = state.s1.contrast ? 'contrast' : '';
      var msg = s1.found && !ev.guess100_half_ok
        ? '虽然猜中了，但还没练够连续折半！点下方「再练一轮折半」体验 7 格电稳破百格墙！'
        : '当前亮橙色范围 ' + lo + '～' + hi + ' 号。点击正中间柜门发射激光脉冲，看看一刀能灭掉多少格！';
      setQuestBanner('/static/assets/bust_xiaonan.png', '第一章 · 激光百格储物墙（剩余待查 ' + (hi - lo + 1) + ' 格）', msg);
      renderS1ActionDock();
      renderS1Jrpg();
      return;
    }

    if (!ev.order_prereq_ok) {
      if (!s1.unsortedTested) {
        if (!state.s1.unsortedMode) {
          state.s1.unsortedMode = true;
          state.s1.chaosMap = buildChaosMap();
          state.s1.xiaomanRaid = { x: 1320, targetX: 1120, phase: 'in', timer: 0 };
          spawnFloat(1120, 165, '小慢撞翻了乱序总闸！', '#FFA29B');
          playSfx('err');
        }
        state.s1.jrpgMode = '';
        setQuestBanner('/static/assets/bust_xiaoman.png', '突发事件 · 柜号全被打乱了！', '哎呀小慢撞下了右墙「乱序总闸」！随便点一格乱序柜门开一枪，看看二分脉冲还能不能排除半面墙！');
        renderS1ActionDock();
        renderS1Jrpg();
      } else {
        state.s1.jrpgMode = 'unsorted';
        setQuestBanner('/static/assets/bust_axing.png', '乱序危机复盘 · 扳回有序总闸', '你亲眼看到了脉冲短路！回答下方问题把柜墙恢复有序排列吧！');
        $('actionDock').classList.add('hidden');
        renderS1Jrpg();
      }
      return;
    }

    state.s1.unsortedMode = false;
    if (!ev.triad_ok) {
      state.s1.jrpgMode = 'triad';
      setQuestBanner('/static/assets/bust_xiaonan.png', '现场侦探笔录 · 锁定查找三要素（' + (state.s1.triadStep + 1) + '/3）', '把刚才激光破锁的三大关键要素记进侦探笔记！');
      $('actionDock').classList.add('hidden');
      renderS1Jrpg();
      return;
    }

    if (!ev.half_observe_ok || !ev.half_rule_ok) {
      state.s1.jrpgMode = 'observe';
      setQuestBanner('/static/assets/bust_axing.png', '对照蓝橙储物墙 · 归纳折半规律（' + (state.s1.obsStep + 1) + '/3）', '抬头看墙上熄灯的蓝格与发光的橙格，归纳折半查找的核心规律！');
      $('actionDock').classList.add('hidden');
      renderS1Jrpg();
      return;
    }

    // All S1 complete!
    state.s1.jrpgMode = '';
    $('jrpgBar').classList.remove('show');
    setQuestBanner('/static/assets/bust_xiaonan.png', '第一章已破关 · 获得云端单号卡！', '你已掌握有序前提、查找三要素与折半规律！随时可以前往第二章云端总库。');
    renderS1ActionDock();
  }

  function renderS1ActionDock() {
    var s1 = state.stations.S1;
    var ev = s1Evidence();
    if (state.s1.jrpgMode && state.s1.jrpgMode !== 'contrast') {
      $('actionDock').classList.add('hidden');
      return;
    }
    var leftInfo = '';
    var rightBtns = '';
    if (state.s1.unsortedMode && !s1.unsortedTested) {
      leftInfo = '<div style="background:rgba(130,30,24,0.92);color:#FFE8E5;border:1.5px solid #FF8B82;border-radius:11px;padding:7px 12px;font-size:13px;font-weight:800">'
        + '⚠️ 总闸已被打乱！点墙上任意乱序柜门开一枪，实测无序墙能不能折半！</div>';
      rightBtns = '<button type="button" class="btn primary focus-ring" id="s1TestChaosBtn">⚡ 朝乱序墙试射 1 枪（50 号）</button>';
    } else if (s1.found && !ev.guess100_half_ok) {
      leftInfo = '<div style="background:rgba(34,24,17,0.9);color:#FFE8C4;border:1.5px solid #E0B26C;border-radius:11px;padding:7px 12px;font-size:13px;font-weight:800">'
        + '运气猜中了，但连续折半次数不足 2 次，点右侧再来一轮稳稳切中点！</div>';
      rightBtns = '<button type="button" class="btn primary focus-ring" id="s1RetryHalfBtn">↻ 再练一轮折半</button>';
    } else if (state.profile.stationPass && state.profile.stationPass.S1) {
      leftInfo = '<div style="background:rgba(21,89,64,0.92);color:#E8FFF5;border:1.5px solid #72E0B5;border-radius:11px;padding:7px 12px;font-size:13px;font-weight:800">'
        + '✅ 第一章已全部达成！云端单号卡已收入背包。</div>';
      rightBtns = '<button type="button" class="btn green focus-ring" id="s1GoS2Btn">前往 ② 云端总库 →</button>';
    } else {
      var aim = state.s1.hoverNum || state.s1.aimNum;
      leftInfo = '<div style="background:rgba(30,21,15,0.88);color:#FFEED4;border:1.5px solid rgba(224,178,108,0.6);border-radius:11px;padding:7px 12px;font-size:13px;font-weight:800">'
        + '🎯 瞄准 <b style="color:#F7B764;font-size:15px">' + aim + ' 号柜</b>　|　范围 <b>' + s1.lo + '～' + s1.hi + '</b>　|　已射 <b>' + (s1.steps || []).length + ' / 7</b> 枪</div>';
      rightBtns = '<div style="display:flex;gap:8px;align-items:center">'
        + '<button type="button" class="btn dark" id="s1StepL">◀</button>'
        + '<button type="button" class="btn primary focus-ring" id="s1FireBtn">⚡ 发射激光脉冲（' + aim + ' 号）</button>'
        + '<button type="button" class="btn dark" id="s1StepR">▶</button>'
        + '</div>';
    }
    $('actionDock').innerHTML = leftInfo + rightBtns;
    $('actionDock').classList.remove('hidden');

    if ($('s1FireBtn')) $('s1FireBtn').onclick = function () { fireS1Pulse(state.s1.aimNum); };
    if ($('s1StepL')) $('s1StepL').onclick = function () { state.s1.aimNum = clamp(state.s1.aimNum - 1, s1.lo, s1.hi); renderS1ActionDock(); };
    if ($('s1StepR')) $('s1StepR').onclick = function () { state.s1.aimNum = clamp(state.s1.aimNum + 1, s1.lo, s1.hi); renderS1ActionDock(); };
    if ($('s1TestChaosBtn')) $('s1TestChaosBtn').onclick = function () { triggerS1UnsortedShot(50); };
    if ($('s1RetryHalfBtn')) $('s1RetryHalfBtn').onclick = function () { resetStation('S1', true); };
    if ($('s1GoS2Btn')) $('s1GoS2Btn').onclick = function () { switchView('S2'); };
  }

  function fireS1Pulse(num) {
    if (state.busy || state.view !== 'S1') return;
    if (state.s1.unsortedMode && !state.stations.S1.unsortedTested) {
      triggerS1UnsortedShot(num);
      return;
    }
    var s1 = state.stations.S1;
    if (s1.found) return;
    state.busy = true;
    var rect = s1LockerRect(num);
    var tx = rect.x + rect.w / 2;
    var ty = rect.y + rect.h / 2;
    state.s1.xiaonanX = clamp(tx, 190, 1020);
    var toolSkin = getEquipped().tool || '';
    var beamCol = toolSkin === 'tool_aurora' ? '#38BDF8' : (toolSkin === 'tool_golden' ? '#FDE047' : '#FFD166');
    state.s1.beam = { x1: state.s1.xiaonanX, y1: 540, x2: tx, y2: ty, t: 0.45, color: beamCol, skin: toolSkin };
    playSfx('laser');

    api('/api/s1/guess', {
      method: 'POST',
      body: JSON.stringify({ studentId: state.profile.studentId, guess: num })
    }).then(function (r) {
      state.busy = false;
      if (r.status !== 200) return;
      var d = r.data;
      if (d.profile) state.profile = d.profile;
      if (d.stations) state.stations = d.stations;
      syncHud();
      if (!d.ok) {
        state.s1.beam = { x1: state.s1.xiaonanX, y1: 540, x2: tx, y2: ty, t: 0.4, color: '#FF6B6B' };
        spawnBurst(tx, ty, '#FF6B6B', 14);
        spawnFloat(tx, ty - 16, '蓝区已排除！', '#FFA29B');
        showErrorCoachModal({
          face: '/static/assets/bust_axing.png',
          speaker: '阿星 · 蓝橙区间原理提醒',
          title: '⚠️ 激光反弹：目标不可能在蓝色排除区！',
          summary: '你刚才点击了已经熄灯变蓝的 ' + num + ' 号柜，脉冲被直接反弹回来了！',
          what: d.message,
          why: '在二分法（教材第 60 页）中，蓝色区域表示根据先前比较结果已经彻底排除的范围，目标数绝不可能落入蓝区；橙色区域才是当前仍待继续查找的有效范围。',
          fix: '请回到发光的亮橙色区间 ' + state.stations.S1.lo + '～' + state.stations.S1.hi + ' 号内，尽量瞄准这一段的正中间柜门发射脉冲！'
        });
        return;
      }
      if (d.result === 'hit') {
        playSfx('ok');
        spawnBurst(tx, ty, '#72E0B5', 32);
        spawnFloat(tx, ty - 22, '🎯 命中 ' + num + ' 号柜！', '#87F0C5');
        state.s1.contrast = null;
        if (d.guessEvidenceEarned) {
          showProgressSpotlight({
            tone: 'warn',
            face: '/static/assets/bust_xiaoman.png',
            tag: '⚡ 突发事件 · 影响下一步进度',
            title: '拿到单号卡！但小慢撞翻了右墙「乱序总闸」！',
            text: '100 个柜号瞬间被打乱了！现在先朝乱序墙试射 1 枪，亲眼检验“无序数据还能不能用二分法”！',
            ctaLabel: '⚡ 朝乱序墙试射 1 枪',
            onCta: function () { triggerS1UnsortedShot(50); }
          });
        } else {
          showProgressSpotlight({
            tone: 'warn',
            face: '/static/assets/bust_xiaonan.png',
            tag: '📣 进度提醒 · 连续折半次数不足',
            title: '运气猜中 ' + num + ' 号！还差连续折半体验',
            text: '本轮合法折半次数还不足 2 次。点击下方「再练一轮折半」，亲身体验每次切正中稳稳缩半的威力！',
            ctaLabel: '↻ 再练一轮折半',
            onCta: function () { resetStation('S1', true); }
          });
        }
      } else {
        var dirLabel = d.result === 'small' ? ('小了 → 往右！灭掉 ' + d.step.eliminated + ' 格') : ('大了 → 往左！灭掉 ' + d.step.eliminated + ' 格');
        var sparkCol = toolSkin === 'tool_aurora' ? '#C084FC' : (toolSkin === 'tool_golden' ? '#FDE047' : (d.isLegalHalf ? '#FFD166' : '#FF9E64'));
        spawnBurst(tx, ty, sparkCol, d.isLegalHalf ? 24 : 12);
        spawnFloat(tx, ty - 18, (d.isLegalHalf ? '⚡ 折半！' : '') + dirLabel, d.isLegalHalf ? '#FFE082' : '#FFB88C');
        state.s1.contrast = d.contrast || null;
        state.s1.aimNum = clamp(state.s1.aimNum, state.stations.S1.lo, state.stations.S1.hi);
        if (d.contrast) {
          showErrorCoachModal({
            face: '/static/assets/bust_axing.png',
            speaker: '阿星 · 为什么偏边猜太慢了？',
            title: '💡 策略诊断：这一枪偏离中点，排除效率太低！',
            summary: '备用电池总共只有 7 格电，按刚才这种靠边猜法，电量很快就会耗尽！',
            what: d.contrast.tip,
            why: '二分法的核心原理是“每次取当前有序范围的中间位置与目标比较”——无论结果提示大了还是小了，都能稳定将待查范围缩小约一半；若挑选靠近边缘的数，一旦方向不利，单次只能排除极少数元素。',
            fix: '当前亮橙色范围已更新为 ' + state.stations.S1.lo + '～' + state.stations.S1.hi + ' 号，下一枪请试着估算这段的正中间位置再发射！',
            btnLabel: '明白了，去瞄准正中间 →'
          });
        }
      }
      refreshS1UI();
      notifyHostView();
    });
  }

  function triggerS1UnsortedShot(num) {
    if (state.busy) return;
    state.busy = true;
    var rect = s1LockerRect(num);
    var tx = rect.x + rect.w / 2;
    var ty = rect.y + rect.h / 2;
    state.s1.xiaonanX = clamp(tx, 190, 1020);
    state.s1.beam = { x1: state.s1.xiaonanX, y1: 540, x2: tx, y2: ty, t: 0.55, color: '#FF5C58' };
    playSfx('err');
    spawnBurst(tx, ty, '#FF5C58', 24);
    spawnFloat(tx, ty - 22, '💥 乱序短路！左右两边都有大号！', '#FFA29B');

    api('/api/s1/unsorted_test', {
      method: 'POST',
      body: JSON.stringify({ studentId: state.profile.studentId })
    }).then(function (r) {
      state.busy = false;
      if (r.status === 200 && r.data.stations) {
        state.stations = r.data.stations;
      }
      setTimeout(function () { refreshS1UI(); notifyHostView(); }, 500);
    });
  }

  function renderS1Jrpg() {
    var mode = state.s1.jrpgMode;
    var prompts = state.stations.prompts.S1;
    if (!mode) {
      $('jrpgBar').classList.remove('show');
      return;
    }

    if (mode === 'contrast' && state.s1.contrast) {
      var ct = state.s1.contrast;
      $('jrpgBar').innerHTML = ''
        + '<div class="jrpg-top">'
        + '  <img class="jrpg-face blue" src="/static/assets/bust_axing.png" alt="阿星">'
        + '  <div style="flex:1">'
        + '    <span class="jrpg-name blue">阿星 · 现场效率对比</span>'
        + '    <p class="jrpg-line">' + esc(ct.tip) + '</p>'
        + '  </div>'
        + '</div>'
        + '<div class="jrpg-foot">'
        + '  <span class="jrpg-fb">本枪排掉 ' + ct.yourEliminated + ' 格 vs 切正中稳排约 ' + ct.idealEliminated + ' 格</span>'
        + '  <button type="button" class="btn primary" id="s1DismissContrast">下一枪瞄准正中间！</button>'
        + '</div>';
      $('jrpgBar').classList.add('show');
      $('s1DismissContrast').onclick = function () {
        state.s1.contrast = null;
        state.s1.jrpgMode = '';
        $('jrpgBar').classList.remove('show');
        renderS1ActionDock();
      };
      return;
    }

    if (mode === 'unsorted') {
      var uq = prompts.unsorted;
      $('jrpgBar').innerHTML = ''
        + '<div class="jrpg-top">'
        + '  <img class="jrpg-face blue" src="/static/assets/bust_axing.png" alt="阿星">'
        + '  <div style="flex:1">'
        + '    <span class="jrpg-name blue">阿星 · 乱序总闸危机</span>'
        + '    <p class="jrpg-line">' + esc(uq.prompt) + '</p>'
        + '  </div>'
        + '</div>'
        + '<div class="jrpg-choices">'
        + uq.options.map(function (o) {
            return '<button type="button" class="jrpg-opt" data-uo="' + esc(o.id) + '">' + esc(o.text) + '</button>';
          }).join('')
        + '</div>'
        + '<div class="jrpg-foot"><span class="jrpg-fb ' + esc(state.s1.jrpgFbTone) + '">' + esc(state.s1.jrpgFb || '选出正确原因，把总闸扳回有序排列！') + '</span></div>';
      $('jrpgBar').classList.add('show');
      Array.prototype.forEach.call($('jrpgBar').querySelectorAll('[data-uo]'), function (btn) {
        btn.onclick = function () {
          var ch = this.getAttribute('data-uo');
          api('/api/s1/unsorted_answer', {
            method: 'POST',
            body: JSON.stringify({ studentId: state.profile.studentId, choice: ch })
          }).then(function (r) {
            if (r.status !== 200) return;
            if (r.data.profile) state.profile = r.data.profile;
            if (r.data.stations) state.stations = r.data.stations;
            syncHud();
            if (r.data.ok) {
              playSfx('ok');
              state.s1.unsortedMode = false;
              state.s1.jrpgFb = '';
              spawnBurst(1150, 260, '#72E0B5', 22);
              showProgressSpotlight({
                tone: 'ok',
                face: '/static/assets/bust_xiaonan.png',
                tag: '✅ 进度解锁 · 有序总闸已恢复',
                title: '答对了！有序排列是二分法的必要前提！',
                text: '现在完成下方 3 拍「二分三要素」侦探笔录，马上就能拿到第一章通关金币！',
                autoMs: 4200
              });
              refreshS1UI();
            } else {
              state.s1.jrpgFb = r.data.message;
              state.s1.jrpgFbTone = 'err';
              renderS1Jrpg();
              showErrorCoachModal({
                face: '/static/assets/bust_axing.png',
                speaker: '阿星 · 有序前提原理解析',
                title: '⚠️ 再想想：乱序墙为什么不能直接排掉左半排？',
                summary: '刚才选的原因还不够准确，我们结合墙上被打乱的数字来看一看！',
                what: r.data.message,
                why: '二分法适用的必要前提是「待查找数据必须按一定顺序排列（有序性）」。只有数据有序，当“50 小了”时，才能确定所有小于 50 的数都在同一侧并整半排除；若数据无序，大于 50 的目标号可能藏在左侧任意位置。',
                fix: '请关闭弹窗，回到下方对话框重新选出体现「数据无序导致无法排除半边」的那一项！'
              });
            }
            notifyHostView();
          });
        };
      });
      return;
    }

    if (mode === 'triad') {
      var slots = prompts.triad;
      var slot = slots[state.s1.triadStep] || slots[0];
      var picked = state.s1.triadAns[slot.key] || '';
      $('jrpgBar').innerHTML = ''
        + '<div class="jrpg-top">'
        + '  <img class="jrpg-face" src="/static/assets/bust_xiaonan.png" alt="小南">'
        + '  <div style="flex:1">'
        + '    <span class="jrpg-name">小南 · 二分三要素（第 ' + (state.s1.triadStep + 1) + ' / 3 拍）</span>'
        + '    <p class="jrpg-line">刚才百格激光破锁中，我们的「<b>' + esc(slot.label) + '</b>」是哪一项？</p>'
        + '  </div>'
        + '</div>'
        + '<div class="jrpg-choices">'
        + slot.options.map(function (o) {
            return '<button type="button" class="jrpg-opt' + (picked === o.id ? ' picked' : '') + '" data-to="' + esc(o.id) + '">' + esc(o.text) + '</button>';
          }).join('')
        + '</div>'
        + '<div class="jrpg-foot">'
        + '  <span class="jrpg-fb ' + esc(state.s1.jrpgFbTone) + '">' + esc(state.s1.jrpgFb || '点选后自动进入下一拍，按 Backspace 或顶部撤回可修改') + '</span>'
        + '  ' + (state.s1.triadStep > 0 ? '<button type="button" class="btn dark" id="s1TriadBack">← 上一拍</button>' : '')
        + '</div>';
      $('jrpgBar').classList.add('show');
      if ($('s1TriadBack')) $('s1TriadBack').onclick = function () { state.s1.triadStep -= 1; state.s1.jrpgFb = ''; renderS1Jrpg(); };
      Array.prototype.forEach.call($('jrpgBar').querySelectorAll('[data-to]'), function (btn) {
        btn.onclick = function () {
          state.s1.triadAns[slot.key] = this.getAttribute('data-to');
          state.s1.jrpgFb = '';
          playSfx('click');
          if (state.s1.triadStep < 2) {
            state.s1.triadStep += 1;
            refreshS1UI();
          } else {
            api('/api/s1/triad', {
              method: 'POST',
              body: JSON.stringify({ studentId: state.profile.studentId, answers: state.s1.triadAns })
            }).then(function (r) {
              if (r.status !== 200) return;
              if (r.data.profile) state.profile = r.data.profile;
              if (r.data.stations) state.stations = r.data.stations;
              syncHud();
              if (r.data.ok) {
                playSfx('ok');
                showProgressSpotlight({
                  tone: 'ok',
                  face: '/static/assets/bust_axing.png',
                  tag: '✅ 进度推进 · 三要素已锁定',
                  title: '二分查找三要素全部锁定！',
                  text: '还差最后 3 拍「蓝橙墙规律总结」，完成后立即获得 +60 🪙 通关金币并开启第二章大门！',
                  autoMs: 4200
                });
                state.s1.obsStep = 0;
                state.s1.jrpgFb = '';
                refreshS1UI();
              } else {
                var wk = (r.data.wrongKeys && r.data.wrongKeys[0]) || 'object';
                var wIdx = slots.findIndex(function (s) { return s.key === wk; });
                state.s1.triadStep = wIdx >= 0 ? wIdx : 0;
                state.s1.jrpgFb = r.data.message;
                state.s1.jrpgFbTone = 'err';
                refreshS1UI();
                showErrorCoachModal({
                  face: '/static/assets/bust_xiaonan.png',
                  speaker: '小南 · 二分三要素概念精讲',
                  title: '⚠️ 三要素匹配有偏差，已自动跳回需修正的一拍！',
                  summary: '不用担心，我们已经帮定位到出错的那一项，看清概念就能秒修正！',
                  what: r.data.message,
                  why: '用二分法解决查找问题必须先明确三要素：①查找对象（我们要定位的具体目标）；②有序范围（按一定顺序排列的数据区间）；③判断条件（每次比较后用于决定往哪一半继续查找的依据）。',
                  fix: '已自动回到下方需要调整的那一拍，请重新对照储物墙选出正确表述！'
                });
              }
              notifyHostView();
            });
          }
        };
      });
      return;
    }

    if (mode === 'observe') {
      var oqs = prompts.observe;
      var q = oqs[state.s1.obsStep] || oqs[0];
      var opicked = state.s1.obsAns[q.key] || '';
      $('jrpgBar').innerHTML = ''
        + '<div class="jrpg-top">'
        + '  <img class="jrpg-face blue" src="/static/assets/bust_axing.png" alt="阿星">'
        + '  <div style="flex:1">'
        + '    <span class="jrpg-name blue">阿星 · 蓝橙墙规律总结（第 ' + (state.s1.obsStep + 1) + ' / 3 拍）</span>'
        + '    <p class="jrpg-line">' + esc(q.prompt) + '</p>'
        + '  </div>'
        + '</div>'
        + '<div class="jrpg-choices">'
        + q.options.map(function (o) {
            return '<button type="button" class="jrpg-opt' + (opicked === o.id ? ' picked' : '') + '" data-oo="' + esc(o.id) + '">' + esc(o.text) + '</button>';
          }).join('')
        + '</div>'
        + '<div class="jrpg-foot">'
        + '  <span class="jrpg-fb ' + esc(state.s1.jrpgFbTone) + '">' + esc(state.s1.jrpgFb || '抬头对照上方真实储物墙的蓝色与橙色区域作答！') + '</span>'
        + '  ' + (state.s1.obsStep > 0 ? '<button type="button" class="btn dark" id="s1ObsBack">← 上一拍</button>' : '')
        + '</div>';
      $('jrpgBar').classList.add('show');
      if ($('s1ObsBack')) $('s1ObsBack').onclick = function () { state.s1.obsStep -= 1; state.s1.jrpgFb = ''; renderS1Jrpg(); };
      Array.prototype.forEach.call($('jrpgBar').querySelectorAll('[data-oo]'), function (btn) {
        btn.onclick = function () {
          state.s1.obsAns[q.key] = this.getAttribute('data-oo');
          state.s1.jrpgFb = '';
          playSfx('click');
          if (state.s1.obsStep < 2) {
            state.s1.obsStep += 1;
            refreshS1UI();
          } else {
            api('/api/s1/observe', {
              method: 'POST',
              body: JSON.stringify({ studentId: state.profile.studentId, answers: state.s1.obsAns })
            }).then(function (r) {
              if (r.status !== 200) return;
              if (r.data.profile) state.profile = r.data.profile;
              if (r.data.stations) state.stations = r.data.stations;
              syncHud();
              if (r.data.ok) {
                state.s1.jrpgMode = '';
                $('jrpgBar').classList.remove('show');
                hideProgressSpotlight();
                showCelebrate(
                  '🔓',
                  '第一章突破！拿到云端单号卡！',
                  '你成功在 7 格电内用二分激光打开了百格墙，证伪了乱序陷阱并归纳了蓝橙缩半规律！第二章「云端总库」大门已正式开启！',
                  '前往 ② 云端总库 →',
                  function () { switchView('S2'); },
                  60
                );
              } else {
                var wk = (r.data.wrongKeys && r.data.wrongKeys[0]) || 'blue';
                var wIdx = oqs.findIndex(function (s) { return s.key === wk; });
                state.s1.obsStep = wIdx >= 0 ? wIdx : 0;
                state.s1.jrpgFb = r.data.message;
                state.s1.jrpgFbTone = 'err';
                refreshS1UI();
                showErrorCoachModal({
                  face: '/static/assets/bust_axing.png',
                  speaker: '阿星 · 教材蓝橙图示语义解析',
                  title: '⚠️ 蓝橙墙规律判断有误，对照墙面再看一眼！',
                  summary: '上方储物墙已经帮你把对应的蓝色/橙色格子闪烁高亮出来了！',
                  what: r.data.message,
                  why: '在浙教版教材第 60 页猜数过程示意图中：蓝色代表已被排除、不可能藏目标的区间；橙色代表剩余仍待继续查找的有效区间；每次取橙色区间的中点探测后，有效查找范围大约缩小到原来的一半。',
                  fix: '关闭弹窗后抬头看一眼上方高亮的蓝/橙储物柜，重新选出对应含义！'
                });
              }
              notifyHostView();
            });
          }
        };
      });
    }
  }

  /* ==================== SCENE: S2 (Dual-Track Race + 1B Lever + Chip Runway) ==================== */
  var S2_SCALES = [
    { n: 1000, label: '1 千条', slow: '最多 1,000 次（约 17 分钟）', bin: '最多 10 次（10 秒）', slowPct: 0.25 },
    { n: 10000, label: '1 万条', slow: '最多 10,000 次（约 2.8 小时）', bin: '最多 14 次（14 秒）', slowPct: 0.50 },
    { n: 1000000, label: '100 万条', slow: '最多 100 万次（约 11.5 天）', bin: '最多 20 次（20 秒）', slowPct: 0.76 },
    { n: 100000000, label: '1 亿条', slow: '最多 1 亿次（约 3.2 年！投降！）', bin: '最多 27 次（不到 27 秒！）', slowPct: 1.0 }
  ];

  function s2TrackRect() { return { x: 110, y: 380, w: 1060, h: 66 }; }
  function s2NotchRect(idx) { return { x: 165 + idx * 255, y: 342, w: 190, h: 68 }; }

  function initS2RoomState() {
    var s2 = state.stations.S2;
    state.s2.aimNum = clamp(Math.floor((s2.lo + s2.hi) / 2), s2.lo, s2.hi);
    state.s2.combo = 0;
    state.s2.scale = (s2.scalesVisited && s2.scalesVisited[s2.scalesVisited.length - 1]) || 1000;
    state.s2.visitedScales = (s2.scalesVisited || [1000]).slice();
    state.s2.scaleFb = '';
    state.s2.chipFb = '';
    state.s2.faultSlot = -1;
    state.s2.botAnim = null;
    state.s2.lastChipRun = s2.lastChipRun || null;
  }

  function s2Phase() {
    var s2 = state.stations.S2;
    if (!s2.found) return 'race';
    if (!s2.scaleAnswerDone) return 'scale';
    if (!s2.chipDone) return 'chip';
    return 'done';
  }

  function refreshS2UI() {
    if (state.view !== 'S2') return;
    var ph = s2Phase();
    var s2 = state.stations.S2;
    $('jrpgBar').classList.remove('show');
    $('chipDock').classList.remove('show');
    $('actionDock').classList.add('hidden');

    if (ph === 'race') {
      state.s2.aimNum = clamp(state.s2.aimNum, s2.lo, s2.hi);
      setQuestBanner('/static/assets/bust_xiaonan.png', '第二章 · 双轨极速飙车（1～1000 单号）', '在下方发光滑板赛道上点击当前橙段正中间，全速甩开上方逐条龟爬的小慢！');
      renderS2RaceDock();
    } else if (ph === 'scale') {
      setQuestBanner('/static/assets/bust_xiaoman.png', '第二章 · 规模暴走推杆（1 千 → 1 亿）', '亲手把画面中央的机械推杆一路推到「1 亿条」，看看小慢冒烟投降的震撼对比！');
      renderS2ScaleJrpg();
    } else if (ph === 'chip') {
      setQuestBanner('/static/assets/bust_xiaonan.png', '第二章 · 三步二分芯片实战测试场', '按顺序装入 3 块算法芯片并设定分支方向，点「⚡ 合闸通电试跑」看小折在上方 1–100 跑道实战！');
      renderS2ChipDock();
    } else {
      setQuestBanner('/static/assets/bust_xiaonan.png', '第二章已突破 · 获得监控时间线索！', '三步二分芯片实战全通！云端查出异常取件发生在 08:00–20:00，快进第三章抓真相！');
      $('actionDock').innerHTML = '<div style="background:rgba(21,89,64,0.92);color:#E8FFF5;border:1.5px solid #72E0B5;border-radius:11px;padding:7px 12px;font-size:13px;font-weight:800">✅ 云端总库任务全部达成！</div>'
        + '<button type="button" class="btn green focus-ring" id="s2GoS3Btn">前往 ③ 监控剪辑室 →</button>';
      $('actionDock').classList.remove('hidden');
      $('s2GoS3Btn').onclick = function () { switchView('S3'); };
    }
  }

  function renderS2RaceDock() {
    var s2 = state.stations.S2;
    $('actionDock').innerHTML = ''
      + '<div style="background:rgba(30,21,15,0.9);color:#FFEED4;border:1.5px solid rgba(224,178,108,0.6);border-radius:11px;padding:7px 13px;font-size:13px;font-weight:800">'
      + '  🛹 瞄准单号 <b style="color:#F7B764;font-size:15px">' + state.s2.aimNum + '</b>　|　剩余橙区 <b>' + s2.lo + '～' + s2.hi + '</b>　|　已用 <b>' + (s2.steps || []).length + ' 步</b>'
      + '</div>'
      + '<div style="display:flex;gap:8px;align-items:center">'
      + '  <button type="button" class="btn dark" id="s2NudgeL">-5</button>'
      + '  <button type="button" class="btn primary focus-ring" id="s2BoostBtn">⚡ 磁浮折半冲刺（' + state.s2.aimNum + '）</button>'
      + '  <button type="button" class="btn dark" id="s2NudgeR">+5</button>'
      + '</div>';
    $('actionDock').classList.remove('hidden');
    $('s2NudgeL').onclick = function () { state.s2.aimNum = clamp(state.s2.aimNum - 5, s2.lo, s2.hi); renderS2RaceDock(); };
    $('s2NudgeR').onclick = function () { state.s2.aimNum = clamp(state.s2.aimNum + 5, s2.lo, s2.hi); renderS2RaceDock(); };
    $('s2BoostBtn').onclick = function () { fireS2Boost(state.s2.aimNum); };
  }

  function fireS2Boost(guess) {
    if (state.busy || s2Phase() !== 'race') return;
    state.busy = true;
    var tr = s2TrackRect();
    var gx = tr.x + ((guess - 1) / 999) * tr.w;
    playSfx('laser');
    state.s2.slashFx = { x: gx, t: 0.45 };
    api('/api/s2/guess', {
      method: 'POST',
      body: JSON.stringify({ studentId: state.profile.studentId, guess: guess })
    }).then(function (r) {
      state.busy = false;
      if (r.status !== 200) return;
      var d = r.data;
      if (d.profile) state.profile = d.profile;
      if (d.stations) state.stations = d.stations;
      syncHud();
      if (!d.ok) {
        spawnFloat(gx, tr.y - 18, d.message, '#FFA29B');
        showErrorCoachModal({
          face: '/static/assets/bust_xiaonan.png',
          speaker: '小南 · 赛道区间越界提醒',
          title: '⚠️ 滑板冲出亮橙有效区间！',
          summary: '你点击的位置落在已经排除的深蓝区啦！',
          what: d.message,
          why: '每次比较后，不符合条件的一半区间已经可以彻底舍弃；继续在蓝色排除区里查找只会白白浪费步数。',
          fix: '请把瞄准游标移动到当前亮橙色区间 ' + state.stations.S2.lo + '～' + state.stations.S2.hi + ' 的正中间附近再冲刺！'
        });
        return;
      }
      if (d.result === 'hit') {
        playSfx('ok');
        spawnBurst(gx, tr.y + 30, '#72E0B5', 34);
        spawnFloat(CW / 2, 250, '🏁 冲线！小慢才刚翻到第 ' + d.slowPos + ' 条！', '#87F0C5');
        setTimeout(function () {
          refreshS2UI();
          showProgressSpotlight({
            tone: 'ok',
            face: '/static/assets/bust_xiaonan.png',
            tag: '🏁 重要进度推进 · 进入规模暴走实验',
            title: '极速飙赢小慢！现在把推杆一路拉到「1 亿条」！',
            text: '你只用 ' + (state.stations.S2.steps || []).length + ' 步就在 1000 条中冲线！点击画面中央的「1 亿条」档位，见证顺序查找与二分法的惊人差距！',
            ctaLabel: '🔥 立刻拉满 1 亿条',
            onCta: function () { selectS2Scale(100000000); }
          });
        }, 550);
      } else {
        if (d.isLegalHalf) state.s2.combo += 1; else state.s2.combo = 0;
        var sk2 = getEquipped().tool || '';
        var spCol2 = sk2 === 'tool_aurora' ? '#C084FC' : (sk2 === 'tool_golden' ? '#FDE047' : (d.isLegalHalf ? '#FFD166' : '#FF9E64'));
        spawnBurst(gx, tr.y + 30, spCol2, d.isLegalHalf ? 24 : 12);
        var txt = (d.result === 'small' ? '小了 → 往右！' : '大了 → 往左！') + (d.isLegalHalf ? (' ÷2 腰斩 ×' + state.s2.combo) : (' 排掉 ' + d.step.eliminated));
        spawnFloat(gx, tr.y - 20, txt, d.isLegalHalf ? '#FFE082' : '#FFB88C');
        state.s2.aimNum = clamp(state.s2.aimNum, state.stations.S2.lo, state.stations.S2.hi);
        renderS2RaceDock();
      }
      notifyHostView();
    });
  }

  function selectS2Scale(n) {
    state.s2.scale = n;
    if (state.s2.visitedScales.indexOf(n) < 0) state.s2.visitedScales.push(n);
    playSfx(n === 100000000 ? 'err' : 'click');
    if (n === 100000000) {
      spawnSmoke(340, 210, 12);
      spawnFloat(340, 165, '💨 顺序找要 3.2 年！小慢投降啦！', '#FFA29B');
      spawnFloat(920, 165, '⚡ 二分法不到 27 秒！', '#87F0C5');
    }
    renderS2ScaleJrpg();
  }

  function renderS2ScaleJrpg() {
    var sq = state.stations.prompts.S2.scaleQuestion;
    var reached100m = state.s2.visitedScales.indexOf(100000000) >= 0;
    if (!reached100m) {
      $('jrpgBar').innerHTML = ''
        + '<div class="jrpg-top">'
        + '  <img class="jrpg-face blue" src="/static/assets/bust_xiaoman.png" alt="小慢">'
        + '  <div style="flex:1">'
        + '    <span class="jrpg-name blue">小慢 · 规模暴走测试台</span>'
        + '    <p class="jrpg-line">快点击上方推杆，把数据规模从「1 千条」一路推到「<b>1 亿条</b>」，看看我和你的差距有多离谱！</p>'
        + '  </div>'
        + '</div>'
        + '<div class="jrpg-foot">'
        + '  <span class="jrpg-fb">当前档位：' + state.s2.scale.toLocaleString() + ' 条（请拉到 1 亿条解锁总结）</span>'
        + '  <button type="button" class="btn primary focus-ring" id="s2Push100mBtn">🔥 一键拉满 1 亿条！</button>'
        + '</div>';
      $('jrpgBar').classList.add('show');
      $('s2Push100mBtn').onclick = function () { selectS2Scale(100000000); };
      return;
    }

    $('jrpgBar').innerHTML = ''
      + '<div class="jrpg-top">'
      + '  <img class="jrpg-face" src="/static/assets/bust_xiaonan.png" alt="小南">'
      + '  <div style="flex:1">'
      + '    <span class="jrpg-name">小南 · 规模效率结论</span>'
      + '    <p class="jrpg-line">' + esc(sq.prompt) + '</p>'
      + '  </div>'
      + '</div>'
      + '<div class="jrpg-choices">'
      + sq.options.map(function (o) {
          return '<button type="button" class="jrpg-opt" data-so="' + esc(o.id) + '">' + esc(o.text) + '</button>';
        }).join('')
      + '</div>'
      + '<div class="jrpg-foot"><span class="jrpg-fb ' + (state.s2.scaleFb ? 'err' : '') + '">' + esc(state.s2.scaleFb || '选出最符合数据的结论，解锁三步芯片测试场！') + '</span></div>';
    $('jrpgBar').classList.add('show');
    Array.prototype.forEach.call($('jrpgBar').querySelectorAll('[data-so]'), function (btn) {
      btn.onclick = function () {
        var ch = this.getAttribute('data-so');
        api('/api/s2/scale_answer', {
          method: 'POST',
          body: JSON.stringify({ studentId: state.profile.studentId, choice: ch, visitedScales: state.s2.visitedScales })
        }).then(function (r) {
          if (r.status !== 200) return;
          if (r.data.profile) state.profile = r.data.profile;
          if (r.data.stations) state.stations = r.data.stations;
          syncHud();
          if (r.data.ok) {
            playSfx('ok');
            showProgressSpotlight({
              tone: 'ok',
              face: '/static/assets/bust_xiaonan.png',
              tag: '🔧 重要进度解锁 · 三步算法芯片装配台开启',
              title: '数据规模规律掌握！现在装配小折的「三步二分芯片」！',
              text: '请按规范算法顺序点击装入 3 块芯片，并设定“中点 > 目标”与“否则”的分支方向，再点「⚡ 合闸通电试跑」！',
              autoMs: 5200
            });
            refreshS2UI();
          } else {
            state.s2.scaleFb = r.data.message;
            renderS2ScaleJrpg();
            showErrorCoachModal({
              face: '/static/assets/bust_xiaonan.png',
              speaker: '小南 · 数据规模与算法效率原理解析',
              title: '⚠️ 结论选偏了，对照 1 亿条实测数据再看一眼！',
              summary: '观察上方两个仪表盘：当数据扩大到 1 亿时，两种算法所需次数的增长速度截然不同！',
              what: r.data.message,
              why: '按教材第 61 页对比：顺序查找的最坏次数随数据规模 N 线性增长（1 亿条需 1 亿次，约 3.2 年）；二分法每次将范围折半，最坏次数仅按对数缓慢增长（1 亿条最多只需 27 次）。数据规模越大，二分法的效率优势越惊人！',
              fix: '关闭弹窗后，回到下方选出体现“数据规模越大，折半算法节省时间越惊人”的正确结论！'
            });
          }
          notifyHostView();
        });
      };
    });
  }

  function renderS2ChipDock() {
    var blocks = state.stations.prompts.S2.chipBlocks;
    var blockMap = {};
    blocks.forEach(function (b) { blockMap[b.id] = b; });

    var slotsHtml = [0, 1, 2].map(function (idx) {
      var bid = state.s2.chipOrder[idx];
      var cls = 'chip-socket' + (bid ? ' filled' : '') + (state.s2.faultSlot === idx ? ' fault' : '');
      if (!bid) {
        return '<div class="' + cls + '" data-slot="' + idx + '">'
          + '<b style="color:#F7B764">步骤槽 ①②③'.replace('①②③', ['①', '②', '③'][idx]) + '</b>'
          + '<span>点击下方算法芯片装入此槽…</span></div>';
      }
      var b = blockMap[bid] || { title: bid, sub: '' };
      var branchHtml = '';
      if (bid === 'split_half') {
        branchHtml = '<div style="margin-top:4px;display:flex;flex-direction:column;gap:4px;font-size:11.5px">'
          + '<label style="display:flex;align-items:center;gap:4px">中点 &gt; 目标 → '
          + '  <select class="chip-select" id="chipGtSel">'
          + '    <option value=""' + (state.s2.gtBranch === '' ? ' selected' : '') + '>请选择方向</option>'
          + '    <option value="smaller"' + (state.s2.gtBranch === 'smaller' ? ' selected' : '') + '>查较小的一半</option>'
          + '    <option value="larger"' + (state.s2.gtBranch === 'larger' ? ' selected' : '') + '>查较大的一半</option>'
          + '  </select></label>'
          + '<label style="display:flex;align-items:center;gap:4px">否则（中点 &lt; 目标）→ '
          + '  <select class="chip-select" id="chipLtSel">'
          + '    <option value=""' + (state.s2.ltBranch === '' ? ' selected' : '') + '>请选择方向</option>'
          + '    <option value="larger"' + (state.s2.ltBranch === 'larger' ? ' selected' : '') + '>查较大的一半</option>'
          + '    <option value="smaller"' + (state.s2.ltBranch === 'smaller' ? ' selected' : '') + '>查较小的一半</option>'
          + '  </select></label>'
          + '</div>';
      }
      return '<div class="' + cls + '" data-slot="' + idx + '">'
        + '<div style="display:flex;justify-content:space-between;align-items:center">'
        + '  <b style="color:#FFE1A8">' + ['①', '②', '③'][idx] + ' ' + esc(b.title) + '</b>'
        + '  <button type="button" data-eject="' + idx + '" style="background:rgba(255,255,255,0.16);color:#FFF;border-radius:6px;padding:1px 6px;font-size:11px">取出</button>'
        + '</div>'
        + (branchHtml || ('<span style="font-size:11.5px;color:#DCEAF7">' + esc(b.sub) + '</span>'))
        + '</div>';
    }).join('');

    var poolHtml = blocks.map(function (b) {
      var used = state.s2.chipOrder.indexOf(b.id) >= 0;
      return '<button type="button" class="chip-cartridge" data-pick-chip="' + esc(b.id) + '"' + (used ? ' disabled' : '') + '>'
        + '<div>🧩 ' + esc(b.title) + '</div>'
        + '<div style="font-size:11px;color:#D6C0A0;font-weight:600;margin-top:2px">' + esc(b.sub) + '</div>'
        + '</button>';
    }).join('');

    var ready = state.s2.chipOrder.length === 3 && state.s2.gtBranch !== '' && state.s2.ltBranch !== '';
    $('chipDock').innerHTML = ''
      + '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">'
      + '  <span style="font-size:13px;font-weight:900;color:#F7B764">🔧 三步二分算法芯片装配台（装好后通电，看上方跑道小折实跑 23 / 50 / 82 三关）</span>'
      + '  <div style="display:flex;gap:8px">'
      + '    <button type="button" class="btn dark" id="chipClearBtn" style="min-height:32px;padding:0 11px;font-size:12.5px">清空重装</button>'
      + '    <button type="button" class="btn primary' + (ready ? ' focus-ring' : '') + '" id="chipRunBtn" style="min-height:34px;padding:0 16px;font-size:13px"' + (ready ? '' : ' disabled') + '>⚡ 合闸通电试跑！</button>'
      + '  </div>'
      + '</div>'
      + '<div class="chip-slots-row">' + slotsHtml + '</div>'
      + '<div class="chip-pool-row">' + poolHtml + '</div>'
      + (state.s2.chipFb ? ('<div class="jrpg-fb ' + esc(state.s2.chipFbTone) + '">' + esc(state.s2.chipFb) + '</div>') : '');
    $('chipDock').classList.add('show');

    Array.prototype.forEach.call($('chipDock').querySelectorAll('[data-pick-chip]'), function (btn) {
      btn.onclick = function () {
        if (state.s2.chipOrder.length >= 3) return;
        state.s2.chipOrder.push(this.getAttribute('data-pick-chip'));
        state.s2.faultSlot = -1;
        state.s2.chipFb = '';
        playSfx('click');
        renderS2ChipDock();
      };
    });
    Array.prototype.forEach.call($('chipDock').querySelectorAll('[data-eject]'), function (btn) {
      btn.onclick = function () {
        var idx = Number(this.getAttribute('data-eject'));
        state.s2.chipOrder.splice(idx, 1);
        state.s2.faultSlot = -1;
        playSfx('click');
        renderS2ChipDock();
      };
    });
    if ($('chipGtSel')) $('chipGtSel').onchange = function () { state.s2.gtBranch = this.value; renderS2ChipDock(); };
    if ($('chipLtSel')) $('chipLtSel').onchange = function () { state.s2.ltBranch = this.value; renderS2ChipDock(); };
    $('chipClearBtn').onclick = function () {
      state.s2.chipOrder = [];
      state.s2.gtBranch = '';
      state.s2.ltBranch = '';
      state.s2.faultSlot = -1;
      state.s2.chipFb = '';
      state.s2.botAnim = null;
      renderS2ChipDock();
    };
    $('chipRunBtn').onclick = runS2ChipSim;
  }

  function runS2ChipSim() {
    if (state.busy) return;
    state.busy = true;
    playSfx('laser');
    api('/api/s2/chip_run', {
      method: 'POST',
      body: JSON.stringify({
        studentId: state.profile.studentId,
        order: state.s2.chipOrder,
        gtBranch: state.s2.gtBranch,
        ltBranch: state.s2.ltBranch
      })
    }).then(function (r) {
      state.busy = false;
      if (r.status !== 200) return;
      var d = r.data;
      if (d.profile) state.profile = d.profile;
      if (d.stations) state.stations = d.stations;
      state.s2.lastChipRun = d;
      syncHud();
      notifyHostView();

      if (d.faultType === 'order') {
        state.s2.faultSlot = d.faultSlot != null ? d.faultSlot : 0;
        state.s2.chipFb = '⚡ 通电故障：' + d.message;
        state.s2.chipFbTone = 'err';
        state.s2.botAnim = { orderCrash: true, timer: 1.1, msg: d.message };
        spawnBurst(CW / 2, 195, '#FF5C58', 24);
        renderS2ChipDock();
        showErrorCoachModal({
          face: '/static/assets/bust_xiaonan.png',
          speaker: '小南 · 三步算法执行顺序诊断',
          title: '💥 芯片顺序装反，机器人通电卡死！',
          summary: '算法必须按严格的先后顺序执行，标红的槽位顺序不对导致小折无法正常运行！',
          what: d.message,
          why: '按教材第 61 页规范描述，二分法猜数算法由三个有序步骤组成：①先取中间位置的数与目标数比较（相等则成功）；②不相等则以中点为界分成两半并按大小选定新范围；③重复以上两步直至找到满足条件的数。',
          fix: '请点标红槽位右上角的「取出」或「清空重装」，按“先比较 → 再分半 → 最后重复”的逻辑重新装入三块芯片！'
        });
        return;
      }

      // Animate mini-robot actually zipping across the Canvas 1–100 runway!
      state.s2.faultSlot = -1;
      state.s2.chipFb = d.ok ? '⚡ 通电中！观察上方小折连续冲刺 23 / 50 / 82 三关…' : '⚡ 通电中！看小折在上方跑道上的实际走向…';
      state.s2.chipFbTone = d.ok ? 'ok' : 'err';
      renderS2ChipDock();

      state.s2.botAnim = {
        cases: d.cases || [],
        ok: !!d.ok,
        finalMsg: d.message,
        caseIdx: 0,
        stepIdx: 0,
        timer: 0,
        posVal: 50,
        crashed: false,
        done: false
      };
    });
  }

  /* ==================== SCENE: S3 (CRT Monitor + 35mm Filmstrip + Scissors) ==================== */
  function s3FilmRect() { return { x: 100, y: 472, w: 1080, h: 92 }; }
  function s3MinToX(m) {
    var fr = s3FilmRect();
    return fr.x + ((m - 480) / 720) * fr.w;
  }
  function s3XToMin(x) {
    var fr = s3FilmRect();
    var ratio = clamp((x - fr.x) / fr.w, 0, 1);
    return Math.round((480 + ratio * 720) / 15) * 15;
  }

  function initS3RoomState() {
    var s3 = state.stations.S3;
    state.s3.triadStep = 0;
    state.s3.triadFb = '';
    state.s3.scrubMin = Math.round(((s3.loMin + s3.hiMin) / 2) / 15) * 15;
    state.s3.pending = s3.pendingInspectMin != null ? {
      minute: s3.pendingInspectMin,
      timeStr: minToStr(s3.pendingInspectMin),
      stillThere: !!s3.pendingStillThere,
      leftRange: minToStr(s3.loMin) + '–' + minToStr(s3.pendingInspectMin),
      rightRange: minToStr(s3.pendingInspectMin) + '–' + minToStr(s3.hiMin)
    } : null;
    state.s3.hoverCut = '';
    state.s3.replayAnim = null;
    state.s3.fallingStrip = null;
    state.s3.wrapFb = '';
    state.s3.caughtTheaterShown = !!s3.found;
  }

  function refreshS3UI() {
    if (state.view !== 'S3') return;
    var s3 = state.stations.S3;
    $('jrpgBar').classList.remove('show');
    $('actionDock').classList.add('hidden');

    if (!s3.triadDone) {
      setQuestBanner('/static/assets/bust_axing.png', '第三章 · 迁移三要素（' + (state.s3.triadStep + 1) + '/3）', '把猜数二分法迁移到 12 小时监控室！先理清三要素，解锁胶片剪辑台！');
      renderS3TriadJrpg();
      return;
    }

    if (!s3.found) {
      if (state.s3.pending) {
        setQuestBanner(
          '/static/assets/bust_xiaonan.png',
          '定格画面：' + state.s3.pending.timeStr + (state.s3.pending.stillThere ? '（盲盒仍在柜里！）' : '（10 号柜已空！）'),
          '直接点击胶片上方悬停的左/右银色剪刀，剪掉不可能发生错拿的那一半时间！'
        );
      } else {
        setQuestBanner(
          '/static/assets/bust_xiaonan.png',
          '第三章 · 监控胶片剪辑台（当前 ' + minToStr(s3.loMin) + '–' + minToStr(s3.hiMin) + '，剩 ' + s3.battery + ' 格电）',
          '点击或拖动下方 35mm 橙色胶片把播放头对准正中间，按「📺 定格查看画面」！'
        );
      }
      renderS3ActionDock();
      return;
    }

    if (!s3.explainDone) {
      setQuestBanner('/static/assets/bust_axing.png', '破案啦！小慢抱走了 10 号盲盒！', '最后完成 1 道结案总结，立刻解锁全班分层考核！');
      renderS3WrapJrpg();
      return;
    }

    setQuestBanner('/static/assets/bust_xiaonan.png', '全站破案大捷！分层考核已开启！', '你已用二分法完整攻破三章追查，快去分层考核验收本领、解锁声呐寻箱吧！');
    $('actionDock').innerHTML = '<div style="background:rgba(21,89,64,0.92);color:#E8FFF5;border:1.5px solid #72E0B5;border-radius:11px;padding:7px 12px;font-size:13px;font-weight:800">🏆 三章追查全部通关！</div>'
      + '<button type="button" class="btn primary focus-ring" id="s3GoExamBtn">前往 📋 分层考核 →</button>';
    $('actionDock').classList.remove('hidden');
    $('s3GoExamBtn').onclick = function () { switchView('EXAM'); };
  }

  function renderS3TriadJrpg() {
    var slots = state.stations.prompts.S3.triad;
    var slot = slots[state.s3.triadStep] || slots[0];
    var picked = state.s3.triadAns[slot.key] || '';
    $('jrpgBar').innerHTML = ''
      + '<div class="jrpg-top">'
      + '  <img class="jrpg-face blue" src="/static/assets/bust_axing.png" alt="阿星">'
      + '  <div style="flex:1">'
      + '    <span class="jrpg-name blue">阿星 · 监控迁移三要素（第 ' + (state.s3.triadStep + 1) + ' / 3 拍）</span>'
      + '    <p class="jrpg-line">在 12 小时监控录像追查中，我们的「<b>' + esc(slot.label) + '</b>」应该是什么？</p>'
      + '  </div>'
      + '</div>'
      + '<div class="jrpg-choices">'
      + slot.options.map(function (o) {
          return '<button type="button" class="jrpg-opt' + (picked === o.id ? ' picked' : '') + '" data-s3t="' + esc(o.id) + '">' + esc(o.text) + '</button>';
        }).join('')
      + '</div>'
      + '<div class="jrpg-foot">'
      + '  <span class="jrpg-fb ' + (state.s3.triadFb ? 'err' : '') + '">' + esc(state.s3.triadFb || '注意区分“数字大小”与“监控画面状态”哦！') + '</span>'
      + '  ' + (state.s3.triadStep > 0 ? '<button type="button" class="btn dark" id="s3TriadBack">← 上一拍</button>' : '')
      + '</div>';
    $('jrpgBar').classList.add('show');
    if ($('s3TriadBack')) $('s3TriadBack').onclick = function () { state.s3.triadStep -= 1; state.s3.triadFb = ''; renderS3TriadJrpg(); };
    Array.prototype.forEach.call($('jrpgBar').querySelectorAll('[data-s3t]'), function (btn) {
      btn.onclick = function () {
        state.s3.triadAns[slot.key] = this.getAttribute('data-s3t');
        state.s3.triadFb = '';
        playSfx('click');
        if (state.s3.triadStep < 2) {
          state.s3.triadStep += 1;
          refreshS3UI();
        } else {
          api('/api/s3/triad', {
            method: 'POST',
            body: JSON.stringify({ studentId: state.profile.studentId, answers: state.s3.triadAns })
          }).then(function (r) {
            if (r.status !== 200) return;
            if (r.data.profile) state.profile = r.data.profile;
            if (r.data.stations) state.stations = r.data.stations;
            syncHud();
            if (r.data.ok) {
              playSfx('ok');
              showProgressSpotlight({
                tone: 'ok',
                face: '/static/assets/bust_axing.png',
                tag: '🎬 重要进度解锁 · 监控剪辑台通电启动',
                title: '迁移三要素正确！现在拨动胶片正中间定格查看！',
                text: '监控机只剩 6 格电，把下方 35mm 胶片播放头移到当前橙段正中间，按下「📺 定格快门」！',
                autoMs: 5000
              });
              state.s3.scrubMin = Math.round(((state.stations.S3.loMin + state.stations.S3.hiMin) / 2) / 15) * 15;
              refreshS3UI();
            } else {
              var wk = (r.data.wrongKeys && r.data.wrongKeys[0]) || 'object';
              var wIdx = slots.findIndex(function (s) { return s.key === wk; });
              state.s3.triadStep = wIdx >= 0 ? wIdx : 0;
              state.s3.triadFb = r.data.message;
              refreshS3UI();
              showErrorCoachModal({
                face: '/static/assets/bust_axing.png',
                speaker: '阿星 · 二分法生活迁移原理解析',
                title: '⚠️ 监控迁移三要素有偏差，已跳回需修正的一拍！',
                summary: '把二分法迁移到 12 小时录像时，范围和判断依据都要跟着生活问题变哦！',
                what: r.data.message,
                why: '按教材第 61 页学习活动 3：只要问题满足“有序区间 + 单调判断依据”，就可以迁移二分法。查监控的查找对象是“错拿发生时刻”，有序范围是按时间先后排列的“08:00–20:00 时间轴”，判断条件是画面里箱子“还在”还是“已不在”。',
                fix: '请关闭弹窗，回到下方对应一拍，选出符合监控录像真实情境的那一项！'
              });
            }
            notifyHostView();
          });
        }
      };
    });
  }

  function renderS3ActionDock() {
    var s3 = state.stations.S3;
    if (state.s3.pending) {
      var p = state.s3.pending;
      $('actionDock').innerHTML = ''
        + '<div style="background:rgba(30,21,15,0.9);color:#FFEED4;border:1.5px solid #E0B26C;border-radius:11px;padding:7px 12px;font-size:13px;font-weight:800">'
        + '  ✂️ 点上方胶片剪刀，或点右侧按钮决定剪掉哪半卷录像！</div>'
        + '<div style="display:flex;gap:8px">'
        + '  <button type="button" class="btn primary" id="s3CutLBtn">✂️ 剪掉前半段（' + esc(p.leftRange) + '）</button>'
        + '  <button type="button" class="btn blue" id="s3CutRBtn">✂️ 剪掉后半段（' + esc(p.rightRange) + '）</button>'
        + '</div>';
      $('actionDock').classList.remove('hidden');
      $('s3CutLBtn').onclick = function () { doS3Cut('left'); };
      $('s3CutRBtn').onclick = function () { doS3Cut('right'); };
      return;
    }

    $('actionDock').innerHTML = ''
      + '<div style="background:rgba(30,21,15,0.9);color:#FFEED4;border:1.5px solid rgba(224,178,108,0.6);border-radius:11px;padding:7px 12px;font-size:13px;font-weight:800">'
      + '  🎞 播放头 <b style="color:#F7B764;font-size:15px">' + minToStr(state.s3.scrubMin) + '</b>　|　橙色待查 <b>' + minToStr(s3.loMin) + '–' + minToStr(s3.hiMin) + '</b>'
      + '</div>'
      + '<div style="display:flex;gap:8px;align-items:center">'
      + '  <button type="button" class="btn dark" id="s3Sub15">-15分</button>'
      + '  <button type="button" class="btn primary focus-ring" id="s3InspectBtn">📺 按下定格快门（' + minToStr(state.s3.scrubMin) + '）</button>'
      + '  <button type="button" class="btn dark" id="s3Add15">+15分</button>'
      + '</div>';
    $('actionDock').classList.remove('hidden');
    $('s3Sub15').onclick = function () { state.s3.scrubMin = clamp(state.s3.scrubMin - 15, s3.loMin, s3.hiMin); renderS3ActionDock(); };
    $('s3Add15').onclick = function () { state.s3.scrubMin = clamp(state.s3.scrubMin + 15, s3.loMin, s3.hiMin); renderS3ActionDock(); };
    $('s3InspectBtn').onclick = doS3Inspect;
  }

  function doS3Inspect() {
    if (state.busy || state.s3.pending) return;
    state.busy = true;
    playSfx('click');
    api('/api/s3/inspect', {
      method: 'POST',
      body: JSON.stringify({ studentId: state.profile.studentId, minute: state.s3.scrubMin })
    }).then(function (r) {
      state.busy = false;
      if (r.status !== 200) return;
      var d = r.data;
      if (d.profile) state.profile = d.profile;
      if (d.stations) state.stations = d.stations;
      syncHud();
      if (!d.ok) {
        spawnFloat(s3MinToX(state.s3.scrubMin), 445, '⚠️ 太靠边啦！拨到橙段正中间！', '#FFA29B');
        setQuestBanner('/static/assets/bust_axing.png', '电池告急提醒！', d.message);
        showErrorCoachModal({
          face: '/static/assets/bust_axing.png',
          speaker: '阿星 · 6 格电电池折半策略',
          title: '🔋 播放头太靠边，电池不够从头挨个查！',
          summary: '你刚才把播放头拨到了 ' + minToStr(state.s3.scrubMin) + '，偏离了当前橙色胶片的正中间！',
          what: d.message,
          why: '12 小时监控录像如果从头每隔半小时顺着翻需要 24 次，而备用电池只剩 6 格电。只有每次都定格当前剩余时间区间的中点，才能确保每一次查看都直接排除整整一半时间！',
          fix: '请拖动下方胶片播放头（或点 -15分/+15分 按钮），对准当前亮橙区间 ' + minToStr(state.stations.S3.loMin) + '–' + minToStr(state.stations.S3.hiMin) + ' 的正中间再按定格快门！',
          btnLabel: '我去拨回正中间 →'
        });
        return;
      }
      state.s3.shutterFlash = 1.0;
      state.s3.replayAnim = null;
      state.s3.pending = {
        minute: d.minute,
        timeStr: d.timeStr,
        stillThere: !!d.stillThere,
        leftRange: d.leftRange,
        rightRange: d.rightRange
      };
      playSfx('ok');
      showProgressSpotlight({
        tone: d.stillThere ? 'ok' : 'warn',
        face: '/static/assets/bust_xiaonan.png',
        tag: '📸 定格画面已出 · 下一步请落剪！',
        title: d.stillThere ? ('📦 ' + d.timeStr + ' 画面：盲盒还稳稳在 10 号柜！') : ('⚠️ ' + d.timeStr + ' 画面：10 号柜已经空了！'),
        text: '请看清当前画面状态，点击胶片上方悬停的左/右剪刀，把不可能发生错拿的那半卷录像剪掉！',
        autoMs: 4200
      });
      refreshS3UI();
      notifyHostView();
    });
  }

  function doS3Cut(side) {
    if (state.busy || !state.s3.pending) return;
    var s3Before = state.stations.S3;
    var cutLo = side === 'left' ? s3Before.loMin : state.s3.pending.minute;
    var cutHi = side === 'left' ? state.s3.pending.minute : s3Before.hiMin;
    state.busy = true;

    api('/api/s3/cut', {
      method: 'POST',
      body: JSON.stringify({ studentId: state.profile.studentId, side: side })
    }).then(function (r) {
      state.busy = false;
      if (r.status !== 200) return;
      var d = r.data;
      if (d.profile) state.profile = d.profile;
      if (d.stations) state.stations = d.stations;
      syncHud();
      notifyHostView();

      if (!d.ok && d.wrongCut) {
        state.s3.replayAnim = {
          frames: d.replayFrames || [],
          idx: 0,
          timer: 0,
          message: d.message
        };
        spawnFloat(CW / 2, 230, '⏪ 剪错半段！证据倒带打脸回放！', '#FFA29B');
        setQuestBanner('/static/assets/bust_axing.png', '⏪ 证据倒带提醒！', d.message);
        var stillNow = !!(state.s3.pending && state.s3.pending.stillThere);
        showErrorCoachModal({
          face: '/static/assets/bust_axing.png',
          speaker: '阿星 · 监控时间轴单调性原理解析',
          title: '✂️ 剪错半卷录像啦！快看 CRT 证据倒带！',
          summary: '如果按刚才那一剪留下这半段录像，案发瞬间会被你直接剪丢！',
          what: d.message,
          why: stillNow
            ? '时间轴具有单调先后性：既然中点时刻盲盒仍稳稳躺在柜里，说明在该时刻之前箱子一直没有丢失，错拿事件必然发生在该时刻之后，因此前半段可以放心排除。'
            : '时间轴具有单调先后性：既然中点时刻柜子已经空了，说明箱子早在这一时刻之前就被拿走了，之后的时间里柜子都会一直保持空着，因此后半段可以放心排除。',
          fix: '请关闭弹窗，先看一眼监视器里的红字倒带证据，再点击另一侧的银色剪刀重新落剪！',
          btnLabel: '看懂原理，重新落剪 →'
        });
        return;
      }
      if (!d.ok) return;

      // Success cut! Animate severed filmstrip tumbling away!
      playSfx('snip');
      var x1 = s3MinToX(cutLo);
      var x2 = s3MinToX(cutHi);
      var fr = s3FilmRect();
      state.s3.fallingStrip = {
        x: x1, y: fr.y, w: Math.max(24, x2 - x1), h: fr.h,
        vy: -90, rot: 0, vrot: side === 'left' ? -1.4 : 1.4,
        t: 0, label: minToStr(cutLo) + '–' + minToStr(cutHi)
      };
      spawnBurst((x1 + x2) / 2, fr.y + fr.h / 2, '#FFE082', 20);
      spawnFloat((x1 + x2) / 2, fr.y - 18, '✂️ 精准剪除一半！', '#87F0C5');
      state.s3.pending = null;
      state.s3.replayAnim = null;
      state.s3.scrubMin = Math.round(((state.stations.S3.loMin + state.stations.S3.hiMin) / 2) / 15) * 15;

      if (d.found && !state.s3.caughtTheaterShown) {
        state.s3.caughtTheaterShown = true;
        playSfx('ok');
        setTimeout(function () {
          showStory('S3_CAUGHT', false, function () { refreshS3UI(); });
        }, 550);
      } else {
        refreshS3UI();
      }
    });
  }

  function renderS3WrapJrpg() {
    var wq = state.stations.prompts.S3.wrapQuestion;
    $('jrpgBar').innerHTML = ''
      + '<div class="jrpg-top">'
      + '  <img class="jrpg-face" src="/static/assets/bust_xiaonan.png" alt="小南">'
      + '  <div style="flex:1">'
      + '    <span class="jrpg-name">小南 · 结案报告盖章</span>'
      + '    <p class="jrpg-line">' + esc(wq.prompt) + '</p>'
      + '  </div>'
      + '</div>'
      + '<div class="jrpg-choices">'
      + wq.options.map(function (o) {
          return '<button type="button" class="jrpg-opt" data-wo="' + esc(o.id) + '">' + esc(o.text) + '</button>';
        }).join('')
      + '</div>'
      + '<div class="jrpg-foot"><span class="jrpg-fb ' + (state.s3.wrapFb ? 'err' : '') + '">' + esc(state.s3.wrapFb || '选出正确答案盖章结案，立即解锁全班分层考核！') + '</span></div>';
    $('jrpgBar').classList.add('show');
    Array.prototype.forEach.call($('jrpgBar').querySelectorAll('[data-wo]'), function (btn) {
      btn.onclick = function () {
        var ch = this.getAttribute('data-wo');
        api('/api/s3/wrap', {
          method: 'POST',
          body: JSON.stringify({ studentId: state.profile.studentId, choice: ch })
        }).then(function (r) {
          if (r.status !== 200) return;
          if (r.data.profile) state.profile = r.data.profile;
          if (r.data.stations) state.stations = r.data.stations;
          syncHud();
          notifyHostView();
          if (r.data.ok) {
            $('jrpgBar').classList.remove('show');
            hideProgressSpotlight();
            showCelebrate(
              '🏆',
              '全站破案大捷！分层考核已开启！',
              '你从百格激光墙、云端 1 亿飙车到 12 小时监控剪辑，完整驾驭了二分查找！基础考核达 80% 还能再领 +100 🪙 并解锁操场声呐寻箱！',
              '前往 📋 分层考核 →',
              function () { switchView('EXAM'); },
              100
            );
          } else {
            state.s3.wrapFb = r.data.message;
            renderS3WrapJrpg();
            showErrorCoachModal({
              face: '/static/assets/bust_xiaonan.png',
              speaker: '小南 · 二分迁移核心原理',
              title: '⚠️ 结案总结再核对一下！',
              summary: '回想一下刚才我们只用 4～5 刀就查完 12 小时监控的真正秘密！',
              what: r.data.message,
              why: '先查看 14:00（08:00–20:00 的正中点），依据“箱子还在/已不在”立刻就能判断案发发生在前半段还是后半段，从而一次剪除整整一半（6 小时）的无关录像，这正是二分法折半提速的本质。',
              fix: '关闭弹窗，回到下方对话框选出准确说明“看正中间一次剪掉一半时间”的结案结论！'
            });
          }
        });
      };
    });
  }

  /* ==================== Canvas Input Handling (Mouse + Keyboard) ==================== */
  canvas.addEventListener('mousemove', function (e) {
    var pt = canvasXY(e);
    if (state.view === 'HUB') {
      var found = null;
      for (var i = 0; i < HUB_SPOTS.length; i++) {
        var s = HUB_SPOTS[i];
        var sx = s.id === 'XIAOMAN' ? state.hub.xiaomanX : s.x;
        if (Math.abs(pt.x - sx) <= s.rx && Math.abs(pt.y - s.y) <= s.ry) { found = s; break; }
      }
      state.hub.hoverSpot = found;
      canvas.style.cursor = found ? 'pointer' : 'crosshair';
    } else if (state.view === 'S1') {
      var s1 = state.stations && state.stations.S1;
      if (!s1) return;
      var lv = s1LeverRect();
      state.s1.leverHover = (pt.x >= lv.x && pt.x <= lv.x + lv.w && pt.y >= lv.y && pt.y <= lv.y + lv.h);
      var hitNum = null;
      for (var n = 1; n <= 100; n++) {
        var r = s1LockerRect(n);
        if (pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h) {
          hitNum = n;
          break;
        }
      }
      state.s1.hoverNum = hitNum;
      if (hitNum && hitNum >= s1.lo && hitNum <= s1.hi && !s1.found) {
        state.s1.aimNum = hitNum;
        state.s1.xiaonanX = clamp(pt.x, 190, 1020);
        renderS1ActionDock();
      }
      canvas.style.cursor = (hitNum || state.s1.leverHover) ? 'pointer' : 'default';
    } else if (state.view === 'S2') {
      var ph = s2Phase();
      if (ph === 'race') {
        var tr = s2TrackRect();
        if (state.s2.dragging || (pt.x >= tr.x && pt.x <= tr.x + tr.w && pt.y >= tr.y - 35 && pt.y <= tr.y + tr.h + 25)) {
          var s2 = state.stations.S2;
          var raw = Math.round(1 + clamp((pt.x - tr.x) / tr.w, 0, 1) * 999);
          state.s2.aimNum = clamp(raw, s2.lo, s2.hi);
          renderS2RaceDock();
          canvas.style.cursor = 'pointer';
        } else {
          canvas.style.cursor = 'default';
        }
      } else if (ph === 'scale') {
        var hn = -1;
        for (var idx = 0; idx < 4; idx++) {
          var nr = s2NotchRect(idx);
          if (pt.x >= nr.x && pt.x <= nr.x + nr.w && pt.y >= nr.y && pt.y <= nr.y + nr.h) { hn = idx; break; }
        }
        state.s2.hoverNotch = hn;
        canvas.style.cursor = hn >= 0 ? 'pointer' : 'default';
      } else {
        canvas.style.cursor = 'default';
      }
    } else if (state.view === 'S3') {
      var s3 = state.stations && state.stations.S3;
      if (!s3 || !s3.triadDone || s3.found) { canvas.style.cursor = 'default'; return; }
      var fr = s3FilmRect();
      if (state.s3.pending) {
        var midX = s3MinToX(state.s3.pending.minute);
        var loX = s3MinToX(s3.loMin);
        var hiX = s3MinToX(s3.hiMin);
        if (pt.y >= fr.y - 70 && pt.y <= fr.y + fr.h + 10) {
          if (pt.x >= loX && pt.x < midX) state.s3.hoverCut = 'left';
          else if (pt.x >= midX && pt.x <= hiX) state.s3.hoverCut = 'right';
          else state.s3.hoverCut = '';
        } else {
          state.s3.hoverCut = '';
        }
        canvas.style.cursor = state.s3.hoverCut ? 'pointer' : 'default';
      } else if (state.s3.dragging || (pt.x >= fr.x && pt.x <= fr.x + fr.w && pt.y >= fr.y - 25 && pt.y <= fr.y + fr.h + 15)) {
        if (state.s3.dragging) {
          state.s3.scrubMin = clamp(s3XToMin(pt.x), s3.loMin, s3.hiMin);
          renderS3ActionDock();
        }
        canvas.style.cursor = 'ew-resize';
      } else {
        canvas.style.cursor = 'default';
      }
    }
  });

  canvas.addEventListener('mousedown', function (e) {
    var pt = canvasXY(e);
    if (state.view === 'HUB') {
      if (state.hub.dialog) return;
      if (state.hub.hoverSpot) {
        var sp = state.hub.hoverSpot;
        state.hub.tx = sp.id === 'XIAOMAN' ? clamp(state.hub.xiaomanX - 85, 240, 1040) : sp.standX;
        state.hub.ty = sp.standY;
        state.hub.pendingTarget = sp;
        state.hub.clickRipple = { x: state.hub.tx, y: state.hub.ty, t: 0.55 };
        playSfx('click');
        return;
      }
      state.hub.tx = clamp(pt.x, 225, 1085);
      state.hub.ty = clamp(pt.y, 325, 625);
      state.hub.pendingTarget = null;
      state.hub.clickRipple = { x: state.hub.tx, y: state.hub.ty, t: 0.55 };
      return;
    }

    if (state.view === 'S1') {
      var s1 = state.stations && state.stations.S1;
      if (!s1 || (state.s1.jrpgMode && state.s1.jrpgMode !== 'contrast')) return;
      if (state.s1.jrpgMode === 'contrast') {
        state.s1.contrast = null;
        state.s1.jrpgMode = '';
        $('jrpgBar').classList.remove('show');
      }
      if (state.s1.leverHover && state.s1.unsortedMode && !s1.unsortedTested) {
        triggerS1UnsortedShot(50);
        return;
      }
      if (state.s1.hoverNum) {
        fireS1Pulse(state.s1.hoverNum);
      }
      return;
    }

    if (state.view === 'S2') {
      var ph = s2Phase();
      if (ph === 'race') {
        var tr = s2TrackRect();
        if (pt.x >= tr.x && pt.x <= tr.x + tr.w && pt.y >= tr.y - 35 && pt.y <= tr.y + tr.h + 25) {
          var s2 = state.stations.S2;
          state.s2.aimNum = clamp(Math.round(1 + ((pt.x - tr.x) / tr.w) * 999), s2.lo, s2.hi);
          state.s2.dragging = true;
          renderS2RaceDock();
          fireS2Boost(state.s2.aimNum);
        }
      } else if (ph === 'scale') {
        for (var idx = 0; idx < 4; idx++) {
          var nr = s2NotchRect(idx);
          if (pt.x >= nr.x && pt.x <= nr.x + nr.w && pt.y >= nr.y && pt.y <= nr.y + nr.h) {
            selectS2Scale(S2_SCALES[idx].n);
            break;
          }
        }
      }
      return;
    }

    if (state.view === 'S3') {
      var s3 = state.stations && state.stations.S3;
      if (!s3 || !s3.triadDone || s3.found) return;
      if (state.s3.pending && state.s3.hoverCut) {
        doS3Cut(state.s3.hoverCut);
        return;
      }
      var fr = s3FilmRect();
      if (!state.s3.pending && pt.x >= fr.x && pt.x <= fr.x + fr.w && pt.y >= fr.y - 25 && pt.y <= fr.y + fr.h + 15) {
        state.s3.dragging = true;
        state.s3.scrubMin = clamp(s3XToMin(pt.x), s3.loMin, s3.hiMin);
        renderS3ActionDock();
      }
    }
  });

  window.addEventListener('mouseup', function () {
    state.s2.dragging = false;
    state.s3.dragging = false;
  });

  document.addEventListener('keydown', function (e) {
    if ($('modalOverlay').classList.contains('show')) {
      if (e.key === 'Escape') closeModal();
      return;
    }
    if (/INPUT|TEXTAREA|SELECT/.test((e.target || {}).tagName)) return;

    keysDown[e.key.toLowerCase()] = true;

    if (e.key === 'Backspace') {
      if (state.view === 'S1' || state.view === 'S2' || state.view === 'S3') {
        e.preventDefault();
        doUndo();
      }
      return;
    }

    if (state.view === 'HUB') {
      if ((e.key === 'e' || e.key === 'E' || e.key === 'Enter' || e.key === ' ') && !state.hub.dialog && state.hub.nearSpot) {
        e.preventDefault();
        triggerHubSpot(state.hub.nearSpot);
      }
    } else if (state.view === 'S1' && !state.s1.jrpgMode) {
      var s1 = state.stations && state.stations.S1;
      if (!s1 || s1.found) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); state.s1.aimNum = clamp(state.s1.aimNum - 1, s1.lo, s1.hi); renderS1ActionDock(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); state.s1.aimNum = clamp(state.s1.aimNum + 1, s1.lo, s1.hi); renderS1ActionDock(); }
      else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); fireS1Pulse(state.s1.aimNum); }
    } else if (state.view === 'S2' && s2Phase() === 'race') {
      var s2 = state.stations && state.stations.S2;
      if (e.key === 'ArrowLeft') { e.preventDefault(); state.s2.aimNum = clamp(state.s2.aimNum - 10, s2.lo, s2.hi); renderS2RaceDock(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); state.s2.aimNum = clamp(state.s2.aimNum + 10, s2.lo, s2.hi); renderS2RaceDock(); }
      else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); fireS2Boost(state.s2.aimNum); }
    } else if (state.view === 'S3' && state.stations && state.stations.S3.triadDone && !state.stations.S3.found && !state.s3.pending) {
      var s3 = state.stations.S3;
      if (e.key === 'ArrowLeft') { e.preventDefault(); state.s3.scrubMin = clamp(state.s3.scrubMin - 15, s3.loMin, s3.hiMin); renderS3ActionDock(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); state.s3.scrubMin = clamp(state.s3.scrubMin + 15, s3.loMin, s3.hiMin); renderS3ActionDock(); }
      else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); doS3Inspect(); }
    }
  });

  document.addEventListener('keyup', function (e) {
    keysDown[e.key.toLowerCase()] = false;
  });

  /* ==================== Canvas Drawing Helpers ==================== */
  function roundRect(x, y, w, h, r) {
    var rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function drawCoverImage(imgKey, fallbackKey, dimAlpha) {
    var im = imgReady(imgKey) ? IMGS[imgKey] : (imgReady(fallbackKey) ? IMGS[fallbackKey] : null);
    if (im) {
      var ir = im.naturalWidth / im.naturalHeight;
      var cr = CW / CH;
      var dw = CW, dh = CH, dx = 0, dy = 0;
      if (ir > cr) { dh = CH; dw = CH * ir; dx = (CW - dw) / 2; }
      else { dw = CW; dh = CW / ir; dy = (CH - dh) / 2; }
      ctx.drawImage(im, dx, dy, dw, dh);
    } else {
      var grd = ctx.createLinearGradient(0, 0, 0, CH);
      grd.addColorStop(0, '#2B2018');
      grd.addColorStop(1, '#1A2433');
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, CW, CH);
    }
    if (dimAlpha && dimAlpha > 0) {
      ctx.fillStyle = 'rgba(18, 22, 30, ' + dimAlpha + ')';
      ctx.fillRect(0, 0, CW, CH);
    }
  }

  function drawCharacter(imgKey, cx, footY, targetH, facing, bobY, lean) {
    var eq = imgKey === 'xiaonan' ? getEquipped() : {};
    var nowSec = performance.now() / 1000;

    // Ground oval shadow
    ctx.save();
    ctx.fillStyle = 'rgba(18, 12, 8, 0.36)';
    ctx.beginPath();
    ctx.ellipse(cx, footY, targetH * 0.28, targetH * 0.08, 0, 0, Math.PI * 2);
    ctx.fill();

    // Equipped Aura: Algorithm Master Dual Rotating Ring (halo_gold)
    if (eq.aura === 'halo_gold') {
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.88)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(cx, footY, targetH * 0.36, targetH * 0.11, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.92)';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.ellipse(cx, footY, targetH * 0.44, targetH * 0.14, 0, nowSec * 1.5, nowSec * 1.5 + Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();

    if (!imgReady(imgKey)) return;
    var im = IMGS[imgKey];
    var scale = targetH / im.naturalHeight;
    var w = im.naturalWidth * scale;
    var h = targetH;
    ctx.save();
    ctx.translate(cx, footY - (bobY || 0));
    if (facing < 0) ctx.scale(-1, 1);
    if (lean) ctx.rotate(lean);

    // Equipped Back Cosmetic: Science Festival Starlight Cape (cape_starlight)
    if (eq.aura === 'cape_starlight') {
      var flutter = Math.sin(nowSec * 7) * 5;
      ctx.save();
      var cgr = ctx.createLinearGradient(-w * 0.3, -h * 0.62, -w * 0.5, -h * 0.14);
      cgr.addColorStop(0, '#EA580C');
      cgr.addColorStop(1, '#FACC15');
      ctx.fillStyle = cgr;
      ctx.beginPath();
      ctx.moveTo(-w * 0.18, -h * 0.62);
      ctx.quadraticCurveTo(-w * 0.62 - flutter, -h * 0.36, -w * 0.52 - flutter, -h * 0.14);
      ctx.lineTo(w * 0.24, -h * 0.22);
      ctx.lineTo(w * 0.16, -h * 0.62);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#FEF08A';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    }

    ctx.drawImage(im, -w / 2, -h, w, h);

    // Equipped Head Cosmetic: Neon Binary Visor (visor_neon)
    if (eq.head === 'visor_neon') {
      ctx.save();
      roundRect(-w * 0.24, -h * 0.84, w * 0.48, h * 0.085, 6);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.78)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#FEF08A';
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
      ctx.fillRect(-w * 0.16, -h * 0.82, w * 0.14, h * 0.025);
      ctx.restore();
    }

    // Equipped Head Cosmetic: Golden Detective Hat (hat_detective)
    if (eq.head === 'hat_detective') {
      ctx.save();
      ctx.fillStyle = '#1E293B';
      ctx.beginPath();
      ctx.ellipse(0, -h * 0.94, w * 0.42, h * 0.045, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = 2;
      ctx.stroke();
      roundRect(-w * 0.27, -h * 1.07, w * 0.54, h * 0.14, 7);
      ctx.fillStyle = '#29374C';
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FACC15';
      ctx.fillRect(-w * 0.27, -h * 0.985, w * 0.54, h * 0.032);
      ctx.beginPath();
      ctx.arc(0, -h * 1.01, h * 0.028, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  function drawRpgBadge(x, y, text, bgColor, borderColor, pulseT) {
    ctx.save();
    ctx.font = '800 13.5px "PingFang SC", "Microsoft YaHei", sans-serif';
    var tw = ctx.measureText(text).width;
    var pw = tw + 22;
    var ph = 28;
    var py = y + (pulseT ? Math.sin(pulseT * 4.5) * 4 : 0);
    roundRect(x - pw / 2, py - ph / 2, pw, ph, 14);
    ctx.fillStyle = bgColor || 'rgba(32, 22, 15, 0.9)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = borderColor || '#F5B85B';
    ctx.stroke();
    ctx.fillStyle = '#FFF8EC';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, py + 0.5);
    ctx.restore();
  }

  /* ==================== Update & Render: HUB ==================== */
  function updateHub(dt, nowSec) {
    var h = state.hub;
    // Xiaoman gentle patrol on right-center aisle
    h.xiaomanX += h.xiaomanDir * 30 * dt;
    if (h.xiaomanX > 905) { h.xiaomanX = 905; h.xiaomanDir = -1; }
    if (h.xiaomanX < 775) { h.xiaomanX = 775; h.xiaomanDir = 1; }
    if (Math.random() < dt * 2.2) spawnSmoke(h.xiaomanX, 378, 1);

    if (h.clickRipple) {
      h.clickRipple.t -= dt;
      if (h.clickRipple.t <= 0) h.clickRipple = null;
    }

    if (h.dialog || $('modalOverlay').classList.contains('show')) {
      h.moving = false;
      return;
    }

    var dx = 0, dy = 0;
    if (keysDown.arrowleft || keysDown.a) dx -= 1;
    if (keysDown.arrowright || keysDown.d) dx += 1;
    if (keysDown.arrowup || keysDown.w) dy -= 1;
    if (keysDown.arrowdown || keysDown.s) dy += 1;

    var speed = 285;
    if (dx !== 0 || dy !== 0) {
      h.tx = null; h.ty = null; h.pendingTarget = null;
      var len = Math.sqrt(dx * dx + dy * dy);
      h.px = clamp(h.px + (dx / len) * speed * dt, 225, 1085);
      h.py = clamp(h.py + (dy / len) * speed * dt, 325, 625);
      if (dx !== 0) h.facing = dx > 0 ? 1 : -1;
      h.moving = true;
      h.walkPhase += dt * 11;
    } else if (h.tx != null && h.ty != null) {
      var vx = h.tx - h.px;
      var vy = h.ty - h.py;
      var dist = Math.sqrt(vx * vx + vy * vy);
      if (dist <= 10) {
        h.px = h.tx; h.py = h.ty;
        h.tx = null; h.ty = null;
        h.moving = false;
        if (h.pendingTarget) {
          var tgt = h.pendingTarget;
          h.pendingTarget = null;
          triggerHubSpot(tgt);
        }
      } else {
        h.px += (vx / dist) * speed * dt;
        h.py += (vy / dist) * speed * dt;
        if (Math.abs(vx) > 4) h.facing = vx > 0 ? 1 : -1;
        h.moving = true;
        h.walkPhase += dt * 11;
      }
    } else {
      h.moving = false;
    }

    // Proximity detection
    var closest = null;
    var bestD = 128;
    for (var i = 0; i < HUB_SPOTS.length; i++) {
      var sp = HUB_SPOTS[i];
      var sx = sp.id === 'XIAOMAN' ? h.xiaomanX : sp.x;
      var sy = sp.kind === 'door' ? sp.standY : sp.y;
      var d = Math.hypot(h.px - sx, h.py - sy);
      if (d < bestD) { bestD = d; closest = sp; }
    }
    if (closest !== h.nearSpot) {
      h.nearSpot = closest;
      renderHubActionDock();
    }
  }

  function renderHub(nowSec) {
    drawCoverImage('hubMap', 'hubFallback', 0.04);

    // Subtle warm sunlit floor highlight & golden guide breadcrumbs toward next active destination
    var recId = nextRecommendedSpotId();
    var recSpot = HUB_SPOTS.find(function (s) { return s.id === recId; });
    if (recSpot) {
      var rx = recSpot.standX, ry = recSpot.standY;
      for (var k = 1; k <= 5; k++) {
        var frac = k / 6;
        var bx = state.hub.px + (rx - state.hub.px) * frac;
        var by = state.hub.py + (ry - state.hub.py) * frac;
        var alpha = 0.25 + 0.35 * Math.sin(nowSec * 4 - k * 0.7);
        ctx.fillStyle = 'rgba(255, 214, 120, ' + Math.max(0.12, alpha) + ')';
        ctx.beginPath();
        ctx.ellipse(bx, by, 7, 4, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Click walk target ripple
    if (state.hub.clickRipple) {
      var rp = state.hub.clickRipple;
      var prog = 1 - rp.t / 0.55;
      ctx.strokeStyle = 'rgba(255, 212, 118, ' + (1 - prog) + ')';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(rp.x, rp.y, 12 + prog * 34, 6 + prog * 16, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Draw interactive door / prop floor rings & glowing quest beacons
    var spStatus = (state.profile && state.profile.stationPass) || {};
    HUB_SPOTS.forEach(function (s) {
      if (s.kind === 'npc') return;
      var unlocked = isStationUnlocked(s.id);
      var done = (s.id === 'S1' && spStatus.S1) || (s.id === 'S2' && spStatus.S2) || (s.id === 'S3' && spStatus.S3) || (s.id === 'EXAM' && state.profile && state.profile.basePassed);
      var isHover = state.hub.hoverSpot && state.hub.hoverSpot.id === s.id;
      var isNear = state.hub.nearSpot && state.hub.nearSpot.id === s.id;
      var isRec = s.id === recId;

      // Glowing interactive floor pad
      ctx.save();
      ctx.beginPath();
      var padX = s.kind === 'door' ? s.x : s.standX;
      var padY = s.kind === 'door' ? s.standY - 12 : s.standY;
      ctx.ellipse(padX, padY, isHover || isNear ? 52 : 42, isHover || isNear ? 16 : 13, 0, 0, Math.PI * 2);
      ctx.fillStyle = done ? 'rgba(39, 168, 118, 0.28)' : (isRec ? 'rgba(245, 163, 69, 0.34)' : (unlocked ? 'rgba(255, 232, 180, 0.2)' : 'rgba(90, 105, 125, 0.22)'));
      ctx.fill();
      ctx.lineWidth = isHover || isNear || isRec ? 2.5 : 1.5;
      ctx.strokeStyle = done ? '#7EE2BC' : (isRec ? '#FFD27D' : (unlocked ? 'rgba(255, 224, 160, 0.7)' : 'rgba(160, 175, 195, 0.45)'));
      ctx.stroke();
      ctx.restore();

      // Overhead RPG nameplate
      var prefix = done ? '✅ ' : (!unlocked ? '🔒 ' : (isRec ? '❗ ' : ''));
      var bg = done ? 'rgba(24, 102, 74, 0.92)' : (isRec ? 'rgba(217, 98, 28, 0.94)' : (unlocked ? 'rgba(34, 24, 17, 0.9)' : 'rgba(42, 48, 60, 0.85)'));
      var brd = done ? '#8AE8C5' : (isRec ? '#FFE299' : '#E0B26C');
      var badgeX = s.id === 'REWARD' ? 1168 : s.x;
      var badgeY = s.badgeY || (s.y - 40);
      drawRpgBadge(badgeX, badgeY, prefix + s.label, bg, brd, isRec ? nowSec : 0);
    });

    // Depth-sorted characters (Xiaoman, Axing, Xiaonan) by foot Y!
    var actors = [
      { id: 'XIAOMAN', img: 'xiaoman', x: state.hub.xiaomanX, y: 458, h: 112, f: state.hub.xiaomanDir, bob: Math.abs(Math.sin(nowSec * 5)) * 3, name: '小慢' },
      { id: 'AXING', img: 'axing', x: 252, y: 478, h: 142, f: 1, bob: Math.sin(nowSec * 3.2) * 2.5, name: '阿星' },
      { id: 'XIAONAN', img: 'xiaonan', x: state.hub.px, y: state.hub.py, h: 148, f: state.hub.facing, bob: state.hub.moving ? Math.abs(Math.sin(state.hub.walkPhase)) * 8 : Math.sin(nowSec * 2.6) * 1.5, lean: state.hub.moving ? Math.sin(state.hub.walkPhase) * 0.05 : 0, name: '小南（你）' }
    ];
    actors.sort(function (a, b) { return a.y - b.y; });

    // Player foot ring underneath Xiaonan
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 206, 107, 0.85)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(state.hub.px, state.hub.py, 32 + Math.sin(nowSec * 4) * 3, 11 + Math.sin(nowSec * 4) * 1.2, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    actors.forEach(function (a) {
      drawCharacter(a.img, a.x, a.y, a.h, a.f, a.bob, a.lean);
      var isNpcNear = state.hub.nearSpot && state.hub.nearSpot.id === a.id;
      if (a.id === 'XIAONAN') {
        drawRpgBadge(a.x, a.y - a.h - 16, a.name, 'rgba(217, 98, 28, 0.92)', '#FFE2A8', 0);
      } else {
        var bTxt = isNpcNear ? ('💬 [E] 找' + a.name + '聊聊') : a.name;
        drawRpgBadge(a.x, a.y - a.h - 14, bTxt, isNpcNear ? 'rgba(47, 85, 127, 0.96)' : 'rgba(30, 22, 16, 0.86)', isNpcNear ? '#9DD2FF' : '#E0B26C', isNpcNear ? nowSec : 0);
      }
    });
  }

  /* ==================== Update & Render: S1 (Laser Locker Hall) ==================== */
  function renderS1(dt, nowSec) {
    drawCoverImage('s1Bg', 'hubFallback', 0.56);
    var s1 = state.stations.S1;
    var g = s1GridLayout();
    var stepsUsed = (s1.steps || []).length;
    var leftCells = Math.max(0, 7 - stepsUsed);

    // 1. Left Mechanical Battery Pillar (7 cells)
    ctx.save();
    roundRect(38, 128, 86, 355, 16);
    ctx.fillStyle = 'rgba(26, 20, 16, 0.92)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = leftCells <= 2 ? '#FF6B6B' : '#E0B26C';
    ctx.stroke();
    ctx.fillStyle = '#FFE4B5';
    ctx.font = '900 13px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('⚡ 电量', 81, 152);
    ctx.fillStyle = leftCells <= 2 ? '#FF8B82' : '#87F0C5';
    ctx.font = '900 16px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.fillText(leftCells + ' / 7', 81, 174);
    for (var bi = 0; bi < 7; bi++) {
      var lit = bi < leftCells;
      var by = 432 - bi * 38;
      roundRect(54, by, 54, 28, 6);
      if (lit) {
        var pulse = leftCells <= 2 ? (0.55 + 0.45 * Math.sin(nowSec * 9)) : 1;
        ctx.fillStyle = leftCells <= 2 ? ('rgba(235, 77, 65, ' + pulse + ')') : (leftCells <= 4 ? '#F5A345' : '#2EB883');
      } else {
        ctx.fillStyle = 'rgba(70, 82, 98, 0.45)';
      }
      ctx.fill();
    }
    ctx.restore();

    // 2. Center 10×10 3D-Beveled Locker Wall Frame
    ctx.save();
    roundRect(g.startX - 16, g.startY - 14, g.totalW + 32, g.totalH + 28, 18);
    ctx.fillStyle = state.s1.unsortedMode ? 'rgba(62, 22, 22, 0.92)' : 'rgba(26, 33, 44, 0.9)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = state.s1.unsortedMode ? '#FF6B6B' : '#D9A760';
    ctx.stroke();

    var obsHighlightBlue = (state.s1.jrpgMode === 'observe' && state.s1.obsStep === 0);
    var obsHighlightOrange = (state.s1.jrpgMode === 'observe' && state.s1.obsStep === 1);

    for (var n = 1; n <= 100; n++) {
      var r = s1LockerRect(n);
      var dispNum = state.s1.unsortedMode ? (state.s1.chaosMap[n - 1] || n) : n;
      var isHit = s1.found && n === s1.lo && !state.s1.unsortedMode;
      var inRange = state.s1.unsortedMode ? true : (n >= s1.lo && n <= s1.hi);
      var isHover = state.s1.hoverNum === n;
      var isAim = state.s1.aimNum === n && !s1.found && !state.s1.jrpgMode;

      roundRect(r.x, r.y, r.w, r.h, 7);
      if (state.s1.unsortedMode) {
        ctx.fillStyle = isHover ? '#FF7D54' : '#A6462B';
      } else if (isHit) {
        ctx.fillStyle = '#249E72';
      } else if (inRange) {
        var gr = ctx.createLinearGradient(r.x, r.y, r.x, r.y + r.h);
        gr.addColorStop(0, isHover || isAim ? '#FFC069' : '#F59A38');
        gr.addColorStop(1, isHover || isAim ? '#E67122' : '#D45F1A');
        ctx.fillStyle = gr;
      } else {
        ctx.fillStyle = obsHighlightBlue ? '#3B6DA0' : '#263F5B';
      }
      ctx.fill();

      // Bevel border / pulse highlights
      ctx.lineWidth = (isHover || isAim || isHit) ? 2.6 : 1.2;
      if (isHit) ctx.strokeStyle = '#FFE885';
      else if (isHover || isAim) ctx.strokeStyle = '#FFF7D1';
      else if (obsHighlightBlue && !inRange) ctx.strokeStyle = 'rgba(135, 206, 255, ' + (0.65 + 0.35 * Math.sin(nowSec * 7)) + ')';
      else if (obsHighlightOrange && inRange) ctx.strokeStyle = 'rgba(255, 224, 130, ' + (0.65 + 0.35 * Math.sin(nowSec * 7)) + ')';
      else ctx.strokeStyle = inRange ? 'rgba(255, 232, 186, 0.55)' : 'rgba(130, 165, 200, 0.24)';
      ctx.stroke();

      // Locker handle + number
      ctx.fillStyle = inRange || isHit ? '#FFF' : 'rgba(165, 192, 220, 0.65)';
      ctx.font = '900 15px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(isHit ? ('🎁' + n) : String(dispNum), r.x + r.w / 2, r.y + r.h / 2 + 1);
    }
    ctx.restore();

    // 3. Right Wall Physical Order/Chaos Lever
    var lv = s1LeverRect();
    ctx.save();
    roundRect(lv.x, lv.y, lv.w, lv.h, 16);
    ctx.fillStyle = 'rgba(28, 22, 18, 0.92)';
    ctx.fill();
    ctx.lineWidth = state.s1.unsortedMode ? 3 : 2;
    ctx.strokeStyle = state.s1.unsortedMode ? '#FF6B6B' : '#72E0B5';
    ctx.stroke();
    ctx.fillStyle = '#FFE4B5';
    ctx.font = '900 13px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('储物墙总闸', lv.x + lv.w / 2, lv.y + 26);

    // Mechanical lever handle
    var pivX = lv.x + lv.w / 2;
    var pivY = lv.y + 92;
    var leverEndY = state.s1.unsortedMode ? (pivY + 42) : (pivY - 42);
    ctx.strokeStyle = '#C9D3DF';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(pivX, pivY);
    ctx.lineTo(pivX, leverEndY);
    ctx.stroke();
    ctx.fillStyle = state.s1.unsortedMode ? '#EF4444' : '#24A072';
    ctx.beginPath();
    ctx.arc(pivX, leverEndY, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = state.s1.unsortedMode ? '#FFA29B' : '#87F0C5';
    ctx.font = '900 13px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.fillText(state.s1.unsortedMode ? '⚠️ 乱序状态！' : '✅ 有序 1→100', pivX, lv.y + 156);
    ctx.restore();

    // 4. Xiaoman raid animation when bumping the lever
    if (state.s1.xiaomanRaid) {
      var xr = state.s1.xiaomanRaid;
      xr.timer += dt;
      xr.x += (xr.targetX - xr.x) * Math.min(1, dt * 5);
      drawCharacter('xiaoman', xr.x, 515, 118, -1, Math.abs(Math.sin(nowSec * 9)) * 6, 0);
      if (xr.timer > 3.2 && !state.s1.unsortedMode) state.s1.xiaomanRaid = null;
    }

    // 5. Xiaonan standing along front corridor aiming laser
    if (!state.s1.jrpgMode || state.s1.jrpgMode === 'contrast') {
      drawCharacter('xiaonan', state.s1.xiaonanX, 622, 134, 1, Math.sin(nowSec * 3) * 2, 0);
    }

    // 6. Active Laser Pulse Beam
    if (state.s1.beam) {
      var bm = state.s1.beam;
      bm.t -= dt;
      if (bm.t <= 0) state.s1.beam = null;
      else {
        ctx.save();
        ctx.strokeStyle = bm.color;
        ctx.lineWidth = 10 * (bm.t / 0.45);
        ctx.globalAlpha = Math.min(1, bm.t * 3);
        ctx.beginPath();
        ctx.moveTo(bm.x1, bm.y1);
        ctx.lineTo(bm.x2, bm.y2);
        ctx.stroke();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 3.5;
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  /* ==================== Update & Render: S2 (Race + 1B Lever + Chip Runway) ==================== */
  function renderS2(dt, nowSec) {
    drawCoverImage('s2Bg', 's2Fallback', 0.52);
    var ph = s2Phase();
    var s2 = state.stations.S2;

    if (ph === 'race') {
      // Top Track: Xiaoman sequential crawl
      var topY = 175;
      ctx.save();
      roundRect(110, topY, 1060, 58, 14);
      ctx.fillStyle = 'rgba(28, 36, 48, 0.9)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#7390B0';
      ctx.stroke();
      var slowFrac = clamp((s2.slowPos || 0) / 1000, 0, 1);
      roundRect(114, topY + 6, Math.max(18, 1052 * slowFrac), 46, 10);
      ctx.fillStyle = '#536D8A';
      ctx.fill();
      ctx.fillStyle = '#E8F0F8';
      ctx.font = '800 15px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('🐢 小慢顺序扫描赛道：才翻到第 ' + (s2.slowPos || 0) + ' / 1000 条（每次只挪 1 格！）', 132, topY - 14);
      var xmX = 138 + slowFrac * 1000;
      drawCharacter('xiaoman', xmX, topY + 52, 92, 1, Math.abs(Math.sin(nowSec * 7)) * 4, 0);
      if (Math.random() < dt * 3.5) spawnSmoke(xmX - 18, topY - 15, 1);
      ctx.restore();

      // Bottom Track: Xiaonan 1-1000 Glowing Hoverboard Track
      var tr = s2TrackRect();
      ctx.save();
      roundRect(tr.x, tr.y, tr.w, tr.h, 16);
      ctx.fillStyle = '#203650';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#7EB2E0';
      ctx.stroke();

      // Active orange segment [lo..hi]
      var xLo = tr.x + ((s2.lo - 1) / 999) * tr.w;
      var xHi = tr.x + ((s2.hi - 1) / 999) * tr.w;
      roundRect(xLo, tr.y + 4, Math.max(12, xHi - xLo), tr.h - 8, 12);
      var gr = ctx.createLinearGradient(xLo, tr.y, xLo, tr.y + tr.h);
      gr.addColorStop(0, '#FFB85C');
      gr.addColorStop(1, '#D9621C');
      ctx.fillStyle = gr;
      ctx.fill();

      // Scale ticks & range labels
      ctx.fillStyle = '#FFF5E0';
      ctx.font = '900 15px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('🛹 小南折半磁浮赛道：当前亮橙区间 ' + s2.lo + ' ～ ' + s2.hi + '（剩 ' + (s2.hi - s2.lo + 1) + ' 条）', tr.x, tr.y - 16);
      if (state.s2.combo >= 2) {
        drawRpgBadge(tr.x + tr.w - 110, tr.y - 22, '🔥 连续折半 ×' + state.s2.combo, 'rgba(217, 98, 28, 0.96)', '#FFE48F', nowSec);
      }
      ctx.font = '800 13px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillStyle = '#D2E2F2';
      [1, 250, 500, 750, 1000].forEach(function (tk) {
        var tx = tr.x + ((tk - 1) / 999) * tr.w;
        ctx.textAlign = 'center';
        ctx.fillText(String(tk), tx, tr.y + tr.h + 22);
      });

      // Aim reticle + Xiaonan hovering
      var ax = tr.x + ((state.s2.aimNum - 1) / 999) * tr.w;
      ctx.strokeStyle = '#FFF6C4';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(ax, tr.y - 10);
      ctx.lineTo(ax, tr.y + tr.h + 6);
      ctx.stroke();
      drawCharacter('xiaonan', ax, tr.y + 16, 108, 1, Math.sin(nowSec * 6) * 5, 0.08);
      drawRpgBadge(ax, tr.y - 105, '瞄准 ' + state.s2.aimNum, 'rgba(30, 21, 15, 0.92)', '#FFD27D', 0);

      if (state.s2.slashFx) {
        var sf = state.s2.slashFx;
        sf.t -= dt;
        if (sf.t <= 0) state.s2.slashFx = null;
        else {
          ctx.strokeStyle = 'rgba(255, 240, 140, ' + (sf.t / 0.45) + ')';
          ctx.lineWidth = 10 * (sf.t / 0.45);
          ctx.beginPath();
          ctx.moveTo(sf.x, tr.y - 30);
          ctx.lineTo(sf.x, tr.y + tr.h + 30);
          ctx.stroke();
        }
      }
      ctx.restore();
      return;
    }

    if (ph === 'scale') {
      var curInfo = S2_SCALES.find(function (x) { return x.n === state.s2.scale; }) || S2_SCALES[0];
      // Two dramatic holographic comparison cards on Canvas
      ctx.save();
      // Left: Xiaoman Overheating Console
      var shakeX = state.s2.scale === 100000000 ? Math.sin(nowSec * 45) * 4 : 0;
      roundRect(105 + shakeX, 112, 490, 200, 18);
      ctx.fillStyle = state.s2.scale === 100000000 ? 'rgba(92, 24, 24, 0.92)' : 'rgba(28, 36, 48, 0.92)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = state.s2.scale === 100000000 ? '#FF6B6B' : '#7A96B4';
      ctx.stroke();
      drawCharacter('xiaoman', 195 + shakeX, 290, 128, 1, Math.abs(Math.sin(nowSec * 12)) * (state.s2.scale === 100000000 ? 8 : 3), 0);
      ctx.fillStyle = '#FFA89E';
      ctx.font = '900 18px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('🐢 小慢 · 顺序查找', 265 + shakeX, 160);
      ctx.fillStyle = '#FFF5EB';
      ctx.font = '900 22px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillText(curInfo.slow, 265 + shakeX, 208);
      // Danger meter bar
      roundRect(265 + shakeX, 232, 300, 24, 8);
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fill();
      roundRect(265 + shakeX, 232, 300 * curInfo.slowPct, 24, 8);
      ctx.fillStyle = state.s2.scale === 100000000 ? '#EF4444' : '#F59A38';
      ctx.fill();

      // Right: Xiaonan Serene Turbo Console
      roundRect(685, 112, 490, 200, 18);
      ctx.fillStyle = 'rgba(20, 62, 50, 0.92)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#72E0B5';
      ctx.stroke();
      drawCharacter('xiaonan', 765, 290, 134, 1, Math.sin(nowSec * 3.5) * 3, 0);
      ctx.fillStyle = '#87F0C5';
      ctx.font = '900 18px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillText('⚡ 小南 · 二分查找', 835, 160);
      ctx.fillStyle = '#FFF';
      ctx.font = '900 22px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillText(curInfo.bin, 835, 208);
      roundRect(835, 232, 300, 24, 8);
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fill();
      roundRect(835, 232, 26 + curInfo.slowPct * 24, 24, 8);
      ctx.fillStyle = '#2EB883';
      ctx.fill();

      // 4-Notch Brass Mechanical Throttle Rail
      ctx.strokeStyle = '#E0B26C';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(220, 376);
      ctx.lineTo(1040, 376);
      ctx.stroke();
      S2_SCALES.forEach(function (sc, idx) {
        var nr = s2NotchRect(idx);
        var active = sc.n === state.s2.scale;
        var visited = state.s2.visitedScales.indexOf(sc.n) >= 0;
        var hov = state.s2.hoverNotch === idx;
        roundRect(nr.x, nr.y, nr.w, nr.h, 14);
        ctx.fillStyle = active ? '#D9621C' : (hov ? '#594230' : (visited ? '#324B68' : 'rgba(34,25,18,0.92)'));
        ctx.fill();
        ctx.lineWidth = active || hov ? 3 : 2;
        ctx.strokeStyle = active ? '#FFE299' : '#D9A760';
        ctx.stroke();
        ctx.fillStyle = '#FFF';
        ctx.font = '900 18px "PingFang SC","Microsoft YaHei",sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(sc.label, nr.x + nr.w / 2, nr.y + nr.h / 2 - 8);
        ctx.font = '700 12px "PingFang SC","Microsoft YaHei",sans-serif';
        ctx.fillStyle = '#FFE4B8';
        ctx.fillText(active ? '当前档位' : (idx === 3 ? '点击拉满！' : '点此切换'), nr.x + nr.w / 2, nr.y + nr.h / 2 + 16);
      });
      ctx.restore();
      return;
    }

    // Phase 'chip' or 'done': Top half Canvas = Physical 1-100 Mini-Robot Test Runway!
    var runX = 110, runY = 178, runW = 1060, runH = 68;
    ctx.save();
    roundRect(80, 96, 1120, 226, 18);
    ctx.fillStyle = 'rgba(20, 28, 40, 0.9)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = ph === 'done' ? '#72E0B5' : '#D9A760';
    ctx.stroke();

    // Update robot simulation animation if active
    var ba = state.s2.botAnim;
    var activeLo = 1, activeHi = 100, botVal = 50, statusTxt = '等待合闸通电… 将依次测试目标：23（偏小）→ 50（正中）→ 82（偏大）', isFaultFrame = false;
    if (ba) {
      if (ba.orderCrash) {
        ba.timer -= dt;
        isFaultFrame = true;
        statusTxt = '💥 芯片顺序故障：' + ba.msg;
        if (ba.timer <= 0) state.s2.botAnim = null;
      } else if (!ba.done) {
        ba.timer += dt;
        var curCase = ba.cases[ba.caseIdx];
        if (curCase) {
          var stepObj = curCase.trace[ba.stepIdx];
          if (stepObj) {
            activeLo = stepObj.lo;
            activeHi = stepObj.hi;
            botVal = stepObj.mid;
            isFaultFrame = !!stepObj.fault;
            statusTxt = '测试 [' + curCase.name + '] 第 ' + stepObj.step + ' 步：' + stepObj.action;
          }
          if (ba.timer >= 0.42) {
            ba.timer = 0;
            if (ba.stepIdx < curCase.trace.length - 1) {
              ba.stepIdx += 1;
              if (curCase.trace[ba.stepIdx].fault) {
                playSfx('err');
                var fx = runX + ((curCase.trace[ba.stepIdx].mid - 1) / 99) * runW;
                spawnBurst(fx, runY + 30, '#FF5C58', 22);
              }
            } else if (ba.caseIdx < ba.cases.length - 1 && curCase.passed) {
              ba.caseIdx += 1;
              ba.stepIdx = 0;
              playSfx('ok');
            } else {
              ba.done = true;
              if (ba.ok) {
                playSfx('ok');
                spawnBurst(CW / 2, 190, '#72E0B5', 36);
                setTimeout(function () {
                  hideProgressSpotlight();
                  showCelebrate(
                    '🤖',
                    '第二章突破！三步芯片实跑全通！',
                    '小折成功学会了二分法三步算法，云端查出异常取件发生在 08:00–20:00！第三章「监控剪辑室」大门已开启！',
                    '前往 ③ 监控剪辑室 →',
                    function () { switchView('S3'); },
                    80
                  );
                }, 420);
              } else {
                state.s2.chipFb = '💥 小折撞进蓝区：' + ba.finalMsg;
                state.s2.chipFbTone = 'err';
                renderS2ChipDock();
                showErrorCoachModal({
                  face: '/static/assets/bust_xiaonan.png',
                  speaker: '小南 · 二分芯片分支方向诊断',
                  title: '💥 小折撞进蓝色死区！分支方向接反啦！',
                  summary: '刚才上方 1–100 跑道上，小折完全按你设定的分支条件跑了一次，结果直接冲进了不可能藏目标的蓝区！',
                  what: ba.finalMsg,
                  why: '依据浙教版教材第 61 页算法第 ② 步：因为数据按从小到大有序排列，当「中间位置的数 > 目标数」时，说明猜大了，目标数必定比中点更小，所以应该去「数值较小的一半」中继续查找；反之当「中点 < 目标数」时，应去「数值较大的一半」查找！',
                  fix: '请关闭弹窗，检查下方 ② 号芯片里的两个下拉选择框，把分支方向调正后再点「⚡ 合闸通电试跑」验证！',
                  btnLabel: '明白了，去调整芯片分支 →'
                });
              }
            }
          }
        }
      } else {
        var lastCase = ba.cases[ba.caseIdx];
        if (lastCase && lastCase.trace.length) {
          var ls = lastCase.trace[lastCase.trace.length - 1];
          activeLo = ls.lo; activeHi = ls.hi; botVal = ls.mid;
          isFaultFrame = !lastCase.passed;
          statusTxt = ba.ok ? '✅ 三组边界全通！异常时段线索：08:00–20:00！' : ('💥 故障停机：' + ba.finalMsg);
        }
      }
    }

    // Track bar
    roundRect(runX, runY, runW, runH, 14);
    ctx.fillStyle = '#253D59';
    ctx.fill();
    var rx1 = runX + ((activeLo - 1) / 99) * runW;
    var rx2 = runX + ((activeHi - 1) / 99) * runW;
    roundRect(rx1, runY + 5, Math.max(16, rx2 - rx1), runH - 10, 10);
    ctx.fillStyle = isFaultFrame ? '#C43D33' : '#EB882D';
    ctx.fill();

    // 3 Target Flags (23, 50, 82)
    [23, 50, 82].forEach(function (tg, i) {
      var fx = runX + ((tg - 1) / 99) * runW;
      var passed = ba && ba.cases && ba.cases[i] && ba.cases[i].passed && (ba.done || i < ba.caseIdx);
      ctx.fillStyle = passed ? '#2EB883' : '#FFE082';
      ctx.fillRect(fx - 2, runY - 26, 4, 32);
      drawRpgBadge(fx, runY - 34, (passed ? '✅ ' : '🚩 ') + tg, passed ? 'rgba(21, 105, 74, 0.94)' : 'rgba(34, 24, 17, 0.9)', passed ? '#87F0C5' : '#FFD27D', 0);
    });

    // Mini-robot Xiaozhe on track
    var bx = runX + ((botVal - 1) / 99) * runW;
    drawCharacter('xiaoman', bx, runY + 60, 76, 1, isFaultFrame ? Math.sin(nowSec * 40) * 4 : Math.abs(Math.sin(nowSec * 6)) * 3, isFaultFrame ? 0.16 : 0);

    // Status telemetry banner inside runway frame
    ctx.fillStyle = isFaultFrame ? '#FFA29B' : '#FFE6B8';
    ctx.font = '800 15px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(statusTxt, CW / 2, 286);
    ctx.restore();
  }

  /* ==================== Update & Render: S3 (CRT + 35mm Filmstrip + Scissors) ==================== */
  function renderS3(dt, nowSec) {
    drawCoverImage('s3Bg', 'hubFallback', 0.45);
    var s3 = state.stations.S3;

    // 1. Giant Retro CRT Monitor Frame (upper center)
    var mx = 290, my = 86, mw = 650, mh = 342;
    ctx.save();
    roundRect(mx - 18, my - 16, mw + 36, mh + 32, 24);
    ctx.fillStyle = '#2B221D';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#9C7A52';
    ctx.stroke();

    // Screen content
    roundRect(mx, my, mw, mh, 14);
    ctx.save();
    ctx.clip();
    var screenImg = null;
    var screenStamp = '等待定格监控画面…';
    var stampColor = '#FFE082';
    var recTime = minToStr(state.s3.scrubMin);

    if (s3.found) {
      screenImg = imgReady('camCaught') ? IMGS.camCaught : null;
      screenStamp = '🎯 抓现行！原来是小慢错抱了 10 号盲盒！';
      stampColor = '#87F0C5';
      recTime = '已破案';
    } else if (state.s3.replayAnim) {
      var ra = state.s3.replayAnim;
      ra.timer += dt;
      if (ra.timer > 0.72 && ra.frames.length) {
        ra.timer = 0;
        ra.idx = (ra.idx + 1) % ra.frames.length;
      }
      var rf = ra.frames[ra.idx] || { time: '--:--', state: '' };
      screenImg = (rf.state.indexOf('还在') >= 0 ? (imgReady('camYes') ? IMGS.camYes : null) : (imgReady('camNo') ? IMGS.camNo : null));
      screenStamp = '⏪ 证据倒带打脸：' + rf.time + ' → ' + rf.state + '（这段一直没变！）';
      stampColor = '#FF9C94';
      recTime = rf.time;
    } else if (state.s3.pending) {
      screenImg = state.s3.pending.stillThere ? (imgReady('camYes') ? IMGS.camYes : null) : (imgReady('camNo') ? IMGS.camNo : null);
      screenStamp = state.s3.pending.stillThere ? ('📦 ' + state.s3.pending.timeStr + ' 盲盒仍在 10 号柜！') : ('⚠️ ' + state.s3.pending.timeStr + ' 10 号柜已空！');
      stampColor = state.s3.pending.stillThere ? '#87F0C5' : '#FFA29B';
      recTime = state.s3.pending.timeStr;
    }

    if (screenImg) {
      ctx.drawImage(screenImg, mx, my, mw, mh);
    } else {
      ctx.fillStyle = '#14202E';
      ctx.fillRect(mx, my, mw, mh);
      ctx.fillStyle = 'rgba(255, 224, 150, 0.85)';
      ctx.font = '800 20px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(s3.triadDone ? '拨动下方胶片到正中间，按「定格查看」' : '先完成下方迁移三要素，启动监控监视器', mx + mw / 2, my + mh / 2);
    }

    // Subtle CRT scanlines
    ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
    for (var sy = my; sy < my + mh; sy += 4) ctx.fillRect(mx, sy, mw, 1.5);

    // Blinking REC clock + Verdict stamp
    ctx.fillStyle = 'rgba(18, 22, 30, 0.78)';
    ctx.fillRect(mx, my, mw, 34);
    if (Math.sin(nowSec * 5) > -0.2) {
      ctx.fillStyle = '#EF4444';
      ctx.beginPath();
      ctx.arc(mx + 22, my + 17, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#FFF';
    ctx.font = '900 14px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('REC  CAM-10  ' + recTime, mx + 36, my + 22);

    ctx.fillStyle = 'rgba(18, 22, 30, 0.84)';
    ctx.fillRect(mx, my + mh - 38, mw, 38);
    ctx.fillStyle = stampColor;
    ctx.font = '900 16px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(screenStamp, mx + mw / 2, my + mh - 14);

    // Camera shutter flash
    if (state.s3.shutterFlash > 0) {
      state.s3.shutterFlash = Math.max(0, state.s3.shutterFlash - dt * 3.5);
      ctx.fillStyle = 'rgba(255, 255, 255, ' + state.s3.shutterFlash + ')';
      ctx.fillRect(mx, my, mw, mh);
    }
    ctx.restore();
    ctx.restore();

    // 2. Right Side 6-Bar Camera Battery
    ctx.save();
    roundRect(995, 112, 92, 290, 16);
    ctx.fillStyle = 'rgba(26, 20, 16, 0.92)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = s3.battery <= 2 ? '#FF6B6B' : '#E0B26C';
    ctx.stroke();
    ctx.fillStyle = '#FFE4B5';
    ctx.font = '900 13px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🔋 剪辑电量', 1041, 138);
    ctx.fillStyle = s3.battery <= 2 ? '#FF8B82' : '#87F0C5';
    ctx.font = '900 16px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.fillText(s3.battery + ' / 6', 1041, 162);
    for (var bi = 0; bi < 6; bi++) {
      var lit = bi < s3.battery;
      var by = 354 - bi * 35;
      roundRect(1012, by, 58, 26, 6);
      ctx.fillStyle = lit ? (s3.battery <= 2 ? '#EF4444' : '#2EB883') : 'rgba(80, 92, 108, 0.42)';
      ctx.fill();
    }
    ctx.restore();

    if (!s3.triadDone) return;

    // 3. Lower 35mm Sprocket-Hole Filmstrip (08:00 - 20:00)
    var fr = s3FilmRect();
    ctx.save();
    roundRect(fr.x, fr.y, fr.w, fr.h, 12);
    ctx.fillStyle = '#1E2A38';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#536A84';
    ctx.stroke();

    // Active amber strip [loMin..hiMin]
    var xLo = s3MinToX(s3.loMin);
    var xHi = s3MinToX(s3.hiMin);
    roundRect(xLo, fr.y + 4, Math.max(12, xHi - xLo), fr.h - 8, 8);
    var fgr = ctx.createLinearGradient(xLo, fr.y, xLo, fr.y + fr.h);
    fgr.addColorStop(0, '#F5A345');
    fgr.addColorStop(1, '#C95A18');
    ctx.fillStyle = fgr;
    ctx.fill();

    // Sprocket holes top & bottom
    ctx.fillStyle = '#141B24';
    for (var hx = fr.x + 12; hx < fr.x + fr.w - 10; hx += 28) {
      ctx.fillRect(hx, fr.y + 7, 12, 7);
      ctx.fillRect(hx, fr.y + fr.h - 14, 12, 7);
    }

    // Hour ticks (08:00 .. 20:00)
    ctx.fillStyle = '#FFEED4';
    ctx.font = '800 12px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.textAlign = 'center';
    for (var hr = 8; hr <= 20; hr += 2) {
      var tx = s3MinToX(hr * 60);
      ctx.fillText((hr < 10 ? '0' : '') + hr + ':00', tx, fr.y + fr.h + 18);
    }

    // Playhead or Hovering Silver Scissors!
    if (state.s3.pending && !s3.found) {
      var midX = s3MinToX(state.s3.pending.minute);
      // Split line at frozen moment
      ctx.strokeStyle = '#FFF';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(midX, fr.y - 12);
      ctx.lineTo(midX, fr.y + fr.h + 6);
      ctx.stroke();

      // Highlight hovered cut zone in crimson dashed outline
      if (state.s3.hoverCut === 'left') {
        ctx.fillStyle = 'rgba(220, 48, 42, 0.45)';
        ctx.fillRect(xLo, fr.y + 4, midX - xLo, fr.h - 8);
        ctx.setLineDash([7, 5]);
        ctx.strokeStyle = '#FF9C94';
        ctx.lineWidth = 3;
        ctx.strokeRect(xLo, fr.y + 4, midX - xLo, fr.h - 8);
        ctx.setLineDash([]);
      } else if (state.s3.hoverCut === 'right') {
        ctx.fillStyle = 'rgba(220, 48, 42, 0.45)';
        ctx.fillRect(midX, fr.y + 4, xHi - midX, fr.h - 8);
        ctx.setLineDash([7, 5]);
        ctx.strokeStyle = '#FF9C94';
        ctx.lineWidth = 3;
        ctx.strokeRect(midX, fr.y + 4, xHi - midX, fr.h - 8);
        ctx.setLineDash([]);
      }

      // Left & Right Hovering Scissors Badges directly over filmstrip (supports Tool Skin)!
      var lx = (xLo + midX) / 2;
      var rx = (midX + xHi) / 2;
      var tSkin3 = getEquipped().tool || '';
      var scIcon = tSkin3 === 'tool_golden' ? '👑✂️ ' : (tSkin3 === 'tool_aurora' ? '⚡✂️ ' : '✂️ ');
      var scBorderL = tSkin3 === 'tool_golden' ? '#FDE047' : (tSkin3 === 'tool_aurora' ? '#C084FC' : '#FFE299');
      var scBorderR = tSkin3 === 'tool_golden' ? '#FDE047' : (tSkin3 === 'tool_aurora' ? '#38BDF8' : '#9DD2FF');
      drawRpgBadge(lx, fr.y - 26, scIcon + '剪掉前半段', state.s3.hoverCut === 'left' ? 'rgba(206, 52, 42, 0.96)' : 'rgba(42, 30, 22, 0.92)', scBorderL, nowSec);
      drawRpgBadge(rx, fr.y - 26, scIcon + '剪掉后半段', state.s3.hoverCut === 'right' ? 'rgba(206, 52, 42, 0.96)' : 'rgba(42, 30, 22, 0.92)', scBorderR, nowSec + 1.5);
    } else if (!s3.found) {
      var px = s3MinToX(state.s3.scrubMin);
      ctx.strokeStyle = '#FFE885';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(px, fr.y - 16);
      ctx.lineTo(px, fr.y + fr.h + 6);
      ctx.stroke();
      drawRpgBadge(px, fr.y - 28, '▼ ' + minToStr(state.s3.scrubMin), 'rgba(217, 98, 28, 0.95)', '#FFF2B8', 0);
    }
    ctx.restore();

    // 4. Falling Severed Filmstrip Physics!
    if (state.s3.fallingStrip) {
      var fs = state.s3.fallingStrip;
      fs.t += dt;
      fs.vy += 680 * dt;
      fs.y += fs.vy * dt;
      fs.rot += fs.vrot * dt;
      ctx.save();
      ctx.translate(fs.x + fs.w / 2, fs.y + fs.h / 2);
      ctx.rotate(fs.rot);
      ctx.globalAlpha = Math.max(0, 1 - fs.t / 1.1);
      roundRect(-fs.w / 2, -fs.h / 2, fs.w, fs.h, 8);
      ctx.fillStyle = '#3C5978';
      ctx.fill();
      ctx.strokeStyle = '#FFD27D';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#FFF';
      ctx.font = '900 14px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('✂️ ' + fs.label, 0, 5);
      ctx.restore();
      if (fs.t > 1.1) state.s3.fallingStrip = null;
    }
  }

  /* ==================== Master 60fps Game Loop ==================== */
  var lastTs = performance.now();
  function frame(ts) {
    var dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    var nowSec = ts / 1000;

    ctx.clearRect(0, 0, CW, CH);

    if (state.view === 'HUB') {
      updateHub(dt, nowSec);
      renderHub(nowSec);
    } else if (state.view === 'S1' && state.stations) {
      renderS1(dt, nowSec);
    } else if (state.view === 'S2' && state.stations) {
      renderS2(dt, nowSec);
    } else if (state.view === 'S3' && state.stations) {
      renderS3(dt, nowSec);
    } else {
      drawCoverImage('hubMap', 'hubFallback', 0.35);
    }

    // Warm drifting sunlight motes
    ctx.save();
    for (var i = 0; i < ambientDust.length; i++) {
      var d = ambientDust[i];
      d.x = (d.x + d.vx * dt + CW) % CW;
      d.y = (d.y + d.vy * dt + CH) % CH;
      ctx.fillStyle = 'rgba(255, 232, 178, ' + d.a + ')';
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Update & render burst particles
    for (var pi = particles.length - 1; pi >= 0; pi--) {
      var p = particles[pi];
      p.life -= dt;
      if (p.life <= 0) { particles.splice(pi, 1); continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (!p.smoke) p.vy += 260 * dt;
      else p.r += dt * 10;
      ctx.save();
      ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Update & render floating combat/clue popups
    for (var fi = floatTexts.length - 1; fi >= 0; fi--) {
      var f = floatTexts[fi];
      f.life -= dt;
      if (f.life <= 0) { floatTexts.splice(fi, 1); continue; }
      f.y -= 38 * dt;
      ctx.save();
      ctx.globalAlpha = clamp(f.life / (f.maxLife * 0.6), 0, 1);
      ctx.font = '900 18px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(18, 12, 8, 0.85)';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
      ctx.restore();
    }

    requestAnimationFrame(frame);
  }

  /* ==================== Bootstrap ==================== */
  initLogin();
  requestAnimationFrame(frame);
})();
