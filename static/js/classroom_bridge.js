/* G5L10 bridge: identity + evidence + hint + progress (shared localStorage with shell) */
(function () {
  const storeKey = 'g5l10_preview_state';
  const progressPrefix = 'g5l10_progress:';

  function load() {
    try { return JSON.parse(localStorage.getItem(storeKey) || '{}'); } catch (e) { return {}; }
  }
  function save(st) { localStorage.setItem(storeKey, JSON.stringify(st)); }
  function progressKey(studentId) { return progressPrefix + (studentId || 'guest'); }


  // Forward-drive queue (parent page): Godot polls & runs real station methods
  window.__g5l10_fwd = window.__g5l10_fwd || { q: [] };
  window.G5L10Forward = {
    enqueue(cmd){ window.__g5l10_fwd.q.push(String(cmd||'')); },
    run(script){ String(script||'').split('|').forEach(c=>{ if(c) window.__g5l10_fwd.q.push(c); }); },
    pending(){ return (window.__g5l10_fwd.q||[]).length; },
    shift(){ return (window.__g5l10_fwd.q||[]).shift() || ''; },
    getSlider(){ return window.__g5l10_slider || null; },
    clearSlider(){ window.__g5l10_slider = null; }
  };

  window.G5L10Bridge = {
    getShellStudent() {
      const st = load();
      if (!st.studentId && !(st.progress && st.progress.studentId)) {
        return JSON.stringify({ guest: true, id: 'guest-preview', classId: '501', name: '访客预览' });
      }
      const prog = st.progress || {};
      return JSON.stringify({
        id: st.studentId || prog.studentId || 'guest',
        classId: st.classId || prog.classId || '',
        name: st.name || prog.displayName || prog.name || '同学',
        guest: !!st.guest,
        token: st.token || 'shell'
      });
    },
    reportEvidence(key, value) {
      const st = load();
      st.evidence = st.evidence || {};
      st.evidence[key] = !!value;
      st.updatedAt = Date.now();
      save(st);
      const sid = st.studentId || 'guest';
      fetch('/api/evidence', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, value: !!value, studentId: sid })
      }).catch(() => {});
    },
    reportHintUsed() {
      const st = load();
      st.hintUsed = (st.hintUsed || 0) + 1;
      save(st);
      fetch('/api/hint', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId: st.studentId || 'guest' })
      }).catch(() => {});
    },
    reportStation(id, passed) {
      const st = load();
      st.stations = st.stations || {};
      st.stations[id] = { passed: !!passed, at: Date.now() };
      save(st);
      const sid = st.studentId || 'guest';
      // also merge into progress blob
      let prog = {};
      try { prog = JSON.parse(localStorage.getItem(progressKey(sid)) || '{}'); } catch (e) {}
      prog.stationPass = prog.stationPass || {};
      prog.stationPass[id] = !!passed;
      prog.studentId = sid;
      localStorage.setItem(progressKey(sid), JSON.stringify(prog));
      fetch('/api/station', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stationId: id, passed: !!passed, studentId: sid })
      }).catch(() => {});
      fetch('/api/progress', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId: sid, stationPass: prog.stationPass, classId: st.classId, displayName: st.name })
      }).catch(() => {});
    },
    saveProgress(jsonText) {
      let payload = {};
      try { payload = typeof jsonText === 'string' ? JSON.parse(jsonText) : jsonText; } catch (e) { return; }
      const sid = payload.studentId || load().studentId || 'guest';
      let prev = {};
      try { prev = JSON.parse(localStorage.getItem(progressKey(sid)) || '{}'); } catch (e) {}
      const merged = Object.assign({}, prev, payload);
      if (typeof prev.baseScore === 'number' && typeof payload.baseScore === 'number') {
        merged.baseScore = Math.max(prev.baseScore, payload.baseScore);
      }
      if (payload.stationPass && typeof payload.stationPass === 'object') {
        merged.stationPass = Object.assign({}, prev.stationPass || {}, payload.stationPass);
      }
      localStorage.setItem(progressKey(sid), JSON.stringify(merged));
      const st = load();
      st.studentId = sid;
      if (payload.displayName) st.name = payload.displayName;
      if (payload.classId) st.classId = payload.classId;
      st.progress = merged;
      if (merged.stationPass) {
        st.stations = st.stations || {};
        Object.keys(merged.stationPass).forEach(k => { st.stations[k] = { passed: !!merged.stationPass[k] }; });
      }
      save(st);
      fetch('/api/progress', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(merged)
      }).catch(() => {});
    },
    setForwardSnapshot(evidenceJson, stationJson) {
      try { window.__g5l10_last_evidence = JSON.parse(evidenceJson||'{}'); } catch(e) { window.__g5l10_last_evidence = {}; }
      try { window.__g5l10_last_station = JSON.parse(stationJson||'{}'); } catch(e) { window.__g5l10_last_station = {}; }
    },
    loadProgress(studentId) {
      const sid = studentId || load().studentId || 'guest';
      const raw = localStorage.getItem(progressKey(sid));
      return raw || 'null';
    }
  };
})();
