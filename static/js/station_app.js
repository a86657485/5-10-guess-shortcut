/* 第10号智能驿站大追查 · 学生端主交互逻辑（严格兼容 Win7 Chrome 109，无答案残留、无教师入口） */
(function () {
  'use strict';

  var STORAGE_KEY = 'g5l10_v2_student';
  var SEEN_STORY_KEY = 'g5l10_v2_story_seen';

  var state = {
    roster: [],
    classes: ['501', '502', '503', '504'],
    selectedClass: '501',
    selectedStudentId: '',
    profile: null,
    stations: null,
    view: 'LOGIN',
    undoStack: [],
    s1: { unsortedMode: false, chaosMap: [], triadAns: {}, obsAns: {}, misses: 0, contrast: null },
    s2: { scale: 1000, visitedScales: [1000], scaleAns: '', chipOrder: [], gtBranch: '', ltBranch: '', misses: 0, lastChipRun: null },
    s3: { triadAns: {}, pending: null, replayFrames: null, misses: 0, wrapAns: '' },
    storySeen: {},
    modalLockFirstTime: false
  };

  try {
    state.storySeen = JSON.parse(localStorage.getItem(SEEN_STORY_KEY) || '{}') || {};
  } catch (e) {
    state.storySeen = {};
  }

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function minToStr(m) {
    var hh = Math.floor(m / 60);
    var mm = m % 60;
    return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
  }
  function announce(msg) {
    var el = $('srAnnouncer');
    if (el) el.textContent = msg;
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

  /* Lightweight WebAudio chime (gracefully ignored if blocked on non-HTTPS) */
  function playTone(ok) {
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      var ctx = new Ctx();
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = ok ? 'triangle' : 'sawtooth';
      osc.frequency.setValueAtTime(ok ? 523 : 220, ctx.currentTime);
      if (ok) osc.frequency.exponentialRampToValueAtTime(784, ctx.currentTime + 0.16);
      else osc.frequency.exponentialRampToValueAtTime(150, ctx.currentTime + 0.18);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.25);
    } catch (e) {}
  }

  function shakeEl(el) {
    if (!el) return;
    el.classList.remove('shake');
    void el.offsetWidth;
    el.classList.add('shake');
    playTone(false);
    setTimeout(function () { el.classList.remove('shake'); }, 420);
  }

  function showCelebrate(icon, title, desc, btnLabel, onContinue) {
    playTone(true);
    $('fxIcon').textContent = icon || '🎉';
    $('fxTitle').textContent = title;
    $('fxDesc').textContent = desc;
    var btn = $('fxContinueBtn');
    btn.textContent = btnLabel || '继续 →';
    btn.onclick = function () {
      $('fxOverlay').classList.remove('show');
      if (onContinue) onContinue();
    };
    $('fxOverlay').classList.add('show');
    // Lightweight <=16 confetti ribbons (Win7 Chrome 109 friendly)
    var colors = ['#D9621C', '#F28C28', '#345982', '#1F7A5A', '#F5B82E'];
    for (var i = 0; i < 16; i++) {
      var p = document.createElement('div');
      p.className = 'confetti-piece';
      p.style.left = (8 + Math.random() * 84) + '%';
      p.style.background = colors[i % colors.length];
      p.style.animationDelay = (Math.random() * 0.28) + 's';
      document.body.appendChild(p);
      (function (node) { setTimeout(function () { if (node.parentNode) node.parentNode.removeChild(node); }, 1850); })(p);
    }
  }

  /* Reusable Accessible Modal (Frame-1 closable on replay/learn cards!) */
  function stopAnyModalVideo() {
    var v = $('modalBody') && $('modalBody').querySelector('video');
    if (v) { try { v.pause(); } catch (e) {} }
  }
  function openModal(title, htmlContent, opts) {
    var lockFirst = !!(opts && opts.lockFirst);
    var isTheater = !!(opts && opts.theater);
    state.modalLockFirstTime = lockFirst;
    $('modalTitle').textContent = title;
    $('modalBody').innerHTML = htmlContent;
    if ($('modalCard')) $('modalCard').classList.toggle('theater', isTheater);
    $('modalCloseBtn').style.display = lockFirst ? 'none' : 'inline-flex';
    $('modalOverlay').classList.add('show');
    if (!lockFirst) $('modalCloseBtn').focus();
  }
  function closeModal() {
    if (state.modalLockFirstTime) return;
    stopAnyModalVideo();
    $('modalOverlay').classList.remove('show');
    if ($('modalCard')) $('modalCard').classList.remove('theater');
  }
  $('modalCloseBtn').onclick = closeModal;
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && $('modalOverlay').classList.contains('show')) {
      closeModal();
    } else if (e.key === 'Backspace' && !/INPUT|TEXTAREA|SELECT/.test((e.target || {}).tagName)) {
      if (state.view === 'S1' || state.view === 'S2' || state.view === 'S3') {
        e.preventDefault();
        doUndo();
      }
    }
  });

  /* ==================== Immersive Storyboard Theater & Learn Cards ==================== */
  var STORY_THEATERS = {
    HUB: {
      title: '序幕 · 第 10 号智能驿站紧急失窃案',
      cta: '接下委托，前往驿站大厅 →',
      allowVideo: true,
      frames: [
        {
          scene: '/static/assets/story_hub_crisis.jpg',
          tag: '序幕 1/4 · 放学后的突发警报',
          who: '阿星', role: '驿站管理员', portrait: '/static/assets/bust_axing.png', tone: 'blue',
          text: '糟了！明天校园科技节展示用的神秘盲盒就寄存在 10 号快递柜里。我刚放学来取，柜门竟然大开着，箱子不见了，地上只剩一条散落的科技节彩带！'
        },
        {
          scene: '/static/assets/scene_empty_shelf.jpg',
          tag: '序幕 2/4 · 线索中断',
          who: '小南', role: '驿站小工程师', portrait: '/static/assets/bust_xiaonan.png', tone: 'orange',
          text: '我查了门口日志：今天确实有人误打开了 10 号柜，但没留下取件人姓名！要想追回盲盒，必须顺着三条线索追查——先从百格储物墙取出单号存根，再进云端总库查异常时段，最后翻出监控抓拍真相！'
        },
        {
          scene: '/static/assets/story_s1_battery.jpg',
          tag: '序幕 3/4 · 处处告急',
          who: '阿星', role: '驿站管理员', portrait: '/static/assets/bust_axing.png', tone: 'blue',
          text: '可是偏偏赶上今晚驿站电路检修！百格储物墙只剩 7 格电，云端总库足足堆了 1000 条单号，监控录像更是长达 12 小时……要是按老办法从头挨个查，天黑都查不完！'
        },
        {
          scene: '/static/assets/bg_hub.jpg',
          tag: '序幕 4/4 · 摆在你面前的难题',
          who: '小南', role: '驿站小工程师', portrait: '/static/assets/bust_xiaonan.png', tone: 'orange',
          text: '别慌！越是东西多、时间紧，越不能盲目从第 1 个硬翻。我们一起走进三处现场，亲手试一试能不能找出一条既快又稳的查找捷径！',
          question: '🔍 情景问题：面对 100 个储物格、1000 条总库记录和 12 小时监控，为什么“从头挨个找”肯定行不通？怎样才能在极少步数内迅速锁定目标？'
        }
      ]
    },
    S1: {
      title: '第一章 · 百格储物墙电量告急',
      cta: '站到储物墙前，开始探测 →',
      frames: [
        {
          scene: '/static/assets/story_s1_battery.jpg',
          tag: '第一章 1/3 · 电表亮起红灯',
          who: '阿星', role: '驿站管理员', portrait: '/static/assets/bust_axing.png', tone: 'blue',
          text: '记录盲盒快递单号的回执卡，就锁在这面从 1 号排到 100 号的智能储物墙里！可是你看旁边的电表——备用电池红灯狂闪，只够发射最后 7 次探测脉冲！'
        },
        {
          scene: '/static/assets/story_s1_battery.jpg',
          tag: '第一章 2/3 · 老办法彻底失灵',
          who: '小南', role: '驿站小工程师', portrait: '/static/assets/bust_xiaonan.png', tone: 'orange',
          text: '阿星刚才急着想从 1 号、2 号、3 号一个个试开，被我拦住了：7 格电从头试连十分之一都查不到！不过好消息是，柜号按 1 到 100 排好了顺序，每次探测都会告诉你猜的号比目标“大了”还是“小了”。'
        },
        {
          scene: '/static/assets/bg_axis.jpg',
          tag: '第一章 3/3 · 你的破局挑战',
          who: '小南', role: '驿站小工程师', portrait: '/static/assets/bust_xiaonan.png', tone: 'orange',
          text: '马上轮到你操控脉冲游标了！你也可以先故意点一个靠边的号试试看，对比一下每次到底能排除多少个不可能的柜子。',
          question: '🔍 情景问题：100 个排好顺序的柜子只剩 7 次探测机会，第一发脉冲瞄准哪里，才能不管提示“大了”还是“小了”，都稳稳排除掉最多柜子？如果柜号被打乱了，这招还灵吗？'
        }
      ]
    },
    S2: {
      title: '第二章 · 云端物流总库千单堵车',
      cta: '进入总库赛道，迎战小慢 →',
      frames: [
        {
          scene: '/static/assets/story_s2_warehouse.jpg',
          tag: '第二章 1/3 · 老机器小慢累冒烟了',
          who: '阿星', role: '驿站管理员', portrait: '/static/assets/bust_axing.png', tone: 'blue',
          text: '好耶，回执单密码到手！可一进云端总库我就傻眼了——今天的记录从 1 号一路排到 1000 号！老式机器人「小慢」拿着放大镜从第 1 条慢慢核对，才刚起步头顶就已经冒白烟啦！'
        },
        {
          scene: '/static/assets/story_s2_warehouse.jpg',
          tag: '第二章 2/3 · 规模放大十倍、一亿倍呢？',
          who: '小慢', role: '顺序扫描老机器', portrait: '/static/assets/bust_xiaoman.png', tone: 'blue',
          text: '呼哧……呼哧……1000 条记录我一条条查，运气不好得翻满 1000 次！要是双十一总库涨到 1 万条、100 万条甚至 1 亿条，我翻上好几年也找不完呀……'
        },
        {
          scene: '/static/assets/story_s2_warehouse.jpg',
          tag: '第二章 3/3 · 飙车并改造机器人大脑',
          who: '小南', role: '驿站小工程师', portrait: '/static/assets/bust_xiaonan.png', tone: 'orange',
          text: '小慢缺的不是马达，而是一颗懂捷径的算法芯片！我们先跟小慢在 1～1000 赛道来场极速对决，再把规模推杆一路推到 1 亿，最后亲手帮新机器人装上三步芯片！',
          question: '🔍 情景问题：范围一下子扩大到 1000 甚至 1 亿，你刚才的折半捷径需要多花几步？怎样把这套思路拆成机器也能严格执行的“三步算法”？'
        }
      ]
    },
    S3: {
      title: '第三章 · 夕阳监控剪辑室 12 小时困局',
      cta: '拿起剪刀，进入监控剪辑室 →',
      frames: [
        {
          scene: '/static/assets/story_s3_monitor.jpg',
          tag: '第三章 1/3 · 最后一条线索',
          who: '阿星', role: '驿站管理员', portrait: '/static/assets/bust_axing.png', tone: 'blue',
          text: '总库芯片立大功啦！系统查出 10 号柜的异常开柜记录，就发生在今天早上 08:00 到晚上 20:00 之间——整整 12 个小时的监控胶片全摆在这台剪辑机上！'
        },
        {
          scene: '/static/assets/story_s3_monitor.jpg',
          tag: '第三章 2/3 · 没有“大了小了”，还只剩 6 格电',
          who: '小南', role: '驿站小工程师', portrait: '/static/assets/bust_xiaonan.png', tone: 'orange',
          text: '麻烦来了：剪辑台备用电池只剩最后 6 格电，最多定格看 6 次画面！而且监控里没有数字，不会提示“大了”还是“小了”——我们唯一能看清的，是那一刻画面里盲盒「还在柜里」还是「已经空了」。'
        },
        {
          scene: '/static/assets/story_s3_monitor.jpg',
          tag: '第三章 3/3 · 亲手落剪锁定真相',
          who: '阿星', role: '驿站管理员', portrait: '/static/assets/bust_axing.png', tone: 'blue',
          text: '这下全靠你的推理啦！先理清查监控的“三要素”，再拨动播放头定格查看画面，亲手拿起剪刀把不可能出事的那半段胶片剪掉！',
          question: '🔍 情景问题：面对 08:00–20:00 整整 12 小时监控，如果定格某一刻看到箱子“还在”或“已空”，分别说明错拿发生在之前还是之后？该剪掉哪一半胶片？'
        }
      ]
    },
    S3_CAUGHT: {
      title: '🎬 破案大揭秘 · 抓到抱错盲盒的家伙啦！',
      cta: '完成结案小结，开启分层考核 →',
      frames: [
        {
          scene: '/static/assets/cam_caught.jpg',
          tag: '破案瞬间 1/2 · 监控高清定格',
          who: '阿星', role: '驿站管理员', portrait: '/static/assets/bust_axing.png', tone: 'blue',
          text: '快看定格画面！！抱着 10 号盲盒悄悄溜走的竟然不是小偷，而是迷糊的老机器人「小慢」——它以为这是要送去校园操场科技节展台的普通快递箱，顺手抱走啦！'
        },
        {
          scene: '/static/assets/cam_caught.jpg',
          tag: '破案瞬间 2/2 · 终极线索指向迷雾操场',
          who: '小慢', role: '迷糊老机器', portrait: '/static/assets/bust_xiaoman.png', tone: 'blue',
          text: '哎呀不好意思！刚才操场起大雾，我把箱子放在校园 10×10 操场网格的某个角落忘记记位置了……你们在驿站完成结案考核后，就能带上声呐雷达去操场帮我找回来！',
          question: '🎉 太棒了！你只用几刀就查清了 12 小时监控！快回到剪辑室盖章结案，通关考核后解锁《迷雾校园 10×10 声呐寻箱》找回盲盒吧！'
        }
      ]
    }
  };

  function showStory(key, forceReplay, onDone) {
    var theater = STORY_THEATERS[key] || STORY_THEATERS.HUB;
    var frames = theater.frames;
    var alreadySeen = !!state.storySeen[key];
    var isTestUser = !!(state.profile && state.profile.isTest);
    // Replay, 2nd+ visit, or teacher test mode: closable immediately from Frame 1!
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

      var vidToggleHtml = theater.allowVideo
        ? '<button type="button" class="story-vid-btn" id="storyVidToggle">' + (videoMode ? '🖼 切回分镜插画' : '▶ 点播 20 秒现场短片') + '</button>'
        : '';

      var qHtml = cur.question
        ? '<div class="story-question">' + esc(cur.question) + '</div>'
        : '';

      var html = ''
        + '<div class="story-stage">'
        +   stageInner
        + '  <span class="story-scene-pill">' + esc(cur.tag) + '</span>'
        +   vidToggleHtml
        + '  <div class="story-dots" aria-hidden="true">' + dotsHtml + '</div>'
        + '</div>'
        + '<div class="story-dialog">'
        + '  <img class="story-portrait' + (cur.tone === 'blue' ? ' blue' : '') + '" src="' + cur.portrait + '" alt="' + esc(cur.who) + '">'
        + '  <div style="flex:1;min-width:0">'
        + '    <div class="story-speaker"><strong class="' + (cur.tone === 'blue' ? 'blue' : '') + '">' + esc(cur.who) + '</strong>'
        + '      <span class="story-role">' + esc(cur.role) + '</span></div>'
        + '    <p class="story-text">' + esc(cur.text) + '</p>'
        + '  </div>'
        + '</div>'
        + qHtml
        + '<div class="story-foot">'
        + '  <div style="display:flex;align-items:center;gap:8px">'
        + (idx > 0 ? '<button type="button" class="btn ghost" id="storyPrevBtn" style="min-height:36px;padding:0 12px;font-size:13px">← 上一幕</button>' : '')
        + '    <span style="font-size:12px;color:#52657A">分镜 ' + (idx + 1) + ' / ' + frames.length + (canCloseNow ? '（随时可点右上角 × 或 Esc 关闭）' : '') + '</span>'
        + '  </div>'
        + '  <button type="button" class="btn primary focus-ring" id="storyNextBtn">' + (isLast ? esc(theater.cta) : '下一幕 →') + '</button>'
        + '</div>';

      openModal((forceReplay ? '剧情回放 · ' : '') + theater.title, html, { lockFirst: !canCloseNow, theater: true });

      if ($('storyVidToggle')) {
        $('storyVidToggle').onclick = function () {
          stopAnyModalVideo();
          videoMode = !videoMode;
          renderStep();
        };
      }
      if ($('storyPrevBtn')) {
        $('storyPrevBtn').onclick = function () {
          stopAnyModalVideo();
          videoMode = false;
          idx = Math.max(0, idx - 1);
          renderStep();
        };
      }
      $('storyNextBtn').onclick = function () {
        stopAnyModalVideo();
        videoMode = false;
        if (!isLast) {
          idx++;
          renderStep();
        } else {
          finishStory();
        }
      };
    }
    renderStep();
  }

  function showLearnCard(st) {
    if (st === 'S1') {
      var svgDiagram = ''
        + '<svg viewBox="0 0 520 132" width="100%" style="display:block;background:#FFF;border:1.5px solid #E2D5C0;border-radius:12px;padding:6px;margin-bottom:10px">'
        + '<text x="10" y="16" font-size="11.5" font-weight="800" fill="#345982">教材图示（目标 58）：蓝＝已排除　橙＝剩余待查范围</text>'
        + '<rect x="14" y="26" width="492" height="10" rx="5" fill="#F28C28"/><line x1="258" y1="22" x2="258" y2="40" stroke="#1E2B3A" stroke-width="2"/><text x="14" y="48" font-size="10" fill="#1E2B3A">1</text><text x="252" y="48" font-size="10" font-weight="800" fill="#D9621C">50</text><text x="488" y="48" font-size="10" fill="#1E2B3A">100</text>'
        + '<rect x="14" y="54" width="246" height="10" rx="5" fill="#5F83AD"/><rect x="260" y="54" width="246" height="10" rx="5" fill="#F28C28"/><line x1="382" y1="50" x2="382" y2="68" stroke="#1E2B3A" stroke-width="2"/><text x="258" y="75" font-size="10" fill="#1E2B3A">51</text><text x="376" y="75" font-size="10" font-weight="800" fill="#D9621C">75</text>'
        + '<rect x="14" y="81" width="246" height="10" rx="5" fill="#5F83AD"/><rect x="260" y="81" width="118" height="10" rx="5" fill="#F28C28"/><rect x="378" y="81" width="128" height="10" rx="5" fill="#5F83AD"/><line x1="318" y1="77" x2="318" y2="95" stroke="#1E2B3A" stroke-width="2"/><text x="312" y="102" font-size="10" font-weight="800" fill="#D9621C">62</text><text x="370" y="102" font-size="10" fill="#1E2B3A">74</text>'
        + '<rect x="14" y="108" width="246" height="10" rx="5" fill="#5F83AD"/><rect x="260" y="108" width="56" height="10" rx="5" fill="#F28C28"/><rect x="316" y="108" width="190" height="10" rx="5" fill="#5F83AD"/><text x="258" y="128" font-size="10" fill="#1E2B3A">51</text><text x="308" y="128" font-size="10" font-weight="800" fill="#D9621C">61</text>'
        + '</svg>';
      openModal('先学卡 · 认识二分法与蓝橙线段', svgDiagram
        + '<div class="fb-banner warn"><b>30 秒通关口诀：</b><br>① 只有在<b>排好顺序</b>的数据里才能用二分法；<br>② 每次拖到<b>亮橙色范围的正中间</b>探测；<br>③ 提示「小了」就排除左半（变蓝），提示「大了」就排除右半，每次把范围缩小约一半！</div>');
    } else if (st === 'S2') {
      openModal('先学卡 · 扩大规模与二分三步算法',
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px">'
        + '<div class="card" style="box-shadow:none"><b>数据规模变大时</b><p style="font-size:13px;margin:6px 0 0;color:#4A5D70">1～1000 最多 <b>10 次</b><br>1～1 万 最多 <b>14 次</b><br>1～100 万 最多 <b>20 次</b><br>1～1 亿 仅约 <b>27 次</b>（顺序需约 3 年！）</p></div>'
        + '<div class="card" style="box-shadow:none"><b>二分法三步算法</b><p style="font-size:13px;margin:6px 0 0;color:#4A5D70">① 取中间位置的数与目标比较，相等则成功；<br>② 不等就以中点分两半，中点大查小半，否则查大半；<br>③ 重复以上两步，直到找到。</p></div>'
        + '</div><div class="fb-banner ok">待会装芯片时，你可以故意接反一次看看机器探针会撞进哪里！</div>');
    } else if (st === 'S3') {
      openModal('先学卡 · 用二分法查 12 小时监控',
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px">'
        + '<div style="text-align:center"><img src="/static/assets/cam_yes.jpg" alt="货还在" style="width:100%;border-radius:10px;border:2px solid #1F7A5A"><div style="font-size:13px;font-weight:800;color:#1F7A5A;margin-top:4px">画面里箱子还在 → 之后才被拿走 → 剪掉前半段！</div></div>'
        + '<div style="text-align:center"><img src="/static/assets/cam_no.jpg" alt="货不在" style="width:100%;border-radius:10px;border:2px solid #C43D33"><div style="font-size:13px;font-weight:800;color:#C43D33;margin-top:4px">画面里柜子已空 → 之前已被拿走 → 剪掉后半段！</div></div>'
        + '</div><div class="fb-banner warn">先拨播放头到 08:00～20:00 的正中间（14:00）定格，看清画面再亲手点剪刀！</div>');
    }
  }

  /* ==================== Login & Session ==================== */
  function loadRoster() {
    api('/api/roster').then(function (res) {
      state.roster = res.data.students || [];
      state.classes = res.data.classes || ['501', '502', '503', '504'];
      renderLoginUI();
      checkAutoResumeOrJump();
    });
  }

  function renderLoginUI() {
    var tabs = $('classTabs');
    tabs.innerHTML = state.classes.map(function (c) {
      return '<button type="button" class="class-tab' + (c === state.selectedClass ? ' on' : '') + '" data-c="' + c + '">' + c + ' 班</button>';
    }).join('');
    Array.prototype.forEach.call(tabs.querySelectorAll('button'), function (b) {
      b.onclick = function () {
        state.selectedClass = this.getAttribute('data-c');
        state.selectedStudentId = '';
        renderLoginUI();
      };
    });

    var q = ($('nameSearch').value || '').trim();
    var list = state.roster.filter(function (s) {
      return s.classId === state.selectedClass && (!q || s.name.indexOf(q) >= 0);
    });
    var grid = $('nameGrid');
    if (!list.length) {
      grid.innerHTML = '<div style="grid-column:1/-1;font-size:12.5px;color:#52657A;padding:8px">未找到匹配姓名，请核对班级或联系老师更新本班花名册。</div>';
    } else {
      grid.innerHTML = list.map(function (s) {
        return '<button type="button" class="name-btn' + (s.id === state.selectedStudentId ? ' on' : '') + '" data-id="' + esc(s.id) + '">' + esc(s.name) + '</button>';
      }).join('');
      Array.prototype.forEach.call(grid.querySelectorAll('button'), function (b) {
        b.onclick = function () {
          state.selectedStudentId = this.getAttribute('data-id');
          $('loginErr').textContent = '';
          renderLoginUI();
        };
      });
    }
  }
  $('nameSearch').oninput = renderLoginUI;
  $('loginGoBtn').onclick = function () {
    if (!state.selectedStudentId) {
      $('loginErr').textContent = '请先从本班花名册中搜索并点选你的姓名！';
      shakeEl($('nameGrid'));
      return;
    }
    var stu = state.roster.find(function (x) { return x.id === state.selectedStudentId; });
    if (!stu) {
      $('loginErr').textContent = '未在当前班级名单中找到该姓名，请重新点选！';
      return;
    }
    doLogin({ studentId: stu.id, classId: stu.classId, name: stu.name }, null);
  };

  function doLogin(payload, jumpTarget) {
    api('/api/login', { method: 'POST', body: JSON.stringify(payload) }).then(function (res) {
      if (res.status !== 200 || !res.data.ok) {
        $('loginErr').textContent = (res.data && res.data.message) || '登录失败，请重试';
        return;
      }
      state.profile = res.data.profile;
      state.stations = res.data.stations;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
          studentId: state.profile.studentId,
          classId: state.profile.classId,
          name: state.profile.name,
          isTest: !!state.profile.isTest
        }));
      } catch (e) {}
      syncHud();
      if (jumpTarget) {
        navigateTo(jumpTarget, true);
      } else {
        navigateTo('HUB', false);
        if (!state.storySeen.HUB && !state.profile.isTest) showStory('HUB', false);
      }
    });
  }

  function checkAutoResumeOrJump() {
    var qs = new URLSearchParams(location.search);
    var sidParam = qs.get('sid') || '';
    var jump = (qs.get('jump') || qs.get('station') || '').toUpperCase();
    if (sidParam) {
      doLogin({ studentId: sidParam }, jump || 'HUB');
      return;
    }
    try {
      var saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      if (saved && saved.studentId && !saved.isTest) {
        api('/api/student/state?sid=' + encodeURIComponent(saved.studentId)).then(function (res) {
          if (res.status === 200 && res.data.profile) {
            state.profile = res.data.profile;
            state.stations = res.data.stations;
            syncHud();
            navigateTo(jump || 'HUB', !!jump);
          }
        });
      }
    } catch (e) {}
  }

  $('switchUserBtn').onclick = function () {
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
    state.profile = null;
    state.stations = null;
    state.view = 'LOGIN';
    syncHud();
    showView('LOGIN');
  };

  /* ==================== Navigation & HUD ==================== */
  function syncHud() {
    var logged = !!state.profile;
    ['navPills', 'whoChip', 'starChip', 'undoBtn', 'hintBtn', 'switchUserBtn'].forEach(function (id) {
      $(id).classList.toggle('hidden', !logged);
    });
    if (!logged) return;
    var p = state.profile;
    $('whoChip').textContent = p.classId + ' 班 · ' + p.name;
    $('starChip').textContent = '★ ' + (p.stars || 0) + ' · ' + (p.points || 0) + '分';
    $('hintBtn').textContent = '通关法宝 ' + p.hintRemaining;
    $('hintBtn').disabled = p.hintRemaining <= 0;

    var sp = p.stationPass || {};
    var isTest = !!p.isTest;
    Array.prototype.forEach.call($('navPills').querySelectorAll('button'), function (b) {
      var target = b.getAttribute('data-go');
      b.classList.toggle('active', target === state.view);
      b.classList.remove('done', 'locked');
      if (target === 'S1' || target === 'S2' || target === 'S3') {
        if (sp[target]) b.classList.add('done');
      } else if (target === 'EXAM') {
        if (p.basePassed) b.classList.add('done');
        else if (!p.examUnlocked && !isTest) b.classList.add('locked');
      } else if (target === 'REWARD') {
        if (!p.rewardUnlocked && !isTest) b.classList.add('locked');
      }
    });
  }

  function showView(v) {
    state.view = v;
    var map = { LOGIN: 'viewLogin', HUB: 'viewHub', S1: 'viewS1', S2: 'viewS2', S3: 'viewS3' };
    Object.keys(map).forEach(function (k) {
      $(map[k]).classList.toggle('on', k === v);
    });
    syncHud();
    notifyHostView();
  }

  function navigateTo(target, skipStory) {
    var t = String(target || 'HUB').toUpperCase();
    var p = state.profile;
    var isTest = !!(p && p.isTest);
    if (t === 'INTRO') { location.href = '/intro/'; return; }
    if (t === 'EXAM') {
      if (!isTest && p && !p.examUnlocked) {
        openModal('先完成三章追查！', '<div class="fb-banner warn">还需要集齐 <b>① 储物墙 → ② 总库飙车 → ③ 监控剪辑</b> 的全部通关线索，完成后分层考核会自动为你解锁！</div>');
        return;
      }
      location.href = '/static/exam.html' + (location.search || '');
      return;
    }
    if (t === 'REWARD') {
      if (!isTest && p && !p.rewardUnlocked) {
        openModal('奖励小游戏尚未解锁', '<div class="fb-banner warn">完成三章并在<b>分层考核基础层达到 80%（≥13/16）</b>后，即可解锁《迷雾校园 10×10 声呐寻箱》！</div>');
        return;
      }
      location.href = '/static/reward.html' + (location.search || '');
      return;
    }
    if (t === 'HUB') {
      showView('HUB');
      renderHub();
      return;
    }
    if (t === 'S1') {
      showView('S1');
      renderS1();
      if (!skipStory && !state.storySeen.S1 && !isTest) showStory('S1', false);
      return;
    }
    if (t === 'S2') {
      showView('S2');
      renderS2();
      if (!skipStory && !state.storySeen.S2 && !isTest) showStory('S2', false);
      return;
    }
    if (t === 'S3') {
      showView('S3');
      renderS3();
      if (!skipStory && !state.storySeen.S3 && !isTest) showStory('S3', false);
      return;
    }
  }

  Array.prototype.forEach.call(document.querySelectorAll('[data-go]'), function (btn) {
    btn.onclick = function () { navigateTo(this.getAttribute('data-go'), false); };
  });

  /* ==================== Hub Renderer ==================== */
  function renderHub() {
    var p = state.profile;
    if (!p) return;
    var sp = p.stationPass || {};
    var isTest = !!p.isTest;
    var nextId = !sp.S1 ? 'S1' : (!sp.S2 ? 'S2' : (!sp.S3 ? 'S3' : (!p.basePassed ? 'EXAM' : 'REWARD')));
    var leads = {
      S1: '第一步：先去「① 智能储物墙」，用最少步数开锁取出总库单号卡！',
      S2: '单号拿到啦！快去「② 云端物流总库」，飙赢慢吞吞老机器并装填芯片！',
      S3: '锁定 08:00～20:00！快进「③ 监控剪辑室」，手剪胶片揪出真相！',
      EXAM: '太棒了，三章全部破案！快进入「分层考核」，达标就能开启 10×10 声呐寻箱！',
      REWARD: '大获全胜！快去「10×10 声呐寻箱」帮阿星找回校园里的盲盒箱吧！'
    };
    $('hubLeadText').textContent = leads[nextId];

    var tiles = [
      { id: 'S1', tag: sp.S1 ? '已通关 ★' : '第一章 · 脉冲解谜', title: '① 智能储物墙', desc: '1–100 折半锁柜＋打乱反例', done: !!sp.S1, locked: false },
      { id: 'S2', tag: sp.S2 ? '已通关 ★' : '第二章 · 双屏飙车', title: '② 云端物流总库', desc: '1千飙到1亿＋通电三步芯片', done: !!sp.S2, locked: false },
      { id: 'S3', tag: sp.S3 ? '已通关 ★' : '第三章 · 胶片举证', title: '③ 监控剪辑室', desc: '看真图落剪刀，揪出错拿真相', done: !!sp.S3, locked: false },
      { id: 'EXAM', tag: p.basePassed ? '已达标 ✓' : (p.examUnlocked || isTest ? '已解锁 · 去挑战' : '三章齐后开考'), title: '④ 分层考核', desc: '基础16题(≥13达标)＋挑战4题', done: !!p.basePassed, locked: !p.examUnlocked && !isTest },
      { id: 'REWARD', tag: p.rewardUnlocked || isTest ? '已解锁 · 拓展寻宝' : '基础达80%解锁', title: '⑤ 10×10 声呐寻箱', desc: '二维折半雷达，找回盲盒箱', done: (p.rewardRuns || 0) > 0, locked: !p.rewardUnlocked && !isTest }
    ];
    var dock = $('hubDock');
    dock.innerHTML = tiles.map(function (t) {
      var cls = 'station-tile' + (t.done ? ' done' : '') + (t.id === nextId ? ' next focus-ring' : '') + (t.locked ? ' locked' : '');
      return '<button type="button" class="' + cls + '" data-hub="' + t.id + '">'
        + '<span class="st-tag">' + t.tag + '</span>'
        + '<span class="st-title">' + t.title + '</span>'
        + '<span class="st-desc">' + t.desc + '</span>'
        + '</button>';
    }).join('');
    Array.prototype.forEach.call(dock.querySelectorAll('button'), function (b) {
      b.onclick = function () { navigateTo(this.getAttribute('data-hub'), false); };
    });
  }
  $('hubReplayBtn').onclick = function () { showStory('HUB', true); };

  /* ==================== Station 1: Smart Locker Wall ==================== */
  function renderS1() {
    var s1 = state.stations.S1;
    var ev = state.profile.evidence;
    var lo = s1.lo, hi = s1.hi;
    var remain = hi - lo + 1;
    var prob = (100 / Math.max(1, remain)).toFixed(remain > 10 ? 1 : 0);

    $('s1RangeHead').textContent = s1.found
      ? '已打开 ' + s1.target + ' 号柜！取到总库单号卡！'
      : '当前亮橙待查：' + lo + ' ～ ' + hi + ' 号（剩 ' + remain + ' 格）';
    $('s1ProbChip').textContent = s1.found ? '命中率 100%!' : ('猜中机会 ' + prob + '%');

    // Sync slider bounds WITHOUT auto-snapping to midpoint!
    var slider = $('s1Slider');
    var curVal = Number(slider.value);
    if (!state.s1._inited) {
      curVal = s1.cursorInit || 18;
      state.s1._inited = true;
    }
    if (curVal < lo || curVal > hi) {
      // Gently nudge inside range at an edge (NEVER snapping to exact midpoint!)
      curVal = (curVal < lo) ? Math.min(hi, lo + Math.floor((hi - lo) * 0.2)) : Math.max(lo, hi - Math.floor((hi - lo) * 0.2));
    }
    slider.value = curVal;
    $('s1CursorVal').textContent = curVal + ' 号';

    // Orange active band on axis
    var leftPct = ((lo - 1) / 100) * 100;
    var widthPct = (remain / 100) * 100;
    $('s1Band').style.left = leftPct + '%';
    $('s1Band').style.width = widthPct + '%';
    // Dashed midpoint hint ONLY after 2+ misses (Three-Error Progressive Scaffolding!)
    var midPct = (((lo + hi) / 2 - 0.5) / 100) * 100;
    $('s1MidHint').style.left = midPct + '%';
    $('s1MidHint').classList.toggle('show', state.s1.misses >= 2 && !s1.found);

    // 100-locker visual wall
    var gridHtml = '';
    var chaos = state.s1.unsortedMode;
    for (var i = 1; i <= 100; i++) {
      var label = chaos ? state.s1.chaosMap[i - 1] : i;
      var cls = 'lcell';
      if (chaos) {
        cls += ' chaos';
      } else if (s1.found && i === s1.target) {
        cls += ' hit';
      } else if (i < lo || i > hi) {
        cls += ' excl';
      } else if (i === curVal) {
        cls += ' cursor';
      }
      gridHtml += '<button type="button" class="' + cls + '" data-num="' + i + '">' + label + '</button>';
    }
    $('s1Grid').innerHTML = gridHtml;
    Array.prototype.forEach.call($('s1Grid').querySelectorAll('button'), function (b) {
      b.onclick = function () {
        if (state.s1.unsortedMode || s1.found) return;
        var n = Number(this.getAttribute('data-num'));
        if (n < lo || n > hi) return;
        $('s1Slider').value = n;
        $('s1CursorVal').textContent = n + ' 号';
        renderS1();
      };
    });

    $('s1FireBtn').disabled = !!s1.found;
    $('s1FireBtn').classList.toggle('focus-ring', !s1.found);
    $('s1UnsortedBtn').classList.toggle('focus-ring', !!s1.found && !s1.unsortedTested);

    var s1EvKeys = ['guess100_half_ok', 'order_prereq_ok', 'triad_ok', 'half_observe_ok', 'half_rule_ok'];
    var doneCnt = s1EvKeys.filter(function (k) { return !!ev[k]; }).length;
    $('s1StepSummary').textContent = '合法折半：' + (s1.legalHalves || 0) + ' 次 ｜ 本章进度：' + doneCnt + '/5';

    renderS1TaskPane();
    notifyHostView({ phase: !s1.found ? 'guess' : (!ev.order_prereq_ok ? 'unsorted' : (!ev.triad_ok ? 'triad' : 'observe')) });
  }

  function renderS1TaskPane() {
    var s1 = state.stations.S1;
    var ev = state.profile.evidence;
    var pr = state.stations.prompts.S1;
    var pane = $('s1TaskPane');

    // Stage 1: Guessing & Edge-Contrast Log
    if (!s1.found || !ev.guess100_half_ok) {
      var contrastHtml = '';
      if (state.s1.contrast) {
        contrastHtml = '<div class="fb-banner err"><strong>偏边试猜对比停留：</strong><br>' + esc(state.s1.contrast.tip) + '</div>';
      }
      var retryNeed = (s1.found && !ev.guess100_half_ok)
        ? '<div class="fb-banner warn">刚才运气好猜中了，但折半次数还不足 2 次！点下方再练一轮体会连续折半：<br><button type="button" class="btn primary" id="s1RetryGuessBtn" style="margin-top:6px;min-height:34px">换个柜号再折半一次</button></div>'
        : '';
      var stepsHtml = (s1.steps || []).slice(-6).map(function (st) {
        var r = st.result === 'hit' ? '命中!' : (st.result === 'small' ? '小了 → 排左' : '大了 → 排右');
        return '<div style="display:flex;justify-content:space-between;padding:5px 8px;border-radius:8px;background:#FAF5EB;font-size:12.5px">'
          + '<span>第 ' + st.n + ' 刀：<b>' + st.guess + ' 号</b></span>'
          + '<span style="color:' + (st.isHalf ? '#1F7A5A' : '#C43D33') + ';font-weight:700">' + r + '（排 ' + st.eliminated + ' 格）</span>'
          + '</div>';
      }).join('') || '<div style="font-size:13px;color:#52657A">还没发射脉冲！拖动游标瞄准橙色区域，点击左下角「⚡ 发射脉冲探测」。</div>';

      pane.innerHTML = '<h3 style="margin:0;font-size:15.5px;color:#D9621C">任务 1/4：折半脉冲开锁（1–100）</h3>'
        + contrastHtml + retryNeed
        + '<div style="display:flex;flex-direction:column;gap:5px">' + stepsHtml + '</div>';
      if ($('s1RetryGuessBtn')) {
        $('s1RetryGuessBtn').onclick = function () { resetS1(true); };
      }
      return;
    }

    // Stage 2: Unsorted Counterexample Switch
    if (!ev.order_prereq_ok) {
      var uq = pr.unsorted;
      pane.innerHTML = '<h3 style="margin:0;font-size:15.5px;color:#345982">任务 2/4：把编号打乱还能二分吗？</h3>'
        + '<div class="fb-banner ' + (s1.unsortedTested ? 'ok' : 'warn') + '">'
        + (s1.unsortedTested ? '你已经亲眼看到了：编号乱序后，提示“小了”完全没法排除整半排！现在回答：' : '先点左侧上方蓝色按钮<b>「打乱编号试探」</b>，看看无序柜墙会发生什么！')
        + '</div>'
        + '<p style="font-size:13.5px;font-weight:800;margin:4px 0">' + esc(uq.prompt) + '</p>'
        + '<div class="choice-list" id="s1UnsortedChoices">'
        + uq.options.map(function (o) {
            return '<button type="button" class="choice-btn" data-cid="' + esc(o.id) + '">' + esc(o.text) + '</button>';
          }).join('')
        + '</div><div id="s1UnsortedMsg"></div>';
      Array.prototype.forEach.call($('s1UnsortedChoices').querySelectorAll('button'), function (b) {
        b.onclick = function () {
          var cid = this.getAttribute('data-cid');
          api('/api/s1/unsorted_answer', { method: 'POST', body: JSON.stringify({ studentId: state.profile.studentId, choice: cid }) }).then(function (r) {
            state.profile = r.data.profile;
            state.stations = r.data.stations;
            state.s1.unsortedMode = false;
            if (r.data.ok) {
              playTone(true);
              renderS1();
            } else {
              shakeEl(b);
              $('s1UnsortedMsg').innerHTML = '<div class="fb-banner err">' + esc(r.data.message) + '</div>';
            }
          });
        };
      });
      return;
    }

    // Stage 3: Triad Matching (with distractors, neutral unhighlighted choices)
    if (!ev.triad_ok) {
      var html = '<h3 style="margin:0;font-size:15.5px;color:#D9621C">任务 3/4：锁定储物墙查找的三要素</h3>';
      pr.triad.forEach(function (slot) {
        html += '<div style="margin-bottom:6px"><strong style="font-size:13px;color:#345982">' + esc(slot.label) + '：</strong><div class="choice-list" style="margin-top:3px">';
        slot.options.forEach(function (o) {
          var picked = state.s1.triadAns[slot.key] === o.id;
          html += '<button type="button" class="choice-btn' + (picked ? ' picked' : '') + '" data-tk="' + slot.key + '" data-tv="' + o.id + '">' + esc(o.text) + '</button>';
        });
        html += '</div></div>';
      });
      var ready = !!(state.s1.triadAns.object && state.s1.triadAns.range && state.s1.triadAns.condition);
      html += '<div id="s1TriadMsg"></div>'
        + '<button type="button" class="btn primary' + (ready ? ' focus-ring' : '') + '" id="s1TriadSubmit" ' + (ready ? '' : 'disabled') + '>锁定三要素</button>';
      pane.innerHTML = html;
      Array.prototype.forEach.call(pane.querySelectorAll('[data-tk]'), function (b) {
        b.onclick = function () {
          var k = this.getAttribute('data-tk'), v = this.getAttribute('data-tv');
          state.undoStack.push({ type: 's1_triad', prev: Object.assign({}, state.s1.triadAns) });
          state.s1.triadAns[k] = v;
          renderS1TaskPane();
        };
      });
      $('s1TriadSubmit').onclick = function () {
        api('/api/s1/triad', { method: 'POST', body: JSON.stringify({ studentId: state.profile.studentId, answers: state.s1.triadAns }) }).then(function (r) {
          state.profile = r.data.profile;
          state.stations = r.data.stations;
          if (r.data.ok) { playTone(true); renderS1(); }
          else {
            shakeEl($('s1TriadSubmit'));
            $('s1TriadMsg').innerHTML = '<div class="fb-banner err">' + esc(r.data.message) + '</div>';
          }
        });
      };
      return;
    }

    // Stage 4: Blue-Orange Diagram Observation & Halving Rule
    if (!ev.half_observe_ok || !ev.half_rule_ok) {
      var ohtml = '<h3 style="margin:0;font-size:15.5px;color:#1F7A5A">任务 4/4：总结蓝橙储物墙的缩圈规律</h3>';
      pr.observe.forEach(function (q) {
        ohtml += '<div style="margin-bottom:6px"><strong style="font-size:12.8px;color:#1E2B3A">' + esc(q.prompt) + '</strong><div class="choice-list" style="margin-top:3px">';
        q.options.forEach(function (o) {
          var picked = state.s1.obsAns[q.key] === o.id;
          ohtml += '<button type="button" class="choice-btn' + (picked ? ' picked' : '') + '" data-ok="' + q.key + '" data-ov="' + o.id + '">' + esc(o.text) + '</button>';
        });
        ohtml += '</div></div>';
      });
      var oready = !!(state.s1.obsAns.blue && state.s1.obsAns.orange && state.s1.obsAns.rule);
      ohtml += '<div id="s1ObsMsg"></div>'
        + '<button type="button" class="btn green' + (oready ? ' focus-ring' : '') + '" id="s1ObsSubmit" ' + (oready ? '' : 'disabled') + '>提交规律，拿下单号卡！</button>';
      pane.innerHTML = ohtml;
      Array.prototype.forEach.call(pane.querySelectorAll('[data-ok]'), function (b) {
        b.onclick = function () {
          state.undoStack.push({ type: 's1_obs', prev: Object.assign({}, state.s1.obsAns) });
          state.s1.obsAns[this.getAttribute('data-ok')] = this.getAttribute('data-ov');
          renderS1TaskPane();
        };
      });
      $('s1ObsSubmit').onclick = function () {
        api('/api/s1/observe', { method: 'POST', body: JSON.stringify({ studentId: state.profile.studentId, answers: state.s1.obsAns }) }).then(function (r) {
          state.profile = r.data.profile;
          state.stations = r.data.stations;
          if (r.data.ok) {
            renderS1();
            showCelebrate('🔓', '第一章通关！取得总库单号卡', '你已经掌握了“有序＋取中点折半”的绝招！带着单号冲进云端物流总库，飙赢老机器小慢吧！', '进入第二章 · 云端总库 →', function () {
              navigateTo('S2', false);
            });
          } else {
            shakeEl($('s1ObsSubmit'));
            $('s1ObsMsg').innerHTML = '<div class="fb-banner err">' + esc(r.data.message) + '</div>';
          }
        });
      };
      return;
    }

    // All done!
    pane.innerHTML = '<div class="fb-banner ok"><strong>第一章已全部通关！★</strong><br>你已掌握有序前提、二分三要素与蓝橙折半规律，获得总库单号卡！</div>'
      + '<button type="button" class="btn primary focus-ring" id="s1GoNext">前往第二章 · 云端总库飙车 →</button>';
    $('s1GoNext').onclick = function () { navigateTo('S2', false); };
  }

  $('s1Slider').oninput = function () {
    $('s1CursorVal').textContent = this.value + ' 号';
    renderS1();
  };
  $('s1FireBtn').onclick = function () {
    state.s1.unsortedMode = false;
    var val = Number($('s1Slider').value);
    api('/api/s1/guess', { method: 'POST', body: JSON.stringify({ studentId: state.profile.studentId, guess: val }) }).then(function (r) {
      state.profile = r.data.profile;
      state.stations = r.data.stations;
      var fb = $('s1Feedback');
      fb.textContent = r.data.message;
      if (!r.data.ok) {
        fb.className = 'fb-banner err';
        shakeEl($('s1Slider'));
      } else if (r.data.result === 'hit') {
        fb.className = 'fb-banner ok';
        state.s1.misses = 0;
        state.s1.contrast = null;
        playTone(true);
      } else {
        if (r.data.contrast) {
          state.s1.contrast = r.data.contrast;
          state.s1.misses++;
          fb.className = 'fb-banner warn';
          shakeEl($('s1Slider'));
          if (state.s1.misses >= 3) {
            openModal('小南的 1–10 迷你柜示范（看懂再回到 1–100）',
              '<div class="fb-banner warn">想象只有 1～10 号 10 个柜子：如果你猜边缘的 <b>2 号</b>，提示大了还好，提示小了就只排掉 2 个、还剩 8 个！<br>但如果你切正中间 <b>5 号</b>，无论大了还是小了，都稳稳砍掉 <b>5 个（一半）</b>！</div>'
              + '<p style="font-size:13.5px;margin:10px 0 0;color:#345982">现在收起小样，回到 1–100 储物墙，用上方虚线标尺感受当前橙段的正中间在哪吧！</p>');
          }
        } else {
          state.s1.contrast = null;
          state.s1.misses = 0;
          fb.className = 'fb-banner ok';
          playTone(true);
        }
      }
      renderS1();
    });
  };
  $('s1UnsortedBtn').onclick = function () {
    // Scramble 1..100 visually!
    var arr = [];
    for (var i = 1; i <= 100; i++) arr.push(i);
    for (var j = arr.length - 1; j > 0; j--) {
      var k = Math.floor(Math.random() * (j + 1));
      var tmp = arr[j]; arr[j] = arr[k]; arr[k] = tmp;
    }
    state.s1.chaosMap = arr;
    state.s1.unsortedMode = true;
    api('/api/s1/unsorted_test', { method: 'POST', body: JSON.stringify({ studentId: state.profile.studentId }) }).then(function (r) {
      state.stations = r.data.stations;
      $('s1Feedback').className = 'fb-banner warn';
      $('s1Feedback').textContent = r.data.message;
      renderS1();
    });
  };
  function resetS1(guessOnly) {
    api('/api/s1/reset', { method: 'POST', body: JSON.stringify({ studentId: state.profile.studentId, guessOnly: !!guessOnly }) }).then(function (r) {
      state.profile = r.data.profile;
      state.stations = r.data.stations;
      state.s1.unsortedMode = false;
      state.s1.contrast = null;
      state.s1.misses = 0;
      state.s1._inited = false;
      $('s1Feedback').className = 'fb-banner';
      $('s1Feedback').textContent = '已重置新一轮目标柜号！拖游标切正中间试试吧！';
      renderS1();
    });
  }
  $('s1ResetBtn').onclick = function () { resetS1(false); };
  $('s1LearnBtn').onclick = function () { showLearnCard('S1'); };
  $('s1ReplayBtn').onclick = function () { showStory('S1', true); };

  /* ==================== Station 2: Split-Screen Race + Scale Lever + Executable Chip ==================== */
  var SCALE_META = {
    1000: { label: '1 千', slow: '1–1,000 顺序最坏需 1,000 次', fast: '二分法最多仅需 10 次！', bar: 22 },
    10000: { label: '1 万', slow: '1–10,000 顺序最坏需 10,000 次（约 2.7 小时）', fast: '二分法最多仅需 14 次！', bar: 52 },
    1000000: { label: '100 万', slow: '1–100 万 顺序最坏需 100 万次（约 11.5 天）', fast: '二分法最多仅需 20 次！', bar: 82 },
    100000000: { label: '1 亿 ⚡', slow: '🥵 1 秒猜 1 次：顺序逐个找需 1,157 天（约 3 年）！小慢冒烟啦！', fast: '⚡ 1 亿条数据二分法不到 27 秒就搞定！', bar: 100 }
  };

  function renderS2() {
    var s2 = state.stations.S2;
    var ev = state.profile.evidence;
    var lo = s2.lo, hi = s2.hi;
    var remain = hi - lo + 1;

    $('s2RangeText').textContent = s2.found
      ? '冲线命中单号 ' + s2.target + '！（仅用 ' + (s2.steps || []).length + ' 步）'
      : '当前亮橙区：' + lo + ' ～ ' + hi + '（剩 ' + remain + ' 条）';
    $('s2ComboTag').textContent = s2.found ? ('冲线！' + (s2.steps || []).length + ' 步赢了') : ('已用 ' + (s2.steps || []).length + ' 步');
    $('s2SlowStat').textContent = '从 1 号逐条爬：才翻到第 ' + (s2.slowPos || 0) + ' 条';
    $('s2SlowBar').style.width = Math.max(2, Math.min(100, ((s2.slowPos || 0) / 1000) * 100)) + '%';

    var leftPct = ((lo - 1) / 1000) * 100;
    var widthPct = (remain / 1000) * 100;
    $('s2Band').style.left = leftPct + '%';
    $('s2Band').style.width = widthPct + '%';
    $('s2MidHint').style.left = (((lo + hi) / 2) / 1000 * 100) + '%';
    $('s2MidHint').classList.toggle('show', state.s2.misses >= 2 && !s2.found);

    var slider = $('s2Slider');
    var curVal = Number(slider.value);
    if (curVal < lo || curVal > hi) {
      curVal = (curVal < lo) ? Math.min(hi, lo + Math.floor((hi - lo) * 0.22)) : Math.max(lo, hi - Math.floor((hi - lo) * 0.22));
    }
    slider.value = curVal;
    $('s2CursorVal').textContent = curVal;

    // Scale lever
    var sm = SCALE_META[state.s2.scale] || SCALE_META[1000];
    $('s2LeverBadge').textContent = '当前档位：' + sm.label;
    $('s2SlowSign').textContent = sm.slow;
    $('s2SlowSign').style.background = state.s2.scale >= 100000000 ? '#FDECEB' : '#FFF';
    $('s2SlowSign').style.color = state.s2.scale >= 100000000 ? '#A62B22' : '#345982';
    $('s2FastSign').textContent = sm.fast;
    Array.prototype.forEach.call($('s2LeverRow').querySelectorAll('button'), function (b) {
      b.classList.toggle('on', Number(b.getAttribute('data-scale')) === state.s2.scale);
    });
    $('s2LeverCard').classList.toggle('focus-ring', !!s2.found && !ev.scale_advantage_ok && state.s2.visitedScales.indexOf(100000000) < 0);

    $('s2FireBtn').disabled = !!s2.found;
    $('s2FireBtn').classList.toggle('focus-ring', !s2.found);
    $('s2StepSummary').textContent = !s2.found
      ? '阶段 1/3：1–1000 双屏飙车（≤10 步冲线）'
      : (!ev.scale_advantage_ok ? '阶段 2/3：拉推杆到 1 亿并总结效率优势' : (!ev.algo3_ok ? '阶段 3/3：装配三步芯片并通电试跑' : '第二章已全部通关 ★'));

    renderS2TaskPane();
    notifyHostView({ phase: !s2.found ? 'race' : (!ev.scale_advantage_ok ? 'scale' : 'chip') });
  }

  function renderS2TaskPane() {
    var s2 = state.stations.S2;
    var ev = state.profile.evidence;
    var pr = state.stations.prompts.S2;
    var pane = $('s2TaskPane');

    if (!s2.found) {
      var log = (s2.steps || []).slice(-7).map(function (st) {
        return '<div style="display:flex;justify-content:space-between;padding:5px 8px;border-radius:8px;background:#FAF5EB;font-size:12.5px">'
          + '<span>第 ' + st.n + ' 步：<b>' + st.guess + '</b>（小慢在第 ' + st.slowPos + ' 条）</span>'
          + '<span style="color:#1F7A5A;font-weight:800">排掉 ' + st.eliminated + ' 条</span></div>';
      }).join('') || '<div class="fb-banner">拖动滑块到 1～1000 橙色区间正中间，点左下角「⚡ 极速折半探测」，看看几步能把 1000 条砍光！</div>';
      pane.innerHTML = '<h3 style="margin:0;font-size:15.5px;color:#D9621C">任务 1/3：1–1000 双屏极速飙车</h3>'
        + '<div style="display:flex;flex-direction:column;gap:5px">' + log + '</div>';
      return;
    }

    if (!ev.scale_advantage_ok) {
      var sq = pr.scaleQuestion;
      var reachedBillion = state.s2.visitedScales.indexOf(100000000) >= 0;
      pane.innerHTML = '<h3 style="margin:0;font-size:15.5px;color:#1F7A5A">任务 2/3：拉动「规模暴走推杆」看 1 亿奇迹</h3>'
        + '<div class="fb-banner ' + (reachedBillion ? 'ok' : 'warn') + '">'
        + (reachedBillion ? '震撼吧！1 亿条数据顺序找要 3 年，二分不到 27 秒！选出你的结论：' : '请先点击左侧下方推杆，一路点到<b>「1 亿 ⚡」</b>档位，看看小慢冒烟！')
        + '</div>'
        + '<p style="font-size:13.5px;font-weight:800;margin:4px 0">' + esc(sq.prompt) + '</p>'
        + '<div class="choice-list" id="s2ScaleChoices">'
        + sq.options.map(function (o) {
            return '<button type="button" class="choice-btn" data-sc="' + o.id + '">' + esc(o.text) + '</button>';
          }).join('')
        + '</div><div id="s2ScaleMsg"></div>';
      Array.prototype.forEach.call($('s2ScaleChoices').querySelectorAll('button'), function (b) {
        b.onclick = function () {
          var cid = this.getAttribute('data-sc');
          api('/api/s2/scale_answer', {
            method: 'POST',
            body: JSON.stringify({ studentId: state.profile.studentId, choice: cid, visitedScales: state.s2.visitedScales })
          }).then(function (r) {
            state.profile = r.data.profile;
            state.stations = r.data.stations;
            if (r.data.ok) { playTone(true); renderS2(); }
            else {
              shakeEl(b);
              $('s2ScaleMsg').innerHTML = '<div class="fb-banner err">' + esc(r.data.message) + '</div>';
            }
          });
        };
      });
      return;
    }

    if (!ev.algo3_ok) {
      var blocksById = {};
      pr.chipBlocks.forEach(function (bl) { blocksById[bl.id] = bl; });
      var poolHtml = pr.chipBlocks.map(function (bl) {
        var used = state.s2.chipOrder.indexOf(bl.id) >= 0;
        return '<button type="button" class="choice-btn" data-blk="' + bl.id + '" ' + (used ? 'disabled style="opacity:.4"' : '') + '>'
          + '<strong>' + esc(bl.title) + '</strong><br><span style="font-size:11.5px;color:#52657A">' + esc(bl.sub) + '</span></button>';
      }).join('');

      var slotsHtml = '';
      for (var i = 0; i < 3; i++) {
        var bid = state.s2.chipOrder[i];
        var faultCls = (state.s2.lastChipRun && !state.s2.lastChipRun.ok && state.s2.lastChipRun.faultSlot === i) ? ' fault' : '';
        if (bid && blocksById[bid]) {
          var extraBranch = '';
          if (bid === 'split_half') {
            extraBranch = '<div id="s2ChipBranch" style="margin-top:6px;padding:6px 8px;border-radius:8px;background:#FFF7EB;border:1px solid #EAC293;font-size:12px">'
              + '<div>当 <b>中点 &gt; 目标</b>：去查 '
              + '<select id="selGt" style="padding:2px 6px;border-radius:6px;border:1px solid #C9B89E">'
              + '<option value=""' + (!state.s2.gtBranch ? ' selected' : '') + '>请选择…</option>'
              + '<option value="smaller"' + (state.s2.gtBranch === 'smaller' ? ' selected' : '') + '>比中点小的那半</option>'
              + '<option value="larger"' + (state.s2.gtBranch === 'larger' ? ' selected' : '') + '>比中点大的那半</option>'
              + '</select></div>'
              + '<div style="margin-top:4px">否则（<b>中点 &lt; 目标</b>）：去查 '
              + '<select id="selLt" style="padding:2px 6px;border-radius:6px;border:1px solid #C9B89E">'
              + '<option value=""' + (!state.s2.ltBranch ? ' selected' : '') + '>请选择…</option>'
              + '<option value="larger"' + (state.s2.ltBranch === 'larger' ? ' selected' : '') + '>比中点大的那半</option>'
              + '<option value="smaller"' + (state.s2.ltBranch === 'smaller' ? ' selected' : '') + '>比中点小的那半</option>'
              + '</select></div></div>';
          }
          slotsHtml += '<div class="chip-slot filled' + faultCls + '"><strong>第 ' + (i + 1) + ' 步：</strong>' + esc(blocksById[bid].title) + extraBranch + '</div>';
        } else {
          slotsHtml += '<div class="chip-slot' + faultCls + '">第 ' + (i + 1) + ' 步槽位（点击下方模块装入）</div>';
        }
      }

      var runHtml = '';
      if (state.s2.lastChipRun) {
        var lr = state.s2.lastChipRun;
        var casesHtml = (lr.cases || []).map(function (c) {
          var tr = (c.trace || []).slice(0, 3).map(function (t) { return t.action; }).join(' → ');
          return '<div style="font-size:11.5px;margin-top:3px;color:' + (c.passed ? '#1F7A5A' : '#A62B22') + '">'
            + (c.passed ? '✓ ' : '✗ ') + esc(c.name) + '：' + esc(tr || c.crashReason) + '</div>';
        }).join('');
        runHtml = '<div class="fb-banner ' + (lr.ok ? 'ok' : 'err') + '">' + esc(lr.message) + casesHtml + '</div>';
      }

      var chipReady = state.s2.chipOrder.length === 3 && !!state.s2.gtBranch && !!state.s2.ltBranch;
      pane.innerHTML = '<h3 style="margin:0;font-size:15px;color:#345982">任务 3/3：装配三步芯片并通电试跑</h3>'
        + '<div id="s2ChipSlots">' + slotsHtml + '</div>'
        + '<div class="choice-list">' + poolHtml + '</div>'
        + runHtml
        + '<div style="display:flex;gap:8px;margin-top:4px">'
        + '<button type="button" class="btn green' + (chipReady ? ' focus-ring' : '') + '" id="s2ChipRunBtn" ' + (chipReady ? '' : 'disabled') + ' style="flex:1">⚡ 通电试跑（测 3 组边界）</button>'
        + '<button type="button" class="btn ghost" id="s2ChipClearBtn">清空重排</button>'
        + '</div>';

      Array.prototype.forEach.call(pane.querySelectorAll('[data-blk]'), function (b) {
        b.onclick = function () {
          if (state.s2.chipOrder.length >= 3) return;
          state.undoStack.push({ type: 's2_chip', prev: state.s2.chipOrder.slice() });
          state.s2.chipOrder.push(this.getAttribute('data-blk'));
          renderS2TaskPane();
        };
      });
      if ($('selGt')) $('selGt').onchange = function () { state.s2.gtBranch = this.value; renderS2TaskPane(); };
      if ($('selLt')) $('selLt').onchange = function () { state.s2.ltBranch = this.value; renderS2TaskPane(); };
      $('s2ChipClearBtn').onclick = function () { state.s2.chipOrder = []; state.s2.gtBranch = ''; state.s2.ltBranch = ''; state.s2.lastChipRun = null; renderS2TaskPane(); };
      $('s2ChipRunBtn').onclick = function () {
        api('/api/s2/chip_run', {
          method: 'POST',
          body: JSON.stringify({
            studentId: state.profile.studentId,
            order: state.s2.chipOrder,
            gtBranch: state.s2.gtBranch,
            ltBranch: state.s2.ltBranch
          })
        }).then(function (r) {
          state.profile = r.data.profile;
          state.stations = r.data.stations;
          state.s2.lastChipRun = r.data;
          if (r.data.ok) {
            renderS2();
            showCelebrate('⚡', '第二章通关！云端线索到手', '三步二分芯片通过全部边界自检！系统查到异常取件发生在 08:00～20:00，快去监控剪辑室抓真相！', '进入第三章 · 监控剪辑室 →', function () {
              navigateTo('S3', false);
            });
          } else {
            shakeEl($('s2ChipSlots'));
            renderS2TaskPane();
          }
        });
      };
      return;
    }

    pane.innerHTML = '<div class="fb-banner ok"><strong>第二章已全部通关！★</strong><br>你已飙赢老机器、体验 1 亿规模优势并成功通电三步二分芯片！</div>'
      + '<button type="button" class="btn primary focus-ring" id="s2GoNext">前往第三章 · 监控剪辑室 →</button>';
    $('s2GoNext').onclick = function () { navigateTo('S3', false); };
  }

  $('s2Slider').oninput = function () { $('s2CursorVal').textContent = this.value; };
  $('s2FireBtn').onclick = function () {
    var val = Number($('s2Slider').value);
    api('/api/s2/guess', { method: 'POST', body: JSON.stringify({ studentId: state.profile.studentId, guess: val }) }).then(function (r) {
      state.profile = r.data.profile;
      state.stations = r.data.stations;
      $('s2Feedback').textContent = r.data.message;
      if (!r.data.ok) {
        $('s2Feedback').className = 'fb-banner err';
        shakeEl($('s2Slider'));
      } else if (r.data.result === 'hit') {
        $('s2Feedback').className = 'fb-banner ok';
        state.s2.misses = 0;
        playTone(true);
      } else {
        $('s2Feedback').className = r.data.isLegalHalf ? 'fb-banner ok' : 'fb-banner warn';
        if (!r.data.isLegalHalf) { state.s2.misses++; shakeEl($('s2Slider')); }
        else { state.s2.misses = 0; playTone(true); }
      }
      renderS2();
    });
  };
  Array.prototype.forEach.call($('s2LeverRow').querySelectorAll('button'), function (b) {
    b.onclick = function () {
      var sc = Number(this.getAttribute('data-scale'));
      state.s2.scale = sc;
      if (state.s2.visitedScales.indexOf(sc) < 0) state.s2.visitedScales.push(sc);
      if (sc >= 100000000) shakeEl($('s2SlowImg'));
      playTone(true);
      renderS2();
    };
  });
  $('s2ResetBtn').onclick = function () {
    api('/api/s2/reset', { method: 'POST', body: JSON.stringify({ studentId: state.profile.studentId }) }).then(function (r) {
      state.profile = r.data.profile;
      state.stations = r.data.stations;
      state.s2.misses = 0;
      state.s2.chipOrder = [];
      state.s2.lastChipRun = null;
      renderS2();
    });
  };
  $('s2LearnBtn').onclick = function () { showLearnCard('S2'); };
  $('s2ReplayBtn').onclick = function () { showStory('S2', true); };

  /* ==================== Station 3: Surveillance Film Editor ==================== */
  function renderS3() {
    var s3 = state.stations.S3;
    var ev = state.profile.evidence;
    var lo = s3.loMin, hi = s3.hiMin;
    var span = hi - lo;

    $('s3RangeHead').textContent = s3.found
      ? '破案定格！错拿发生在 ' + minToStr(s3.incidentMin || lo) + ' 左右！'
      : '当前待查胶片：' + minToStr(lo) + ' ～ ' + minToStr(hi) + '（剩 ' + (span / 60).toFixed(1).replace('.0', '') + ' 小时）';
    $('s3BatChip').textContent = '剩余电池：' + s3.battery + ' / ' + s3.maxBattery + ' 格';

    var leftPct = ((lo - 480) / 720) * 100;
    var widthPct = (span / 720) * 100;
    $('s3Band').style.left = leftPct + '%';
    $('s3Band').style.width = widthPct + '%';
    $('s3MidHint').style.left = ((((lo + hi) / 2) - 480) / 720 * 100) + '%';
    $('s3MidHint').classList.toggle('show', state.s3.misses >= 2 && !s3.found);

    var slider = $('s3Slider');
    var curVal = Number(slider.value);
    if (curVal < lo || curVal > hi) {
      curVal = Math.round(((lo + hi) / 2 - span * 0.28) / 15) * 15;
      curVal = Math.max(lo, Math.min(hi, curVal));
    }
    slider.value = curVal;
    $('s3ClockVal').textContent = minToStr(curVal);

    // Monitor display & scissors
    if (s3.found) {
      $('s3MonImg').src = '/static/assets/cam_caught.jpg';
      $('s3MonTime').textContent = 'CAM-10 · 案发抓拍 ' + minToStr(s3.incidentMin || lo);
      $('s3MonCap').textContent = '破案啦！原来是迷糊老机器“小慢”错抱走了 10 号盲盒！';
      $('s3CutRow').classList.add('hidden');
    } else if (s3.pendingInspectMin != null) {
      var still = !!s3.pendingStillThere;
      var pStr = minToStr(s3.pendingInspectMin);
      $('s3MonImg').src = still ? '/static/assets/cam_yes.jpg' : '/static/assets/cam_no.jpg';
      $('s3MonTime').textContent = 'CAM-10 · 定格 ' + pStr;
      $('s3MonCap').textContent = still
        ? (pStr + ' 画面：盲盒箱还稳稳躺在 10 号柜里！')
        : (pStr + ' 画面：10 号柜已经空空如也了！');
      $('s3CutRow').classList.remove('hidden');
      $('s3CutLeft').textContent = '✂️ 剪掉前半段（' + minToStr(lo) + '–' + pStr + '）';
      $('s3CutRight').textContent = '✂️ 剪掉后半段（' + pStr + '–' + minToStr(hi) + '）';
    } else {
      $('s3MonImg').src = '/static/assets/poster_locker.jpg';
      $('s3MonTime').textContent = 'CAM-10 · 待定格';
      $('s3MonCap').textContent = s3.triadDone ? '拖动下方播放头到亮橙胶片正中间，按「📺 定格查看这一刻」' : '请先在右侧完成监控查找的三要素迁移！';
      $('s3CutRow').classList.add('hidden');
    }

    $('s3InspectBtn').disabled = !s3.triadDone || !!s3.found || (s3.pendingInspectMin != null);
    $('s3InspectBtn').classList.toggle('focus-ring', !!s3.triadDone && !s3.found && s3.pendingInspectMin == null);
    $('s3StepSummary').textContent = '合法落剪：' + (s3.legalCuts || 0) + ' 刀 ｜ 错剪：' + (s3.wrongCuts || 0) + ' 次';

    renderS3TaskPane();
    notifyHostView({ phase: !s3.triadDone ? 'triad' : (s3.pendingInspectMin != null ? 'cut' : (!s3.found ? 'inspect' : 'wrap')) });
  }

  function renderS3TaskPane() {
    var s3 = state.stations.S3;
    var ev = state.profile.evidence;
    var pr = state.stations.prompts.S3;
    var pane = $('s3TaskPane');

    // Stage 1: Migration Triad
    if (!s3.triadDone || !ev.s3_triad_ok) {
      var html = '<h3 style="margin:0;font-size:15.5px;color:#B84A24">任务 1/3：把二分法迁移到查监控</h3>'
        + '<p style="font-size:12.5px;color:#52657A;margin:0 0 4px">监控不再是“大了小了”，先定好这次查找的三要素：</p>';
      pr.triad.forEach(function (slot) {
        html += '<div style="margin-bottom:6px"><strong style="font-size:13px;color:#345982">' + esc(slot.label) + '：</strong><div class="choice-list" style="margin-top:3px">';
        slot.options.forEach(function (o) {
          var picked = state.s3.triadAns[slot.key] === o.id;
          html += '<button type="button" class="choice-btn' + (picked ? ' picked' : '') + '" data-s3k="' + slot.key + '" data-s3v="' + o.id + '">' + esc(o.text) + '</button>';
        });
        html += '</div></div>';
      });
      var ready = !!(state.s3.triadAns.object && state.s3.triadAns.range && state.s3.triadAns.condition);
      html += '<div id="s3TriadMsg"></div>'
        + '<button type="button" class="btn primary' + (ready ? ' focus-ring' : '') + '" id="s3TriadBtn" ' + (ready ? '' : 'disabled') + '>锁定三要素，开启剪辑台！</button>';
      pane.innerHTML = html;
      Array.prototype.forEach.call(pane.querySelectorAll('[data-s3k]'), function (b) {
        b.onclick = function () {
          state.undoStack.push({ type: 's3_triad', prev: Object.assign({}, state.s3.triadAns) });
          state.s3.triadAns[this.getAttribute('data-s3k')] = this.getAttribute('data-s3v');
          renderS3TaskPane();
        };
      });
      $('s3TriadBtn').onclick = function () {
        api('/api/s3/triad', { method: 'POST', body: JSON.stringify({ studentId: state.profile.studentId, answers: state.s3.triadAns }) }).then(function (r) {
          state.profile = r.data.profile;
          state.stations = r.data.stations;
          if (r.data.ok) { playTone(true); renderS3(); }
          else {
            shakeEl($('s3TriadBtn'));
            $('s3TriadMsg').innerHTML = '<div class="fb-banner err">' + esc(r.data.message) + '</div>';
          }
        });
      };
      return;
    }

    // Stage 2: Film Editing & Wrong-Cut Evidence Replay
    if (!s3.found) {
      var replayHtml = '';
      if (state.s3.replayFrames) {
        replayHtml = '<div class="fb-banner err"><strong>证据回放打脸：</strong><br>' + esc(state.s3.replayMsg)
          + '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:6px">'
          + state.s3.replayFrames.map(function (f) {
              return '<div style="background:#FFF;border:1px solid #E5B4AF;border-radius:8px;padding:4px;text-align:center;font-size:11.5px">'
                + '<b>' + esc(f.time) + '</b><br>' + esc(f.state) + '</div>';
            }).join('')
          + '</div></div>';
      }
      var cutsHtml = (s3.cuts || []).map(function (c) {
        return '<div style="padding:6px 9px;border-radius:8px;background:#FAF5EB;border-left:3px solid #1F7A5A;font-size:12.5px">'
          + '<b>第 ' + c.n + ' 刀 · 定格 ' + esc(c.inspectStr) + '（' + (c.stillThere ? '箱子还在' : '柜已空') + '）</b><br>'
          + '<span style="color:#52657A">' + esc(c.cutLabel) + ' → 剩 ' + esc(c.remainStr) + '</span></div>';
      }).join('') || '<div class="fb-banner">拖动左侧播放头到 08:00～20:00 的亮橙段正中间，点击「📺 定格查看这一刻」，然后亲手点剪刀！</div>';

      pane.innerHTML = '<h3 style="margin:0;font-size:15.5px;color:#B84A24">任务 2/3：亲手落剪缩小时间段</h3>'
        + replayHtml
        + '<div id="s3OpBanner"></div>'
        + '<div style="display:flex;flex-direction:column;gap:5px">' + cutsHtml + '</div>';
      return;
    }

    // Stage 3: Wrap-up explanation
    if (!ev.timeline_half_ok) {
      var wq = pr.wrapQuestion;
      pane.innerHTML = '<h3 style="margin:0;font-size:15.5px;color:#1F7A5A">任务 3/3：破案抓拍！完成结案小结</h3>'
        + '<div class="fb-banner ok">只用了 <b>' + s3.legalCuts + ' 刀</b>就查完 12 小时监控！原来是老机器小慢抱错了同款箱子！</div>'
        + '<p style="font-size:13.5px;font-weight:800;margin:4px 0">' + esc(wq.prompt) + '</p>'
        + '<div class="choice-list" id="s3WrapChoices">'
        + wq.options.map(function (o) {
            return '<button type="button" class="choice-btn" data-wc="' + o.id + '">' + esc(o.text) + '</button>';
          }).join('')
        + '</div><div id="s3WrapMsg"></div>';
      Array.prototype.forEach.call($('s3WrapChoices').querySelectorAll('button'), function (b) {
        b.onclick = function () {
          var cid = this.getAttribute('data-wc');
          api('/api/s3/wrap', { method: 'POST', body: JSON.stringify({ studentId: state.profile.studentId, choice: cid }) }).then(function (r) {
            state.profile = r.data.profile;
            state.stations = r.data.stations;
            if (r.data.ok) {
              renderS3();
              var goExam = !!state.profile.examUnlocked;
              showCelebrate('🎬', '全案告破！第三章通关',
                goExam ? '三章线索全部集齐！服务端已为你自动解锁【分层考核】，基础层达 80% 即可开启 10×10 声呐寻箱！' : '第三章监控剪辑通关！回大厅补齐其余章节即可开启分层考核！',
                goExam ? '立即进入分层考核 →' : '回驿站大厅 →',
                function () { navigateTo(goExam ? 'EXAM' : 'HUB', false); }
              );
            } else {
              shakeEl(b);
              $('s3WrapMsg').innerHTML = '<div class="fb-banner err">' + esc(r.data.message) + '</div>';
            }
          });
        };
      });
      return;
    }

    pane.innerHTML = '<div class="fb-banner ok"><strong>第三章已全部通关！★</strong><br>你用二分法高效破获了 12 小时监控失窃案！</div>'
      + '<button type="button" class="btn primary focus-ring" id="s3GoExam">' + (state.profile.examUnlocked ? '进入分层考核 →' : '回驿站大厅 →') + '</button>';
    $('s3GoExam').onclick = function () { navigateTo(state.profile.examUnlocked ? 'EXAM' : 'HUB', false); };
  }

  $('s3Slider').oninput = function () { $('s3ClockVal').textContent = minToStr(Number(this.value)); };
  $('s3InspectBtn').onclick = function () {
    var minute = Number($('s3Slider').value);
    state.s3.replayFrames = null;
    api('/api/s3/inspect', { method: 'POST', body: JSON.stringify({ studentId: state.profile.studentId, minute: minute }) }).then(function (r) {
      state.profile = r.data.profile || state.profile;
      state.stations = r.data.stations || state.stations;
      if (!r.data.ok) {
        state.s3.misses++;
        shakeEl($('s3Slider'));
        renderS3();
        if ($('s3OpBanner')) $('s3OpBanner').innerHTML = '<div class="fb-banner err">' + esc(r.data.message) + '</div>';
      } else {
        state.s3.misses = 0;
        playTone(true);
        renderS3();
        if ($('s3OpBanner')) $('s3OpBanner').innerHTML = '<div class="fb-banner warn">' + esc(r.data.message) + '</div>';
      }
    });
  };
  function doS3Cut(side) {
    api('/api/s3/cut', { method: 'POST', body: JSON.stringify({ studentId: state.profile.studentId, side: side }) }).then(function (r) {
      state.profile = r.data.profile || state.profile;
      state.stations = r.data.stations || state.stations;
      if (!r.data.ok) {
        state.s3.misses++;
        state.s3.replayFrames = r.data.replayFrames || null;
        state.s3.replayMsg = r.data.message;
        shakeEl($('s3CutRow'));
        renderS3();
        if (state.s3.misses >= 3) {
          openModal('类比小样：桌上的蛋糕什么时候被吃掉的？',
            '<div class="fb-banner warn">早上 8 点蛋糕在桌上，中午 12 点你看了一眼：<b>蛋糕还在！</b><br>那它被吃掉一定发生在 <b>12 点之后</b>（下午），上午 8～12 点可以放心剪掉！<br>反过来，如果 12 点已经空盘了，说明早在 12 点之前就被吃掉了，下午可以剪掉！</div>');
        }
      } else {
        state.s3.misses = 0;
        state.s3.replayFrames = null;
        playTone(true);
        renderS3();
        if ($('s3OpBanner')) $('s3OpBanner').innerHTML = '<div class="fb-banner ok">' + esc(r.data.message) + '</div>';
        if (r.data.found && !state.storySeen.S3_CAUGHT) {
          showStory('S3_CAUGHT', false);
        }
      }
    });
  }
  $('s3CutLeft').onclick = function () { doS3Cut('left'); };
  $('s3CutRight').onclick = function () { doS3Cut('right'); };
  $('s3ResetBtn').onclick = function () {
    api('/api/s3/reset', { method: 'POST', body: JSON.stringify({ studentId: state.profile.studentId, keepTriad: true }) }).then(function (r) {
      state.profile = r.data.profile;
      state.stations = r.data.stations;
      state.s3.misses = 0;
      state.s3.replayFrames = null;
      renderS3();
    });
  };
  $('s3LearnBtn').onclick = function () { showLearnCard('S3'); };
  $('s3ReplayBtn').onclick = function () { showStory('S3', true); };

  /* ==================== Undo & Diagnostic Talisman ==================== */
  function doUndo() {
    var snap = state.undoStack.pop();
    if (!snap) { announce('当前没有可撤回的选卡步骤'); return; }
    if (snap.type === 's1_triad') { state.s1.triadAns = snap.prev; renderS1TaskPane(); }
    else if (snap.type === 's1_obs') { state.s1.obsAns = snap.prev; renderS1TaskPane(); }
    else if (snap.type === 's2_chip') { state.s2.chipOrder = snap.prev; renderS2TaskPane(); }
    else if (snap.type === 's3_triad') { state.s3.triadAns = snap.prev; renderS3TaskPane(); }
    playTone(true);
  }
  $('undoBtn').onclick = doUndo;

  $('hintBtn').onclick = function () {
    if (!state.profile) return;
    api('/api/hint', {
      method: 'POST',
      body: JSON.stringify({ studentId: state.profile.studentId, station: state.view })
    }).then(function (r) {
      if (r.data.profile) state.profile = r.data.profile;
      syncHud();
      if (!r.data.ok) {
        openModal('通关法宝已用完', '<div class="fb-banner warn">' + esc(r.data.message) + '</div>');
        return;
      }
      var g = r.data.guidance || {};
      var badge = r.data.charged ? ('消耗 1 次（剩余 ' + r.data.hintRemaining + ' 次，不扣分）') : '同一步骤重复查看，本次免费！';
      openModal('通关法宝 · ' + (g.title || '小南来指路'),
        '<div style="display:flex;gap:12px;align-items:center;margin-bottom:10px">'
        + '<img src="/static/assets/bust_xiaonan.png" alt="小南" style="width:62px;height:62px;border-radius:50%;border:2px solid #D9621C;object-fit:cover;object-position:top;background:#FFF7EB">'
        + '<span class="hud-chip" style="background:#FFF0DB;color:#B5490F">' + esc(badge) + '</span></div>'
        + '<div class="fb-banner warn"><strong>为什么这样做：</strong><br>' + esc(g.why || '') + '</div>'
        + '<div class="fb-banner ok" style="margin-top:8px"><strong>下一步操作：</strong>' + esc(g.nextAction || '') + '</div>');
    });
  };

  loadRoster();
})();
