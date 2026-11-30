/* ============================================================
   app.js — 팔마 PALMA UI 컨트롤러
   ============================================================ */
(function () {
  'use strict';

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const READ = window.PalmReading;
  const AD = window.PalmAdAdapter;

  const STORE_KEY = 'palma.ai.v1';
  const SAMPLE_SRC = 'assets/sample-palm.jpg';
  const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;

  /* 쿠팡 파트너스 설정 — 승인 후 id/trackingCode만 채우면 배너가 실제로 뜹니다.
     (비워 두면 디자인된 플레이스홀더가 표시됨) */
  const COUPANG = {
    id: '',                 // 예: '1234567'  (파트너스 대시보드의 배너 ID, 숫자)
    trackingCode: '',       // 예: 'AF1234567'
    template: 'carousel',   // 'carousel' | 'grid' | 'list'
    width: '100%',
    height: '120'
  };

  const state = {
    hand: 'left',
    image: null,        // 화면 표시용 dataURL (또는 경로)
    imageForAI: null,   // AI 전송용 축소 dataURL
    palm: null,         // MediaPipe 손 인식 결과 (palma-vision.js)
    palmFor: null,      // palm 이 어느 사진에 대한 결과인지
    palmBusy: null,     // 진행 중인 인식 Promise
    isSample: false,    // 샘플 체험 모드
    visualMode: 'photo',// 비주얼 뷰: photo | contrast
    year: '',
    gender: '',
    seed: '',
    reading: null,
    unlocked: false,
    adHandle: null,
    shareCard: null,
    runToken: 0,
    visualLine: 'all',
    visualFrom: 'home',
    ai: { provider: 'demo', model: { gemini: 'gemini-2.5-flash', openai: 'gpt-4o-mini' }, key: { gemini: '', openai: '' } }
  };

  /* ── 유틸 ─────────────────────────────────────────────── */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  let toastTimer = null;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-on'), 2400);
  }

  function showScreen(name) {
    $$('.screen').forEach(s => s.classList.remove('is-active'));
    const target = $('#screen-' + name);
    if (target) target.classList.add('is-active');
    $('#stage').scrollTop = 0;
  }

  /* ── 화면 이동 · 브라우저 뒤로가기 연동 ──────────────────
     화면마다 해시(#home #scan #result #visual)를 남겨 모바일
     뒤로가기 제스처가 앱 안에서 자연스럽게 동작하게 한다. */
  const NAV_SCREENS = ['home', 'scan', 'result', 'visual'];

  function hashScreen() {
    const h = String(location.hash || '').replace(/^#\/?/, '');
    return NAV_SCREENS.indexOf(h) >= 0 ? h : 'home';
  }

  function applyScreen(name) {
    if (name === 'result' && !state.reading) name = 'home';
    if (name === 'visual') prepareVisual();
    showScreen(name);
    syncViewTabs(name);
    if (name === 'visual') requestAnimationFrame(playLineDraw);
  }

  function go(name, mode) {
    mode = mode || 'push';
    if (name === 'result' && !state.reading) name = 'home';
    const hash = '#' + name;
    try {
      if (mode === 'push') {
        if (location.hash !== hash) history.pushState({ screen: name }, '', hash);
      } else if (location.hash !== hash || mode === 'replace') {
        history.replaceState({ screen: name }, '', hash);
      }
    } catch (e) { /* file:// 처럼 pushState 를 막는 환경 */ }
    applyScreen(name);
  }

  function goHome() {
    cancelScan();
    go('home');
    toast('처음 화면으로 왔어요');
  }

  function syncViewTabs(screen) {
    $$('[data-view]').forEach(function (btn) {
      const on = (btn.dataset.view === 'visual' && screen === 'visual') ||
                 (btn.dataset.view !== 'visual' && screen === 'result');
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-selected', String(on));
    });
  }

  window.addEventListener('popstate', function () {
    let name = hashScreen();
    // 스캔은 잠깐 지나가는 화면이라 뒤로가기로 돌아오면 홈으로 정리한다
    if (name === 'scan' || (name === 'result' && !state.reading)) {
      cancelScan();
      try { history.replaceState({ screen: 'home' }, '', '#home'); } catch (e) {}
      name = 'home';
    }
    applyScreen(name);
  });

  function openModal(id) {
    const m = $('#modal' + id);
    if (!m) return;
    m.hidden = false;
    document.body.style.overflow = 'hidden';
  }
  function closeModal(id) {
    const m = $('#modal' + id);
    if (!m) return;
    m.hidden = true;
    if ($$('.modal:not([hidden])').length === 0) document.body.style.overflow = '';
  }

  /* ── AI 설정 ──────────────────────────────────────────── */
  function loadAI() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
      if (raw && typeof raw === 'object') {
        state.ai.provider = raw.provider || 'demo';
        Object.assign(state.ai.model, raw.model || {});
        Object.assign(state.ai.key, raw.key || {});
      }
    } catch (e) { /* 손상된 값은 무시 */ }
    syncModeChip();
  }
  function saveAI() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state.ai)); } catch (e) { toast('브라우저 저장 공간을 쓸 수 없어요'); }
    syncModeChip();
  }
  function syncModeChip() {
    const on = state.ai.provider !== 'demo' && !!state.ai.key[state.ai.provider];
    $('#modeChip').hidden = !on;
    $('#modeChip').textContent = state.ai.provider === 'openai' ? 'GPT LIVE' : 'GEMINI LIVE';
  }

  function initSettings() {
    const providerSel = $('#aiProvider');
    const modelInput = $('#aiModel');
    const keyInput = $('#aiKey');
    const keyField = $('#keyField');
    const modelField = $('#modelField');

    function refreshFields() {
      const p = providerSel.value;
      const isDemo = p === 'demo';
      keyField.hidden = isDemo;
      modelField.hidden = isDemo;
      if (!isDemo) {
        keyInput.value = state.ai.key[p] || '';
        modelInput.value = state.ai.model[p] || '';
        modelInput.placeholder = p === 'openai' ? 'gpt-4o-mini' : 'gemini-2.5-flash';
        keyInput.placeholder = p === 'openai' ? 'sk-...' : 'AIza...';
      }
    }

    $('#btnSettings').addEventListener('click', function () {
      providerSel.value = state.ai.provider;
      refreshFields();
      openModal('Settings');
    });
    $$('[data-close="settings"]').forEach(el => el.addEventListener('click', () => closeModal('Settings')));
    providerSel.addEventListener('change', refreshFields);

    $('#btnSaveKey').addEventListener('click', function () {
      const p = providerSel.value;
      if (p === 'demo') {
        state.ai.provider = 'demo';
        saveAI();
        closeModal('Settings');
        toast('데모 모드로 설정했어요');
        return;
      }
      const key = keyInput.value.trim();
      if (!key) { toast('API 키를 입력해 주세요'); keyInput.focus(); return; }
      state.ai.provider = p;
      state.ai.key[p] = key;
      state.ai.model[p] = modelInput.value.trim() || (p === 'openai' ? 'gpt-4o-mini' : 'gemini-2.5-flash');
      saveAI();
      closeModal('Settings');
      toast('AI 연결을 저장했어요. 실제 사진으로 시험해 보세요');
    });

    $('#btnClearKey').addEventListener('click', function () {
      const p = providerSel.value;
      if (p !== 'demo') { state.ai.key[p] = ''; }
      state.ai.provider = 'demo';
      providerSel.value = 'demo';
      refreshFields();
      saveAI();
      toast('저장된 키를 지웠어요');
    });
  }

  /* ── 손 / 입력 폼 ─────────────────────────────────────── */
  const HAND_INFO = {
    left: { label: '왼손', meaning: '타고난 운', note: '왼손은 태어날 때부터 지닌 기질과 잠재력을 봅니다.' },
    right: { label: '오른손', meaning: '현재·미래 운', note: '오른손은 지금의 선택과 앞으로 만들어 갈 운을 봅니다.' }
  };

  function initForm() {
    $$('.seg').forEach(btn => {
      btn.addEventListener('click', function () {
        const hand = btn.dataset.hand;
        state.hand = hand;
        $$('.seg').forEach(b => {
          const on = b.dataset.hand === hand;
          b.classList.toggle('is-on', on);
          b.setAttribute('aria-checked', String(on));
        });
        $('#handHint').textContent = HAND_INFO[hand].note;
      });
    });

    const yearSel = $('#birthYear');
    const thisYear = new Date().getFullYear();
    let html = '<option value="">선택 안 함</option>';
    for (let y = thisYear - 4; y >= 1935; y--) html += '<option value="' + y + '">' + y + '년생</option>';
    yearSel.innerHTML = html;
    yearSel.addEventListener('change', () => { state.year = yearSel.value; });
    $('#gender').addEventListener('change', e => { state.gender = e.target.value; });
  }

  /* ── 이미지 선택 ──────────────────────────────────────── */
  function fileToImage(file) {
    return new Promise((resolve, reject) => {
      if (!file.type.startsWith('image/')) { reject(new Error('이미지 파일이 아니에요')); return; }
      if (file.size > MAX_UPLOAD_BYTES) { reject(new Error('12MB 이하 사진을 올려 주세요')); return; }
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('사진을 읽지 못했어요'));
      reader.readAsDataURL(file);
    });
  }

  function setImage(dataUrl, forAI) {
    state.image = dataUrl;
    state.imageForAI = forAI || dataUrl;
    state.visualLine = 'all';
    state.palm = null;
    state.palmFor = null;
    hideGate();
    const img = $('#previewImg');
    img.src = dataUrl;
    img.hidden = false;
    $('#dropzoneEmpty').hidden = true;
    $('#previewVeil').hidden = false;
    $('#btnClearPhoto').hidden = false;
  }

  function clearImage() {
    state.image = null;
    state.imageForAI = null;
    state.palm = null;
    state.palmFor = null;
    hideGate();
    const img = $('#previewImg');
    img.hidden = true;
    img.removeAttribute('src');
    $('#dropzoneEmpty').hidden = false;
    $('#previewVeil').hidden = true;
    $('#btnClearPhoto').hidden = true;
    $('#fileInput').value = '';
    $('#cameraInput').value = '';
  }

  function initPhoto() {
    const fileInput = $('#fileInput');
    const camInput = $('#cameraInput');
    $('#btnUpload').addEventListener('click', () => fileInput.click());
    $('#btnCamera').addEventListener('click', () => camInput.click());
    $('#dropzone').addEventListener('click', (e) => {
      if (e.target.closest('#btnClearPhoto')) return;
      if (!state.image) fileInput.click();
    });
    fileInput.addEventListener('change', handleFile);
    camInput.addEventListener('change', handleFile);
    $('#btnClearPhoto').addEventListener('click', function (e) { e.stopPropagation(); clearImage(); });

    // 드래그 앤 드롭 (데스크톱)
    const dz = $('#dropzone');
    ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('is-drag'); }));
    ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('is-drag'); }));
    dz.addEventListener('drop', async function (e) {
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) await applyFile(f);
    });
  }

  async function handleFile(e) {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    await applyFile(f);
  }

  async function applyFile(file) {
    try {
      const url = await fileToImage(file);
      state.isSample = false;
      setImage(url, url);
      toast('사진이 준비됐어요. 손금 보기를 눌러 주세요');
    } catch (err) {
      toast(err.message || '사진을 불러오지 못했어요');
    }
  }

  async function useSample() {
    state.isSample = true;
    try {
      const res = await fetch(SAMPLE_SRC);
      const blob = await res.blob();
      const url = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.onerror = reject;
        r.readAsDataURL(blob);
      });
      setImage(url, url);
    } catch (e) {
      // file:// 로 연 경우 fetch가 막힐 수 있음 → 경로 그대로 사용
      setImage(SAMPLE_SRC, null);
    }
    startAnalysis();
  }

  /* ── 손바닥 인식 (MediaPipe · palma-vision.js) ─────────── */
  let visionModule = null;
  const GATE_FALLBACK = {
    title: '손바닥이 보이지 않아요',
    message: '손바닥이 보이지 않아요. 밝은 곳에서 손바닥을 펴고 정면으로 다시 찍어 주세요.'
  };

  function loadVision() {
    if (!visionModule) visionModule = import('./palma-vision.js?v=8');
    return visionModule;
  }

  // 현재 사진에 대한 손 인식 결과를 확보 (한 번만 실행, 재사용)
  function ensurePalm(src) {
    const source = src || state.image;
    if (!source) return Promise.resolve(null);
    if (state.palm && state.palmFor === source) return Promise.resolve(state.palm);
    if (state.palmBusy && state.palmFor === source) return state.palmBusy;
    state.palmFor = source;
    state.palmBusy = loadVision()
      .then(function (mod) { return mod.detect(source); })
      .catch(function (e) { return { ok: false, code: 'vision_unavailable', error: String(e && e.message || e) }; })
      .then(function (res) {
        if (state.palmFor === source) state.palm = res;
        state.palmBusy = null;
        return res;
      });
    return state.palmBusy;
  }

  function setAnalyzeBusy(on, label) {
    const btn = $('#btnAnalyze');
    const sub = $('#btnAnalyzeSub');
    if (!btn) return;
    btn.disabled = !!on;
    btn.classList.toggle('is-busy', !!on);
    if (sub) sub.textContent = on ? (label || '손바닥을 찾고 있어요…') : '무료 맛보기 · 약 30초';
  }

  function hideGate() {
    const g = $('#palmGate');
    if (g) g.hidden = true;
  }

  function showGate(info) {
    const g = $('#palmGate');
    if (!g) return;
    const data = info && (info.message || info.title) ? info : GATE_FALLBACK;
    $('#gateTitle').textContent = data.title || GATE_FALLBACK.title;
    $('#gateMsg').textContent = data.message || GATE_FALLBACK.message;
    const thumb = $('#gateThumb');
    if (info && info.cropDataUrl) {
      thumb.src = info.cropDataUrl;
      thumb.hidden = false;
      thumb.parentNode.classList.add('is-on');
    } else {
      thumb.removeAttribute('src');
      thumb.parentNode.classList.remove('is-on');
    }
    g.hidden = false;
    g.classList.remove('is-in');
    requestAnimationFrame(function () { g.classList.add('is-in'); });
    try { g.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
    toast(data.title || GATE_FALLBACK.title);
  }

  // 인식 → 검증. 진행 가능하면 true
  async function runPalmGate() {
    hideGate();
    setAnalyzeBusy(true, '손바닥을 찾고 있어요…');
    let res;
    try { res = await ensurePalm(); } catch (e) { res = null; }
    setAnalyzeBusy(false);
    if (!res) res = { ok: false, code: 'vision_unavailable' };

    if (res.code === 'vision_unavailable') {
      // 네트워크/CDN 예외는 막지 않고 기존 폴백(사진 전체) 으로 진행
      state.palm = null;
      toast('손 인식 도구를 불러오지 못해 사진 전체로 리딩을 진행해요');
      return true;
    }
    if (!res.ok) { showGate(res); return false; }
    return true;
  }

  /* ── 스캔 → 분석 ──────────────────────────────────────── */
  let scanTimer = null;

  function cancelScan() {
    state.runToken++;
    clearInterval(scanTimer);
  }

  function startScanAnimation() {
    const steps = $$('#scanSteps li');
    const bar = $('#scanBar');
    steps.forEach((li, i) => { li.className = i === 0 ? 'is-on' : ''; });
    bar.style.width = '4%';
    let p = 4, stage = 0;
    clearInterval(scanTimer);
    scanTimer = setInterval(function () {
      p = Math.min(96, p + (p < 42 ? 6.5 : p < 74 ? 3.4 : 1.1));
      bar.style.width = p.toFixed(1) + '%';
      const s = p < 36 ? 0 : p < 71 ? 1 : 2;
      if (s !== stage) {
        stage = s;
        steps.forEach((li, i) => {
          li.className = i < s ? 'is-done' : i === s ? 'is-on' : '';
        });
        $('#scanSub').textContent = [
          '손바닥의 선을 한 줄씩 추적합니다',
          '굵기와 끊김, 교차점을 대조합니다',
          '기운의 흐름을 정리합니다'
        ][s];
      }
    }, 110);
  }

  function finishScanAnimation() {
    clearInterval(scanTimer);
    $('#scanBar').style.width = '100%';
    $$('#scanSteps li').forEach(li => { li.className = 'is-done'; });
    // 제목은 끝까지 "손금을 읽고 있어요"로 유지하고, 하단 문구만 단계에 맞춰 바꾼다
    // (이전엔 제목은 "리딩이 완료됐어요"인데 하단은 "분석 중"이라 서로 어긋났음)
    $('#scanTitle').textContent = '손금을 읽고 있어요';
    $('#scanSub').textContent = '결과를 펼칩니다';
  }

  async function startAnalysis() {
    if (!state.image) {
      toast('손바닥 사진을 먼저 올려 주세요');
      const dz = $('#dropzone');
      dz.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-5px)' }, { transform: 'translateX(5px)' }, { transform: 'translateX(0)' }], { duration: 320 });
      return;
    }
    // ① 손바닥 인식·검증 (사진을 올렸을 때만 막는다 — 샘플은 검증 생략)
    if (state.isSample) {
      ensurePalm().catch(function () { /* 샘플 인식 실패는 리딩을 막지 않는다 */ });
    } else {
      const pass = await runPalmGate();
      if (!pass) return;
    }
    $('#scanImg').src = (state.palm && state.palm.cropDataUrl) ? state.palm.cropDataUrl : state.image;
    state.unlocked = false;
    state.reading = null;
    const token = ++state.runToken;
    $('#scanTitle').textContent = '손금을 읽고 있어요';
    $('#scanSub').textContent = '손바닥의 선을 한 줄씩 추적합니다';
    go('scan');
    startScanAnimation();

    const started = Date.now();
    state.seed = String(Date.now()) + Math.random().toString(36).slice(2, 8);

    const aiReady = state.ai.provider !== 'demo' && !!state.ai.key[state.ai.provider];
    // 크롭·고대비 손바닥을 AI에 함께 전송 (판독 정확도)
    const aiSources = (state.palm && state.palm.cropDataUrl)
      ? [state.palm.cropDataUrl, state.palm.contrastDataUrl]
      : [state.imageForAI || state.image];
    const paying = aiReady
      ? Promise.all(aiSources.filter(Boolean).map(function (s) { return READ.downscaleImage(s, 1024); }))
      : Promise.resolve(null);

    const readingPromise = (async function () {
      const images = aiReady ? await paying : null;
      return READ.analyze({
        images: images,
        imageDataUrl: images && images[0],
        palmQuality: state.palm ? state.palm.quality : null,
        hand: state.hand,
        year: state.year,
        gender: state.gender,
        seed: state.seed,
        provider: aiReady ? state.ai.provider : 'demo',
        apiKey: aiReady ? state.ai.key[state.ai.provider] : '',
        model: aiReady ? state.ai.model[state.ai.provider] : ''
      });
    })();

    let reading;
    try {
      reading = await readingPromise;
    } catch (err) {
      reading = READ.demoReading({ hand: state.hand, year: state.year, gender: state.gender, seed: state.seed });
    }

    const elapsed = Date.now() - started;
    if (elapsed < 4600) await sleep(4600 - elapsed);
    // 스캔 도중에 홈으로 나갔으면 결과로 끌고 가지 않는다
    if (token !== state.runToken || hashScreen() !== 'scan') return;
    finishScanAnimation();
    await sleep(520);
    if (token !== state.runToken) return;

    state.reading = reading;
    state.unlocked = false;
    state.shareCard = null;
    renderResult(reading, false);
    go('result', 'replace');

    if (reading.meta && reading.meta.source === 'demo' && aiReady) {
      toast('AI 응답을 받지 못해 데모 리딩으로 보여 드려요');
    }
  }

  /* ── 결과 렌더 ────────────────────────────────────────── */
  const BAND_LABEL = { high: '매우 좋은 흐름', mid: '안정적인 흐름', low: '쉬어 가는 흐름' };
  const ICON_LOCK = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><rect x="4.6" y="10.4" width="14.8" height="9.8" rx="2.6"/><path d="M8.2 10.4V7.9a3.8 3.8 0 0 1 7.6 0v2.5"/></svg>';
  const ICON_LOCK_BIG = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="4.6" y="10.4" width="14.8" height="9.8" rx="2.6"/><path d="M8.2 10.4V7.9a3.8 3.8 0 0 1 7.6 0v2.5"/></svg>';
  const ICON_UNLOCK = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><rect x="4.6" y="10.4" width="14.8" height="9.8" rx="2.6"/><path d="M8.2 10.4V7.9a3.8 3.8 0 0 1 7.2-1.6"/></svg>';
  const ICON_PLAY = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M8.4 5.9c0-1 1.1-1.6 1.9-1L20 11.1c.8.5.8 1.7 0 2.2L10.3 19.2c-.8.6-1.9 0-1.9-1V5.9Z"/></svg>';
  const TEASER_ITEMS = [
    ['생명선 심층 풀이', '생명운·건강운 — 체력과 회복의 리듬'],
    ['두뇌선 심층 풀이', '판단·적성 — 생각의 결'],
    ['감정선 심층 풀이', '배우자운·연애운 — 마음이 향하는 방향'],
    ['운명선 심층 풀이', '직업운 — 일의 방향과 전환점'],
    ['재물선 심층 풀이', '금전운 — 돈이 들어오는 통로와 새는 지점'],
    ['연애 · 결혼운', '인연의 시기와 관계의 온도'],
    ['재물 · 사업운', '수입의 구조와 올해의 흐름'],
    ['올해의 조언', '2026년의 방향과 행운 포인트']
  ];

  function handBadge(reading) {
    return '<span class="hand-badge">' + (reading.meta.hand === 'right' ? '🫱' : '🫲') + ' ' +
      esc(reading.meta.handLabel) + ' · ' + esc(reading.meta.handMeaning) + '</span>';
  }

  function scoreCard(reading) {
    const total = reading.total;
    const offset = (408 * (1 - total / 100)).toFixed(1);
    const metaChips = [];
    if (reading.meta.year) metaChips.push('<span class="chip">' + esc(reading.meta.year) + '년생</span>');
    if (reading.meta.source !== 'demo') metaChips.push('<span class="chip gold">AI VISION · ' + esc(reading.meta.model || 'live') + '</span>');

    return '' +
      '<section class="score-card">' +
        '<div class="score-ring">' +
          '<svg viewBox="0 0 150 150" aria-hidden="true">' +
            '<defs><linearGradient id="goldGrad" x1="0" y1="0" x2="1" y2="1">' +
              '<stop offset="0" stop-color="#f9ecd0"/><stop offset=".5" stop-color="#e8c98b"/><stop offset="1" stop-color="#b98d4c"/>' +
            '</linearGradient></defs>' +
            '<circle class="track" cx="75" cy="75" r="65"></circle>' +
            '<circle class="prog" cx="75" cy="75" r="65" data-pct="' + total + '"></circle>' +
          '</svg>' +
          '<div class="score-center">' +
            '<div class="score-num">' + total + '<i>점</i></div>' +
            '<div class="score-cap">TOTAL</div>' +
          '</div>' +
        '</div>' +
        '<div class="score-info">' +
          '<div class="score-total">총운 ' + total + '점 · ' + (BAND_LABEL[reading.band] || '') + '</div>' +
          '<h3 class="score-headline">' + esc(reading.headline) + '</h3>' +
          '<p class="score-summary">' + esc(reading.summary) + '</p>' +
          (metaChips.length ? '<div class="score-meta">' + metaChips.join('') + '</div>' : '') +
        '</div>' +
      '</section>';
  }

  function linesCard(reading) {
    const rows = reading.lines.map(function (line, i) {
      return '<div class="gauge-row">' +
        '<span class="gauge-name">' + esc(line.name) + '</span>' +
        '<span class="gauge-track"><i class="gauge-fill' + (line.score < 66 ? ' dim' : '') + '" data-w="' + line.score + '" style="transition-delay:' + (i * 90) + 'ms"></i></span>' +
        '<span class="gauge-val">' + line.score + '</span>' +
      '</div>';
    }).join('');
    return '<section class="card lines-card">' +
      '<div class="lines-head"><b>5대 손금</b><span>LINE STRENGTH</span></div>' + rows + '</section>';
  }

  function teaserBlock() {
    const rows = TEASER_ITEMS.map(function (it, i) {
      return '<div class="locked-item"><i>0' + (i + 1) + '</i><div><b>' + esc(it[0]) + '</b><span>' + esc(it[1]) + '</span></div></div>';
    }).join('');
    return '<section class="teaser">' +
      '<div class="teaser-inner">' +
        '<div class="teaser-title"><span class="teaser-lock-ico">' + ICON_LOCK + '</span>상세 손금 풀이 <em>8개 항목</em></div>' +
        '<div class="locked-list">' + rows + '</div>' +
      '</div>' +
      '<div class="teaser-lock">' +
        '<div class="lock-ico">' + ICON_LOCK_BIG + '</div>' +
        '<b>상세 풀이는 아직 잠겨 있어요</b>' +
        '<small>광고 한 편을 보면 생명선부터 올해의 조언까지<br>8개 항목이 모두 열립니다</small>' +
      '</div>' +
    '</section>';
  }

  function ctaDock() {
    return '<div class="cta-dock">' +
      '<button class="btn-primary" id="btnUnlock">' +
        '<span class="btn-label">' + ICON_PLAY + '광고 보고 전체 손금 풀이 열기</span>' +
        '<span class="btn-sub">광고 1편 · 약 15초</span>' +
      '</button>' +
      '<p class="cta-note">무료 맛보기 · 광고 시청 후 8개 항목 전체 열람</p>' +
    '</div>';
  }

  function detailCard(item, idx) {
    const body = (item.body || []).map(p => '<p>' + esc(p) + '</p>').join('');
    const kw = (item.keywords || []).map(k => '<span>' + esc(k) + '</span>').join('');
    const scoreChip = item.score ? '<span class="score-chip">' + item.score + '점</span>' : '';
    return '<article class="detail-card' + (idx === 8 ? ' is-advice' : '') + '" style="animation-delay:' + (idx * 40) + 'ms">' +
      '<div class="detail-head">' +
        '<span class="detail-no">0' + idx + '</span>' +
        '<b>' + esc(item.name || item.title) + '</b>' +
        scoreChip +
      '</div>' +
      (idx !== 8 && item.title ? '<div class="detail-sub">' + esc(item.title) + '</div>' : '') +
      body +
      (item.evidence ? '<p class="detail-evidence">사진에서 · ' + esc(item.evidence) + '</p>' : '') +
      (kw ? '<div class="detail-keywords">' + kw + '</div>' : '') +
    '</article>';
  }

  function luckySection(reading) {
    const cards = (reading.luckyItems || []).map(function (it) {
      const url = 'https://www.coupang.com/np/search?q=' + encodeURIComponent(it.query || it.name);
      return '<a class="luck-card" href="' + url + '" target="_blank" rel="noopener noreferrer sponsored">' +
        '<div class="luck-thumb" aria-hidden="true">' + esc(it.emoji || '✨') + '</div>' +
        '<div class="luck-tag">' + esc(it.tag || '') + '</div>' +
        '<b>' + esc(it.name) + '</b>' +
        '<span>' + esc(it.reason) + '</span>' +
      '</a>';
    }).join('');

    return '<section class="shop-section">' +
      '<div class="shop-head"><b>✨ 오늘의 손금 행운템</b><small>가장 가는 선을 채워 주는 소품</small></div>' +
      '<div class="luck-grid">' + cards + '</div>' +
      '<div class="banner-slot" id="coupangBanner" data-slot="coupang">' +
        '<strong>쿠팡 파트너스 추천 상품 영역</strong>' +
        '<small>파트너스 승인 후 이 자리에 추천 상품 배너가 표시됩니다</small>' +
      '</div>' +
      '<p class="disclosure">이 페이지는 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받을 수 있습니다.<br>상품 정보와 가격은 쿠팡 기준이며, 구매 결정은 정보를 확인한 뒤 자유롭게 하시면 됩니다.</p>' +
    '</section>';
  }

  function unlockedBody(reading) {
    const cards = reading.lines.map((l, i) => detailCard({
      name: l.name, title: l.title, body: l.body, keywords: l.keywords, score: l.score, evidence: l.evidence
    }, i + 1)).join('');
    const love = detailCard({ name: '연애 · 결혼운', title: reading.love.title, body: reading.love.body, keywords: reading.love.keywords }, 6);
    const money = detailCard({ name: '재물 · 사업운', title: reading.money.title, body: reading.money.body, keywords: reading.money.keywords }, 7);
    const advice = detailCard({ name: '올해의 조언', title: reading.advice.title, body: reading.advice.body, keywords: reading.advice.keywords }, 8);

    const lucky = reading.lucky || {};
    return '<div class="unlocked-banner">' + ICON_UNLOCK + '<b>잠금 해제 완료</b><span>8개 항목 전체 풀이가 열렸습니다</span></div>' +
      '<div class="detail-list">' + cards + love + money + advice + '</div>' +
      '<section class="card lines-card" style="margin-top:12px">' +
        '<div class="lines-head"><b>올해의 행운 포인트</b><span>2026 LUCKY</span></div>' +
        '<div class="score-meta" style="justify-content:flex-start">' +
          '<span class="chip gold">색 · ' + esc(lucky.color) + '</span>' +
          '<span class="chip">숫자 · ' + esc(lucky.number) + '</span>' +
          '<span class="chip">방향 · ' + esc(lucky.direction) + '</span>' +
          '<span class="chip">요일 · ' + esc(lucky.day) + '</span>' +
        '</div>' +
      '</section>' +
      luckySection(reading) +
      '<div class="action-row">' +
        '<button class="btn-ghost" id="btnSaveCard">결과 카드 저장</button>' +
        '<button class="btn-ghost" id="btnShare">공유하기</button>' +
      '</div>' +
      '<button class="btn-ghost btn-wide" id="btnAgain">다른 손 다시 보기</button>' +
      '<p class="disclaimer">본 리딩은 오락과 자기 성찰을 위한 콘텐츠이며, 의료·투자 판단의 근거가 아닙니다.</p>';
  }

  function renderResult(reading, unlocked) {
    const head = '<div class="result-head">' +
        '<div><p class="eyebrow">YOUR PALM READING</p><h2>손금 리딩 결과</h2></div>' +
        handBadge(reading) +
      '</div>';

    const body = head + scoreCard(reading) + linesCard(reading) +
      (unlocked ? unlockedBody(reading) : teaserBlock() + ctaDock());

    $('#resultBody').innerHTML = body;
    $('#stage').scrollTop = 0;

    // 애니메이션 트리거
    requestAnimationFrame(function () {
      const prog = $('.score-ring .prog');
      if (prog) {
        const pct = Math.max(0, Math.min(100, Number(prog.dataset.pct) || 0));
        prog.style.strokeDasharray = (408 * pct / 100).toFixed(1) + ' 408';
      }
      $$('.gauge-fill').forEach(el => { el.style.width = el.dataset.w + '%'; });
    });

    if (unlocked) {
      bindUnlockedActions(reading);
      mountCoupangBanner();
    } else {
      const btn = $('#btnUnlock');
      if (btn) btn.addEventListener('click', openAd);
    }
  }

  function bindUnlockedActions(reading) {
    const saveBtn = $('#btnSaveCard');
    if (saveBtn) saveBtn.addEventListener('click', () => openShareSheet(true));
    const shareBtn = $('#btnShare');
    if (shareBtn) shareBtn.addEventListener('click', () => openShareSheet(false));
    const again = $('#btnAgain');
    if (again) again.addEventListener('click', function () {
      state.unlocked = false;
      state.reading = null;
      state.shareCard = null;
      renderHome();
      go('home');
      toast('손을 바꿔 다시 볼 수 있어요');
    });
  }

  function renderHome() {
    clearImage();
    state.visualLine = 'all';
    // 폼 값은 유지 (같은 사람이 다른 손을 볼 수 있도록)
  }

  /* ── 쿠팡 파트너스 다이나믹 배너 ──────────────────────────
     승인 후 COUPANG.id / trackingCode 를 채우면 아래 코드가
     ads-partners.coupang.com/g.js 를 불러와 배너를 그립니다. */
  function mountCoupangBanner() {
    const slot = $('#coupangBanner');
    if (!slot || !COUPANG.id) return;
    slot.innerHTML = '';
    const script = document.createElement('script');
    script.src = 'https://ads-partners.coupang.com/g.js';
    script.async = true;
    script.onload = function () {
      try {
        /* eslint-disable no-new */
        new window.PartnersCoupang.G({
          id: COUPANG.id,
          trackingCode: COUPANG.trackingCode,
          template: COUPANG.template,
          width: COUPANG.width,
          height: COUPANG.height,
          border: '0',
          container: 'coupangBanner'
        });
      } catch (e) {
        console.warn('쿠팡 배너 초기화 실패', e);
      }
    };
    document.head.appendChild(script);
  }

  /* ── 보상형 광고 ──────────────────────────────────────── */
  const AD_TOTAL = AD ? Math.max(1, AD.config.rewardSeconds || 3) : 3;
  const RING_LEN = 119.4;

  function openAd() {
    openModal('Ad');
    const timerEl = $('#adTimer');
    const numEl = $('#adTimer span');
    const ring = $('#adRing');
    const status = $('#adStatus');
    const rewardBtn = $('#btnAdReward');
    const rewardLabel = $('#btnAdRewardLabel');
    const skipBtn = $('#btnAdSkip');

    let rewarded = false;
    let remaining = AD_TOTAL;

    numEl.textContent = remaining;
    ring.style.strokeDashoffset = '0';
    rewardBtn.disabled = true;
    rewardBtn.classList.add('is-ready-off');
    rewardBtn.hidden = false;
    rewardLabel.textContent = '광고 시청 중… ' + remaining + '초';
    status.textContent = '광고를 끝까지 보면 전체 풀이가 열립니다.';
    status.classList.remove('is-done');
    skipBtn.hidden = true;

    if (state.adHandle && state.adHandle.cancel) { try { state.adHandle.cancel(); } catch (e) {} }

    state.adHandle = AD.showRewardedAd({
      onTick: function (remain) {
        remaining = remain;
        if (remain > 0) {
          numEl.textContent = remain;
          ring.style.strokeDashoffset = String(RING_LEN * (1 - remain / AD_TOTAL));
          rewardLabel.textContent = '광고 시청 중… ' + remain + '초';
        } else {
          numEl.textContent = '✓';
          ring.style.strokeDashoffset = String(RING_LEN);
          timerEl.classList.add('is-done');
        }
      },
      onReward: function () {
        rewarded = true;
        status.textContent = '시청 완료! 이제 전체 풀이를 열 수 있어요.';
        status.classList.add('is-done');
        rewardLabel.textContent = '시청 완료 · 전체 풀이 열기';
        rewardBtn.disabled = false;
        rewardBtn.focus();
      },
      onClosed: function (how) {
        if (!rewarded && how === 'dismissed') {
          closeModal('Ad');
          toast('광고를 끝까지 봐야 전체 풀이가 열려요');
        }
      },
      onError: function () {
        status.textContent = '광고를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.';
        rewardBtn.disabled = false;
        rewardLabel.textContent = '다시 시도';
      }
    });

    rewardBtn.onclick = function () {
      if (!rewarded) return;
      closeModal('Ad');
      state.unlocked = true;
      if (state.reading) renderResult(state.reading, true);
      toast('잠금이 해제됐어요. 전체 풀이를 확인하세요');
    };

    $('#btnAdClose').onclick = function () {
      if (state.adHandle && state.adHandle.cancel) state.adHandle.cancel();
      closeModal('Ad');
      if (!rewarded) toast('광고를 끝까지 봐야 열려요');
    };
    skipBtn.onclick = function () {
      if (state.adHandle && state.adHandle.cancel) state.adHandle.cancel();
      closeModal('Ad');
    };
  }

  /* ── 결과 카드 (canvas) ───────────────────────────────── */
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function wrapText(ctx, text, maxWidth) {
    const lines = [];
    let line = '';
    for (const ch of String(text)) {
      const test = line + ch;
      if (ctx.measureText(test).width > maxWidth && line) {
        lines.push(line);
        line = ch;
      } else {
        line = test;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  async function buildShareCard(reading) {
    if (state.shareCard) return state.shareCard;
    if (document.fonts && document.fonts.ready) { try { await document.fonts.ready; } catch (e) {} }

    const W = 1080, H = 1350;
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');

    // 배경
    const bg = ctx.createLinearGradient(0, 0, W * 0.7, H);
    bg.addColorStop(0, '#231046');
    bg.addColorStop(0.45, '#100b26');
    bg.addColorStop(1, '#06050f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const glow = ctx.createRadialGradient(W / 2, H * 0.16, 20, W / 2, H * 0.16, 520);
    glow.addColorStop(0, 'rgba(146,96,226,.45)');
    glow.addColorStop(1, 'rgba(146,96,226,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    const glow2 = ctx.createRadialGradient(W * 0.85, H * 0.9, 10, W * 0.85, H * 0.9, 420);
    glow2.addColorStop(0, 'rgba(232,201,139,.18)');
    glow2.addColorStop(1, 'rgba(232,201,139,0)');
    ctx.fillStyle = glow2;
    ctx.fillRect(0, 0, W, H);

    // 별
    for (let i = 0; i < 130; i++) {
      const x = Math.random() * W, y = Math.random() * H;
      const r = Math.random() * 1.6 + 0.3;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,248,232,' + (Math.random() * 0.5 + 0.1).toFixed(2) + ')';
      ctx.fill();
    }

    // 테두리
    ctx.strokeStyle = 'rgba(232,201,139,.35)';
    ctx.lineWidth = 2;
    roundRect(ctx, 40, 40, W - 80, H - 80, 34);
    ctx.stroke();

    // 헤더
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(232,201,139,.9)';
    ctx.font = '600 26px "Noto Serif KR", serif';
    ctx.letterSpacing = '10px';
    ctx.fillText('P A L M A', W / 2, 150);
    ctx.font = '400 22px "Noto Sans CJK KR", sans-serif';
    ctx.fillStyle = 'rgba(247,231,198,.55)';
    ctx.letterSpacing = '0px';
    ctx.fillText('AI 손금 리딩 · 2026', W / 2, 192);

    // 손 배지
    const badge = reading.meta.handLabel + ' · ' + reading.meta.handMeaning;
    ctx.font = '400 26px "Noto Sans CJK KR", sans-serif';
    const bw = ctx.measureText(badge).width + 64;
    ctx.fillStyle = 'rgba(232,201,139,.1)';
    roundRect(ctx, W / 2 - bw / 2, 232, bw, 56, 28);
    ctx.fill();
    ctx.strokeStyle = 'rgba(232,201,139,.4)';
    ctx.stroke();
    ctx.fillStyle = '#f2e6cb';
    ctx.fillText(badge, W / 2, 270);

    // 점수
    ctx.font = '600 168px "Noto Serif KR", serif';
    const grad = ctx.createLinearGradient(0, 330, 0, 520);
    grad.addColorStop(0, '#fff7e4');
    grad.addColorStop(0.55, '#e8c98b');
    grad.addColorStop(1, '#b98d4c');
    ctx.fillStyle = grad;
    ctx.fillText(String(reading.total), W / 2, 500);
    ctx.font = '400 34px "Noto Serif KR", serif';
    ctx.fillStyle = 'rgba(232,201,139,.85)';
    ctx.fillText('점', W / 2 + 118, 470);
    ctx.font = '400 22px "Noto Sans CJK KR", sans-serif';
    ctx.fillStyle = 'rgba(232,201,139,.6)';
    ctx.letterSpacing = '0px';
    ctx.fillText('T O T A L   S C O R E', W / 2, 548);
    ctx.letterSpacing = '0px';

    // 헤드라인
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 40px "Noto Serif KR", serif';
    const hl = wrapText(ctx, reading.headline, W - 200).slice(0, 2);
    hl.forEach((l, i) => ctx.fillText(l, W / 2, 640 + i * 54));

    // 구분선
    ctx.strokeStyle = 'rgba(232,201,139,.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(140, 730);
    ctx.lineTo(W - 140, 730);
    ctx.stroke();

    // 5대 손금
    const startY = 782;
    const barX = 300, barW = 560;
    reading.lines.forEach(function (line, i) {
      const y = startY + i * 72;
      ctx.textAlign = 'left';
      ctx.font = '400 30px "Noto Sans CJK KR", sans-serif';
      ctx.fillStyle = 'rgba(241,236,249,.9)';
      ctx.fillText(line.name, 140, y + 8);

      ctx.fillStyle = 'rgba(255,255,255,.1)';
      roundRect(ctx, barX, y - 12, barW, 14, 7);
      ctx.fill();

      const fg = ctx.createLinearGradient(barX, 0, barX + barW, 0);
      fg.addColorStop(0, '#8f6bd6');
      fg.addColorStop(1, '#e8c98b');
      ctx.fillStyle = fg;
      roundRect(ctx, barX, y - 12, barW * (line.score / 100), 14, 7);
      ctx.fill();

      ctx.textAlign = 'right';
      ctx.font = '400 28px "Noto Serif KR", serif';
      ctx.fillStyle = '#e8c98b';
      ctx.fillText(String(line.score), W - 140, y + 8);
    });

    // 행운 포인트
    ctx.textAlign = 'center';
    ctx.font = '400 24px "Noto Sans CJK KR", sans-serif';
    ctx.fillStyle = 'rgba(167,158,194,.85)';
    const lucky = reading.lucky || {};
    ctx.fillText('행운의 색 ' + lucky.color + '   ·   행운의 숫자 ' + lucky.number + '   ·   ' + lucky.day, W / 2, 1186);

    // 푸터
    ctx.fillStyle = 'rgba(232,201,139,.75)';
    ctx.font = '500 24px "Noto Serif KR", serif';
    ctx.fillText('손금은 나를 이해하는 가장 오래된 방법', W / 2, 1250);
    ctx.fillStyle = 'rgba(167,158,194,.5)';
    ctx.font = '400 18px "Noto Sans CJK KR", sans-serif';
    ctx.fillText('오락·자기성찰 목적의 콘텐츠입니다', W / 2, 1288);

    state.shareCard = canvas.toDataURL('image/png');
    return state.shareCard;
  }

  async function openShareSheet(autoDownload) {
    if (!state.reading) return;
    try {
      const data = await buildShareCard(state.reading);
      $('#sharePreview').src = data;
      openModal('Share');
      if (autoDownload) downloadCard();
    } catch (e) {
      toast('결과 카드를 만들지 못했어요');
    }
  }

  function downloadCard() {
    if (!state.shareCard) return;
    const a = document.createElement('a');
    const d = new Date();
    const stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
    a.href = state.shareCard;
    a.download = 'palma-palm-reading-' + stamp + '.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast('결과 카드를 저장했어요');
  }

  async function shareCard() {
    if (!state.shareCard) return;
    try {
      const blob = await (await fetch(state.shareCard)).blob();
      const file = new File([blob], 'palma-palm-reading.png', { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: '팔마 · 오늘의 손금',
          text: '내 손금 리딩 결과 · 총운 ' + state.reading.total + '점'
        });
        return;
      }
      downloadCard();
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      downloadCard();
    }
  }

  /* ── 별 배경 ──────────────────────────────────────────── */
  function initStars() {
    const canvas = $('#starfield');
    const ctx = canvas.getContext('2d');
    let stars = [], raf = null;
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const w = window.innerWidth, h = window.innerHeight;
      stars = Array.from({ length: Math.round(w * h / 12000) }, function () {
        return { x: Math.random() * w, y: Math.random() * h, r: Math.random() * 1.3 + 0.2, a: Math.random() * 0.5 + 0.15, p: Math.random() * Math.PI * 2, s: 0.0006 + Math.random() * 0.0012 };
      });
    }

    function frame(t) {
      const w = window.innerWidth, h = window.innerHeight;
      ctx.clearRect(0, 0, w, h);
      stars.forEach(function (st) {
        const a = reduce ? st.a : st.a * (0.65 + 0.35 * Math.sin(t * st.s + st.p));
        ctx.beginPath();
        ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,244,220,' + a.toFixed(2) + ')';
        ctx.fill();
      });
      if (!reduce) raf = requestAnimationFrame(frame);
    }

    resize();
    window.addEventListener('resize', function () {
      resize();
      if (reduce) frame(0);
    });
    if (reduce) frame(0); else raf = requestAnimationFrame(frame);
  }

  /* ── 손금선 비주얼 뷰 ──────────────────────────────────
     MediaPipe가 잡은 실제 랜드마크(손목·손가락 뿌리)로 크롭·회전 보정한
     손바닥 위에 5대 손금선을 그린다. 손 인식이 불가능할 때만
     샘플 고정 좌표(아래 LEGACY_PTS)로 폴백한다. */
  const LINE_VIS = {
    life: {
      name: '생명선', en: 'LIFE LINE · 생명·건강', color: '#ff7a8a',
      legacy: [[765.5, 753.3], [731.4, 870.1], [691.7, 978.1], [645.7, 1080.3], [610.2, 1161.0]],
      where: '엄지 뿌리에서 엄지두덩을 감싸며 손목으로 흐르는 곳은', meaning: '타고난 체력과 건강의 기초', meaningPhrase: '타고난 체력과 건강의 기초를',
      ahead: '잠과 식사를 지키는 만큼 이 선의 기운이 단단해져요',
      title: '뿌리 깊은 생명력',
      body: '힘있게 이어지는 생명선은 타고난 체력과 회복력을 보여 줘요. 잠이 조금 부족해도 다음 날이면 컨디션을 되찾는 편이고, 몸이 보내는 작은 신호를 일찍 알아채는 감각이 있어요.',
      kw: ['회복력', '생활력', '기운']
    },
    head: {
      name: '두뇌선', en: 'HEAD LINE · 판단·적성', color: '#5ecbff',
      legacy: [[740.7, 807.1], [661.4, 784.3], [568.9, 785.4], [457.1, 823.9], [325.2, 856.9]],
      where: '손바닥을 가로질러 소지 아래로 뻗는 곳은', meaning: '생각하고 판단하는 방식과 적성', meaningPhrase: '생각하고 판단하는 방식과 적성을',
      ahead: '배운 것을 작은 결정으로 옮길수록 기회를 붙잡게 돼요',
      title: '선명한 사고, 빠른 판단',
      body: '길고 또렷한 두뇌선은 생각을 정리해 말로 옮기는 힘을 보여 줘요. 회의나 협상에서 상대의 신뢰를 얻기 쉽고, 배움에 쓴 시간이 두 배로 돌아오는 손이에요.',
      kw: ['판단력', '학습', '표현력']
    },
    heart: {
      name: '감정선', en: 'HEART LINE · 배우자·감정', color: '#ff9ad8',
      legacy: [[313.2, 817.9], [424.1, 779.3], [567.3, 730.3], [593.4, 678.9], [611.4, 663.2]],
      where: '소지 아래 외곽에서 검지·중지 사이로 휘어 오르는 곳은', meaning: '감정의 온도와 배우자·연애의 흐름', meaningPhrase: '감정의 온도와 배우자·연애의 흐름을',
      ahead: '마음이 편한 사람 곁에서 인연이 오래 머물러요',
      title: '깊고 따뜻한 마음',
      body: '검지 쪽으로 부드럽게 휘어 오르는 감정선은 마음의 폭과 표현 방식을 보여 줘요. 사람들이 곁에서 편안함을 느끼고, 한번 마음을 주면 깊고 오래 가는 타입이에요.',
      kw: ['애정', '관계', '표현']
    },
    fate: {
      name: '운명선', en: 'FATE LINE · 직업·운명', color: '#b48bff',
      legacy: [[542.9, 1201.7], [541.4, 1036.8], [546.6, 866.7], [551.8, 696.6]],
      where: '손목 가운데에서 중지 뿌리로 곧게 올라가는 곳은', meaning: '일의 방향과 직업운, 전환점', meaningPhrase: '일의 방향과 직업운을',
      ahead: '한 번의 선택이 오래 남는 일이 되어요',
      title: '곧게 뻗은 일의 축',
      body: '손목에서 중지 아래로 이어지는 운명선은 일의 방향과 성취의 흐름을 보여 줘요. 중간에 끊김이 적을수록 한 우물을 깊게 파는 힘이 있고, 그 집중이 결국 이름이 되는 손이에요.',
      kw: ['직업운', '집중', '전환점']
    },
    wealth: {
      name: '재물선', en: 'WEALTH LINE · 금전·재물', color: '#f5cf7e',
      legacy: [[509.1, 1013.3], [490.1, 880.5], [470.7, 758.7], [442.0, 670.9]],
      where: '손바닥 중앙에서 약지 뿌리 쪽으로 올라가는 곳은', meaning: '돈이 들어오는 통로와 금전운', meaningPhrase: '돈이 들어오는 통로와 금전운을',
      ahead: '한 번의 선택이 오래 남는 수입으로 이어져요',
      title: '반듯하게 트인 재물의 길',
      body: '손바닥 중앙에서 약지 아래로 올라오는 재물선은 기회를 붙잡는 힘을 보여 줘요. 돈이 들어오는 통로가 뚜렷하고, 한 번 맺은 인연이 오래 남는 수입으로 이어지는 손이에요.',
      kw: ['기회', '성취', '수입']
    }
  };
  const LINE_ORDER = ['life', 'head', 'heart', 'fate', 'wealth'];

  function smoothPath(pts) {
    if (!pts || pts.length < 2) return '';
    const r1 = function (n) { return Math.round(n * 10) / 10; };
    let d = 'M' + pts[0][0] + ' ' + pts[0][1];
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[i + 2] || p2;
      d += ' C' + r1(p1[0] + (p2[0] - p0[0]) / 6) + ' ' + r1(p1[1] + (p2[1] - p0[1]) / 6) +
           ' ' + r1(p2[0] - (p3[0] - p1[0]) / 6) + ' ' + r1(p2[1] - (p3[1] - p1[1]) / 6) +
           ' ' + p2[0] + ' ' + p2[1];
    }
    return d;
  }

  /* points: {key:[[x,y],...]} (viewBox 좌표) — 없으면 선을 지운다 */
  function buildPalmSvg(points, w, h) {
    LINE_ORDER.forEach(function (key) {
      const meta = LINE_VIS[key];
      const g = $('.palm-line-group[data-line="' + key + '"]');
      if (!g) return;
      const pts = points && points[key];
      const d = pts ? smoothPath(pts) : '';
      $$('path', g).forEach(function (p) { p.setAttribute('d', d); });
      const dot = $('.palm-line-dot', g);
      if (dot) {
        if (pts && pts.length) { dot.setAttribute('cx', pts[0][0]); dot.setAttribute('cy', pts[0][1]); dot.style.display = ''; }
        else dot.style.display = 'none';
        dot.style.fill = meta.color;
      }
      const tag = $('.palm-tag[data-line="' + key + '"]');
      if (tag) {
        if (pts && pts.length) {
          const t = pts[Math.floor((pts.length - 1) * 0.45)];
          tag.style.left = (t[0] / w * 100).toFixed(2) + '%';
          tag.style.top = (t[1] / h * 100).toFixed(2) + '%';
          tag.hidden = false;
        } else {
          tag.hidden = true;
        }
      }
    });
  }

  function setPalmBadge(text, tone) {
    const el = $('#palmBadge');
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('is-live', tone === 'live');
    el.classList.toggle('is-warn', tone === 'warn');
  }

  function readingLine(key) {
    if (!state.reading || !state.reading.lines) return null;
    return state.reading.lines.filter(function (l) { return l.key === key; })[0] || null;
  }

  function hasLandmarks() {
    const src = state.image || SAMPLE_SRC;
    return !!(state.palm && state.palmFor === src && state.palm.ok &&
      state.palm.lines && state.palm.crop && state.palm.cropDataUrl);
  }

  /* 손바닥 사진·좌표·토글 상태를 화면에 반영 */
  function applyVisualSource() {
    const stage = $('#palmStage');
    const img = $('#visualImg');
    const svg = $('#palmSvg');
    if (!stage || !img || !svg) return;
    const v = hasLandmarks() ? state.palm : null;
    const isSample = !state.image || !!state.isSample;

    if (v) {
      const w = v.crop.w, h = v.crop.h;
      stage.style.setProperty('--arw', String(w));
      stage.style.setProperty('--arh', String(h));
      stage.style.setProperty('--par', (w / h).toFixed(4));
      stage.classList.add('is-landmark');
      svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
      buildPalmSvg(v.lines, w, h);
      const useContrast = state.visualMode === 'contrast' && !!v.contrastDataUrl;
      img.src = useContrast ? v.contrastDataUrl : v.cropDataUrl;
      img.alt = useContrast ? '고대비 흑백으로 강조한 손바닥' : '손 인식으로 자동 크롭한 손바닥';
      $('#palmSource').textContent = (isSample ? '샘플 손바닥' : '내 사진') + (useContrast ? ' · 고대비' : ' · 자동 크롭');
      setPalmBadge(useContrast ? '고대비 흑백' : '손 인식 · 자동 크롭', 'live');
    } else if (isSample) {
      // 폴백: 손 인식이 불가능할 때만 쓰는 샘플 기준 예시 좌표
      stage.style.removeProperty('--arw');
      stage.style.removeProperty('--arh');
      stage.style.removeProperty('--par');
      stage.classList.remove('is-landmark');
      svg.setAttribute('viewBox', '0 0 1122 1402');
      const pts = {};
      LINE_ORDER.forEach(function (k) { pts[k] = LINE_VIS[k].legacy; });
      buildPalmSvg(pts, 1122, 1402);
      img.src = SAMPLE_SRC;
      img.alt = '샘플 손바닥 사진';
      $('#palmSource').textContent = '샘플 손바닥 · 예시';
      setPalmBadge('예시 좌표', 'warn');
    } else {
      // 내 사진인데 손 인식이 안 된 경우: 선을 그리지 않는다
      stage.style.removeProperty('--arw');
      stage.style.removeProperty('--arh');
      stage.style.removeProperty('--par');
      stage.classList.remove('is-landmark');
      svg.setAttribute('viewBox', '0 0 1122 1402');
      buildPalmSvg(null, 1122, 1402);
      img.src = state.image;
      img.alt = '내가 올린 손바닥 사진';
      $('#palmSource').textContent = '내 사진';
      setPalmBadge(state.palmBusy ? '손 인식 중…' : '손 인식 안 됨', 'warn');
    }

    // 고대비 토글 상태 동기화
    const canContrast = !!(v && v.contrastDataUrl);
    $$('#palmMode .mode-btn').forEach(function (b) {
      const on = b.dataset.mode === state.visualMode && (b.dataset.mode !== 'contrast' || canContrast);
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', String(on));
      b.disabled = b.dataset.mode === 'contrast' && !canContrast;
    });
    const note = $('#visualNote');
    if (note) {
      note.textContent = v
        ? '손 인식이 잡은 손목·손가락 뿌리 좌표를 기준으로 선을 그렸어요.'
        : isSample
          ? '손 인식 도구를 불러오지 못해 샘플 기준 예시 좌표로 보여 드려요.'
          : '손 인식 도구를 불러오지 못해 이 사진에는 손금선을 그리지 못했어요.';
    }
  }

  function prepareVisual() {
    if (!state.visualLine) state.visualLine = 'all';
    applyVisualSource();
    applyLineFocus(state.visualLine);
    renderLineCard(state.visualLine);
    // 손 인식이 아직이면 백그라운드로 시작 → 끝나면 다시 그린다
    const src = state.image || SAMPLE_SRC;
    if (!(state.palm && state.palmFor === src && state.palm.ok)) {
      setPalmBadge('손 인식 중…');
      ensurePalm(src).then(function () {
        if (hashScreen() !== 'visual') return;
        applyVisualSource();
        requestAnimationFrame(playLineDraw);
      }).catch(function () {});
    }
  }

  function applyLineFocus(key) {
    const stage = $('#palmStage');
    if (!stage) return;
    stage.classList.toggle('is-focused', key !== 'all');
    $$('.palm-line-group').forEach(function (g) {
      g.classList.toggle('is-focus', g.dataset.line === key);
    });
    $$('.palm-tag').forEach(function (t) {
      t.classList.toggle('is-on', t.dataset.line === key);
      t.classList.toggle('is-dim', key !== 'all' && t.dataset.line !== key);
      t.setAttribute('aria-pressed', String(t.dataset.line === key));
    });
    $$('.line-chip').forEach(function (c) {
      const on = c.dataset.line === key;
      c.classList.toggle('is-on', on);
      c.setAttribute('aria-selected', String(on));
    });
  }

  function selectLine(key) {
    state.visualLine = key;
    applyLineFocus(key);
    renderLineCard(key);
    const card = $('#lineCard');
    if (card) {
      card.style.animation = 'none';
      void card.offsetWidth;
      card.style.animation = '';
    }
  }

  function renderLineCard(key) {
    const card = $('#lineCard');
    if (!card) return;

    if (key === 'all') {
      const r = state.reading;
      const rows = LINE_ORDER.map(function (k) {
        const meta = LINE_VIS[k];
        const line = readingLine(k);
        return '<div class="lc-mini-row" style="--c:' + meta.color + '">' +
          '<i aria-hidden="true"></i><b>' + meta.name + '</b>' +
          '<span>' + esc(line ? line.meaning : meta.meaning) + '</span>' +
          '<em>' + (line ? line.score + '점' : '—') + '</em>' +
        '</div>';
      }).join('');
      card.innerHTML =
        '<div class="lc-head"><span class="lc-badge" style="--c:#e8c98b">5개의 선<em>ALL LINES</em></span>' +
          (r ? '<span class="lc-score">총운 ' + r.total + '점</span>' : '') +
        '</div>' +
        '<h3>' + (r ? esc(r.headline) : '다섯 개의 선이 함께 만드는 지금의 나') + '</h3>' +
        '<p class="lc-lead">' + (r
          ? esc(r.summary)
          : '생명선은 체력과 건강, 두뇌선은 판단과 적성, 감정선은 배우자·연애, 운명선은 직업, 재물선은 금전을 보여 줘요. 사진 위의 선이나 아래 칩을 탭하면 그 선에 담긴 이야기를 하나씩 들을 수 있어요.') + '</p>' +
        '<div class="lc-mini">' + rows + '</div>';
      return;
    }

    const meta = LINE_VIS[key];
    if (!meta) return;
    const line = readingLine(key);
    const title = line ? line.title : meta.title;
    const body = line ? line.body[0] : meta.body;
    const kw = (line && line.keywords && line.keywords.length) ? line.keywords : meta.kw;
    const ev = line && line.evidence
      ? '<p class="lc-ev"><b>사진에서</b> ' + esc(line.evidence) + '</p>' : '';

    card.innerHTML =
      '<div class="lc-head">' +
        '<span class="lc-badge" style="--c:' + meta.color + '">' + meta.name + '<em>' + meta.en + '</em></span>' +
        (line ? '<span class="lc-score">' + line.score + '점</span>' : '') +
      '</div>' +
      '<h3>' + esc(title) + '</h3>' +
      '<p class="lc-lead">이 선은 <b>' + meta.name + '</b>이에요 — ' + meta.where + ' <b>' +
        (meta.meaningPhrase || meta.meaning) + '</b> 의미해요.</p>' +
      '<p class="lc-body">' + esc(body) + '</p>' +
      ev +
      '<div class="lc-ahead"><b>앞으로</b> ' + meta.ahead + '.</div>' +
      '<div class="lc-kw">' + kw.map(function (k) { return '<span>' + esc(k) + '</span>'; }).join('') + '</div>';
  }

  function playLineDraw() {
    const stage = $('#palmStage');
    if (!stage) return;
    const groups = $$('.palm-line-group');
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      groups.forEach(function (g) {
        $$('path', g).forEach(function (p) { p.style.transition = 'none'; p.style.strokeDashoffset = '0'; });
        const dot = $('.palm-line-dot', g);
        if (dot) dot.style.opacity = '1';
      });
      return;
    }
    groups.forEach(function (g) {
      $$('path', g).forEach(function (p) {
        p.style.transition = 'none';
        p.style.strokeDashoffset = '100';
      });
      const dot = $('.palm-line-dot', g);
      if (dot) { dot.style.transition = 'none'; dot.style.opacity = '0'; }
    });
    void stage.offsetWidth;
    groups.forEach(function (g, i) {
      const delay = 0.12 + i * 0.15;
      $$('path', g).forEach(function (p) {
        p.style.transition = 'stroke-dashoffset 1.1s cubic-bezier(.32,.9,.3,1) ' + delay + 's, stroke-width .3s ease';
        p.style.strokeDashoffset = '0';
      });
      const dot = $('.palm-line-dot', g);
      if (dot) {
        dot.style.transition = 'opacity .35s ease ' + (delay + 0.9) + 's';
        dot.style.opacity = '1';
      }
    });
  }

  function openVisual() {
    state.visualFrom = hashScreen();
    if (!state.visualLine) state.visualLine = 'all';
    go('visual');
  }

  function setVisualMode(mode) {
    if (mode === 'contrast' && !(hasLandmarks() && state.palm.contrastDataUrl)) {
      toast('고대비 사진은 손 인식이 된 뒤에 볼 수 있어요');
      return;
    }
    state.visualMode = mode === 'contrast' ? 'contrast' : 'photo';
    applyVisualSource();
  }

  function initVisual() {
    buildPalmSvg(null, 1122, 1402);
    $$('.line-chip').forEach(function (chip) {
      chip.addEventListener('click', function () { selectLine(chip.dataset.line); });
    });
    $$('.palm-tag').forEach(function (tag) {
      const act = function () { selectLine(tag.dataset.line); };
      tag.addEventListener('click', act);
      tag.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(); }
      });
    });
    $$('.palm-line-group').forEach(function (g) {
      g.style.cursor = 'pointer';
      g.addEventListener('click', function () { selectLine(g.dataset.line); });
    });
    $$('#palmMode .mode-btn').forEach(function (b) {
      b.addEventListener('click', function () { setVisualMode(b.dataset.mode); });
    });
    const back = $('#visualBack');
    if (back) back.addEventListener('click', function () {
      if (state.visualFrom === 'result' && state.reading) go('result', 'replace');
      else go('home', 'replace');
    });
  }

  /* ── 초기화 ──────────────────────────────────────────── */
  function init() {
    loadAI();
    initSettings();
    initForm();
    initPhoto();
    initStars();
    initVisual();

    $('#btnAnalyze').addEventListener('click', startAnalysis);
    $('#btnSample').addEventListener('click', useSample);

    // 로고(팔마) = 어느 화면에서든 메인으로
    const brand = $('#brandHome');
    if (brand) brand.addEventListener('click', function () {
      if (hashScreen() === 'home') { $('#stage').scrollTop = 0; return; }
      goHome();
    });

    // 스캔·결과 화면 뒤로가기 버튼
    const scanBack = $('#scanBack');
    if (scanBack) scanBack.addEventListener('click', goHome);
    const resultBack = $('#resultBack');
    if (resultBack) resultBack.addEventListener('click', goHome);

    // 홈에서 손금선 비주얼 데모로
    const visualHome = $('#btnVisualHome');
    if (visualHome) visualHome.addEventListener('click', openVisual);

    // 글로 보기 / 선으로 보기 탭
    $$('[data-view]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (btn.dataset.view === 'visual') {
          if (hashScreen() !== 'visual') openVisual();
          return;
        }
        if (!state.reading) { toast('먼저 손금 리딩을 시작해 주세요'); go('home'); return; }
        go('result', hashScreen() === 'visual' ? 'replace' : 'push');
      });
    });

    $$('[data-close="share"]').forEach(el => el.addEventListener('click', () => closeModal('Share')));
    $('#btnDownloadCard').addEventListener('click', downloadCard);
    $('#btnShareCard').addEventListener('click', shareCard);

    // 손바닥 재촬영 안내 패널
    const gateCam = $('#gateCamera');
    if (gateCam) gateCam.addEventListener('click', function () { $('#cameraInput').click(); });
    const gateUp = $('#gateUpload');
    if (gateUp) gateUp.addEventListener('click', function () { $('#fileInput').click(); });

    // ESC 로 모달 닫기
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      ['Settings', 'Share'].forEach(function (id) {
        if (!$('#modal' + id).hidden) closeModal(id);
      });
      if (!$('#modalAd').hidden) $('#btnAdClose').click();
    });

    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () { /* 오프라인 캐시는 선택 사항 */ });
      });
      // 새 버전이 옛 서비스워커를 대체하면 한 번만 새로고침해서 옛 캐시 화면이 남지 않게 함
      var hadController = !!navigator.serviceWorker.controller;
      var swReloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (!hadController || swReloaded) return;
        swReloaded = true;
        location.reload();
      });
    }

    // 첫 진입: 해시(#visual 등)로 바로 들어온 경우 그 화면을 열어 준다
    const start = hashScreen();
    if (start === 'result') go('home', 'replace');
    else if (start !== 'home') go(start, 'replace');
    else applyScreen('home');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
