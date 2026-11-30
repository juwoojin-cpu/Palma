/* ============================================================
   palma-vision.js — 팔마 PALMA v8 손바닥 인식 엔진 (ES module)
   ------------------------------------------------------------
   1) MediaPipe Hand Landmarker (CDN, @mediapipe/tasks-vision)
      · 손 21개 랜드마크 검출
      · 손바닥/손등/측면/굽은 손가락/화면 밖 검증
   2) 랜드마크 기준 손바닥 자동 크롭 + 수직 회전 보정
   3) 흑백 + 로컬 대비(CLAHE-lite) 고대비 이미지 생성
   4) 실제 랜드마크 좌표계로 5대 손금선 계산 (왼손/오른손 자동 대응)

   CDN·모델 로드에 실패하면 예외를 던지지 않고
   { ok:false, code:'vision_unavailable' } 을 돌려준다 — 앱은 기존
   폴백(사진 전체 리딩)으로 계속 진행한다.
   ============================================================ */

const MP_VERSION = '0.10.14';
const MODULE_URLS = [
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@' + MP_VERSION + '/vision_bundle.mjs',
  'https://unpkg.com/@mediapipe/tasks-vision@' + MP_VERSION + '/vision_bundle.mjs'
];
const WASM_URLS = [
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@' + MP_VERSION + '/wasm',
  'https://unpkg.com/@mediapipe/tasks-vision@' + MP_VERSION + '/wasm'
];
const MODEL_URLS = [
  './assets/hand_landmarker.task',
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'
];

/* ── 검증 기준값 ─────────────────────────────────────────── */
const MIN_PALM_LEN = 0.085;      // 이미지 높이 대비 손바닥 길이(손목→중지 뿌리)
const MIN_PALM_RATIO = 0.40;     // 손바닥 너비/길이 — 이보다 좁으면 측면
const MIN_FINGER_EXT = 0.78;     // 손가락 폄 비율(끝-뿌리 직선거리 / 마디 길이 합)
const MIN_EXTENDED_FINGERS = 3;  // 4개 중 최소 3개는 펴져 있어야 함
const MAX_DEPTH_SKEW = 0.95;     // 손바닥 z 편차 / 손바닥 너비 — 이보다 크면 크게 기울음
const EDGE_MARGIN = 0.012;       // 손바닥 랜드마크가 이미지 가장자리에 붙으면 잘림

export const MESSAGES = {
  no_hand: {
    title: '손바닥이 보이지 않아요',
    message: '손바닥이 보이지 않아요. 밝은 곳에서 손바닥을 펴고 정면으로 다시 찍어 주세요.',
    tip: '손 전체가 화면에 들어오게, 손금이 보이는 밝은 곳에서 찍어 주세요.'
  },
  bent_fingers: {
    title: '손가락이 굽어 있어요',
    message: '손가락을 쭉 펴고 손바닥이 카메라를 향하게 다시 찍어 주세요.',
    tip: '네 손가락을 붙이지 말고 편하게 펴 주세요.'
  },
  side_view: {
    title: '손바닥이 비스듬히 보여요',
    message: '손바닥이 비스듬히 보여요. 손바닥 면이 정면으로 보이게 다시 찍어 주세요.',
    tip: '손을 세우지 말고 손바닥을 카메라와 나란히 두세요.'
  },
  back_of_hand: {
    title: '손등이 보이는 것 같아요',
    message: '손등 쪽이 보이는 것 같아요. 손바닥이 카메라를 향하게 손을 뒤집어 다시 찍어 주세요.',
    tip: '손금이 있는 안쪽 면이 화면을 향해야 해요.'
  },
  too_far: {
    title: '손바닥이 너무 작게 나왔어요',
    message: '손바닥이 너무 작게 나왔어요. 화면에 손바닥을 크게 채워 다시 찍어 주세요.',
    tip: '손목부터 손가락 뿌리까지가 화면의 절반 이상을 차지하게 해 주세요.'
  },
  cut_off: {
    title: '손이 화면 밖으로 잘렸어요',
    message: '손 끝이 화면 밖으로 잘렸어요. 손 전체가 들어오게 조금 뒤로 물러나 다시 찍어 주세요.',
    tip: '손목과 네 손가락 뿌리가 모두 화면 안에 있어야 해요.'
  },
  vision_unavailable: {
    title: '손 인식 도구를 불러오지 못했어요',
    message: '손 인식 도구를 불러오지 못해 사진 전체로 손금을 읽어요. 안내가 나오지 않으면 다시 시도해 주세요.',
    tip: '네트워크가 느리거나 막혀 있을 때 생겨요.'
  }
};

/* ── MediaPipe 로더 (CDN 실패 대비 다중 경로) ─────────────── */
let _landmarker = null;
let _loading = null;
let _loadError = null;

export function visionStatus() {
  if (_landmarker) return 'ready';
  if (_loading) return 'loading';
  if (_loadError) return 'unavailable';
  return 'idle';
}

async function loadLandmarker() {
  if (_landmarker) return _landmarker;
  if (_loading) return _loading;
  _loading = (async function () {
    let vision = null, lastErr = null;
    for (let i = 0; i < MODULE_URLS.length && !vision; i++) {
      try { vision = await import(/* webpackIgnore: true */ MODULE_URLS[i]); }
      catch (e) { lastErr = e; }
    }
    if (!vision) throw lastErr || new Error('vision module load failed');

    for (let w = 0; w < WASM_URLS.length; w++) {
      let fileset;
      try { fileset = await vision.FilesetResolver.forVisionTasks(WASM_URLS[w]); }
      catch (e) { lastErr = e; continue; }
      for (let m = 0; m < MODEL_URLS.length; m++) {
        const delegates = ['GPU', 'CPU'];
        for (let d = 0; d < delegates.length; d++) {
          try {
            _landmarker = await vision.HandLandmarker.createFromOptions(fileset, {
              baseOptions: { modelAssetPath: MODEL_URLS[m], delegate: delegates[d] },
              runningMode: 'IMAGE',
              numHands: 1,
              minHandDetectionConfidence: 0.35,
              minHandPresenceConfidence: 0.35,
              minTrackingConfidence: 0.35
            });
            return _landmarker;
          } catch (e) { lastErr = e; }
        }
      }
    }
    throw lastErr || new Error('hand landmarker init failed');
  })();
  try {
    return await _loading;
  } catch (e) {
    _loadError = e;
    _loading = null;
    throw e;
  }
}

/* ── 작은 유틸 ───────────────────────────────────────────── */
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const len = (a) => Math.hypot(a[0], a[1]);
function unit(a) { const l = len(a) || 1; return [a[0] / l, a[1] / l]; }
const mid = (a, b, t) => { const k = t == null ? 0.5 : t; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]; };

/* 이미지 소스(dataURL / URL / <img>) → HTMLImageElement */
function toImage(source) {
  return new Promise(function (resolve, reject) {
    if (source && source.tagName === 'IMG') {
      if (source.complete && source.naturalWidth) { resolve(source); return; }
      source.addEventListener('load', () => resolve(source), { once: true });
      source.addEventListener('error', () => reject(new Error('image load error')), { once: true });
      return;
    }
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image load error'));
    img.src = String(source);
  });
}

/* ── 손바닥 좌표계 ───────────────────────────────────────────
   x축: 손목→중지 뿌리(손가락 방향, 단위 = 손바닥 길이)
   y축: 엄지 쪽(+) / 새끼 쪽(−) (단위 = 손바닥 너비)
   왼손·오른손 모두 같은 계수로 그릴 수 있게 엄지 방향을 +로 고정.  */
function buildFrame(points, aspect) {
  // 등방 좌표(이미지 높이 = 1)로 변환
  const P = points.map(p => [p.x * aspect, p.y]);
  const wrist = P[0], mcp9 = P[9], mcp5 = P[5], mcp17 = P[17], thumb2 = P[2];
  const u = unit(sub(mcp9, wrist));                 // 손목 → 중지 뿌리
  let v = [-u[1], u[0]];                            // u의 수직
  if (dot(v, sub(thumb2, mcp17)) < 0) v = [-v[0], -v[1]];  // 엄지 쪽이 +가 되게
  const palmL = len(sub(mcp9, wrist)) || 1e-6;
  const palmW = len(sub(mcp5, mcp17)) || 1e-6;
  const AB = P.map(function (p) {
    const d = sub(p, wrist);
    return [dot(d, v) / palmW, dot(d, u) / palmL];
  });
  return { P: P, wrist: wrist, u: u, v: v, palmL: palmL, palmW: palmW, AB: AB, aspect: aspect };
}

/* ── 품질·정면성 검증 ─────────────────────────────────────── */
export function evaluateLandmarks(points, aspect, handedness) {
  const f = buildFrame(points, aspect);
  const AB = f.AB;

  const fingers = [['index', 5, 6, 7, 8], ['middle', 9, 10, 11, 12], ['ring', 13, 14, 15, 16], ['pinky', 17, 18, 19, 20]];
  const ext = fingers.map(function (d) {
    const straight = len(sub(f.P[d[4]], f.P[d[1]]));
    const chain = len(sub(f.P[d[2]], f.P[d[1]])) + len(sub(f.P[d[3]], f.P[d[2]])) + len(sub(f.P[d[4]], f.P[d[3]]));
    return { name: d[0], ratio: chain ? straight / chain : 0 };
  });
  const extended = ext.filter(e => e.ratio >= MIN_FINGER_EXT);
  const palmRatio = f.palmW / f.palmL;

  // 깊이 편차 (손바닥 평면이 카메라와 얼마나 어긋났는지)
  const zs = [0, 1, 5, 9, 13, 17].map(i => points[i].z || 0);
  const zSpread = Math.max.apply(null, zs) - Math.min.apply(null, zs);
  const depthSkew = zSpread / f.palmW;

  // 손등/손바닥 판별 (MediaPipe handedness × 이미지 공간 회전방향 — 거울상 변환에 불변)
  // P(등방 이미지 좌표)에서 손목→검지뿌리 × 손목→소지뿌리 외적의 부호
  const v5 = sub(f.P[5], f.P[0]);
  const v17 = sub(f.P[17], f.P[0]);
  const signed = v5[0] * v17[1] - v5[1] * v17[0];
  const cross = Math.sign(signed) || 1;
  const label = handedness === 'Left' ? -1 : handedness === 'Right' ? 1 : 0;
  const facingSign = label ? cross * label : 0;   // palm: -1, back: +1 (0 = 판별 불가)

  // 이미지 가장자리 잘림
  const edgePoints = [0, 1, 2, 5, 17];
  const cut = edgePoints.some(function (i) {
    const p = points[i];
    return p.x < EDGE_MARGIN || p.x > 1 - EDGE_MARGIN || p.y < EDGE_MARGIN || p.y > 1 - EDGE_MARGIN;
  });

  const quality = {
    palmLen: f.palmL,
    palmRatio: palmRatio,
    fingers: ext,
    extended: extended.length,
    depthSkew: depthSkew,
    facing: facingSign < 0 ? 'palm' : facingSign > 0 ? 'back' : 'unknown',
    cut: cut
  };

  let code = 'ok';
  if (f.palmL < MIN_PALM_LEN) code = 'too_far';
  else if (cut) code = 'cut_off';
  else if (palmRatio < MIN_PALM_RATIO) code = 'side_view';
  else if (extended.length < MIN_EXTENDED_FINGERS) code = 'bent_fingers';
  else if (depthSkew > MAX_DEPTH_SKEW) code = 'side_view';
  else if (quality.facing === 'back') code = 'back_of_hand';

  return { ok: code === 'ok', code: code, quality: quality, frame: f };
}

/* ── 손바닥 크롭 + 회전 보정 ──────────────────────────────── */
function cropBox(frame) {
  const AB = frame.AB;
  const aThumb = Math.max(AB[1][0], AB[2][0]) * 0.72 + AB[5][0] * 0.28; // 엄지두덩 바깥 경계
  return {
    aMin: Math.min(AB[17][0] - 0.12, -0.6),
    aMax: Math.max(aThumb + 0.14, AB[5][0] + 0.12),
    bMin: -0.18,
    bMax: Math.max(AB[5][1], AB[9][1], AB[13][1], AB[17][1]) + 0.16
  };
}

function projectCrop(ab, frame, box, S) {
  return [
    S * (ab[0] * frame.palmW - box.aMin * frame.palmW),
    S * (box.bMax * frame.palmL - ab[1] * frame.palmL)
  ];
}

function renderCrop(img, frame, box) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const Wu = (box.aMax - box.aMin) * frame.palmW;   // 단위(이미지 높이=1)
  const Hu = (box.bMax - box.bMin) * frame.palmL;
  const S = Math.min(ih, 780 / Math.max(Wu, Hu));    // 출력 px / 단위
  const cw = Math.max(2, Math.round(Wu * S));
  const ch = Math.max(2, Math.round(Hu * S));

  const canvas = document.createElement('canvas');
  canvas.width = cw; canvas.height = ch;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#0a0820';
  ctx.fillRect(0, 0, cw, ch);

  const kx = frame.aspect / iw;   // 소스 px → 등방 단위
  const ky = 1 / ih;
  const v = frame.v, u = frame.u, W0 = frame.wrist;
  const a = S * v[0] * kx, c = S * v[1] * ky, e = -S * (dot(v, W0) + box.aMin * frame.palmW);
  const b = -S * u[0] * kx, d = -S * u[1] * ky, f = S * (dot(u, W0) + box.bMax * frame.palmL);
  ctx.save();
  ctx.setTransform(a, b, c, d, e, f);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
  return { canvas: canvas, w: cw, h: ch };
}

/* ── 고대비 흑백 (그레이 + 로컬 대비 + 전역 스트레치) ─────── */
function contrastCanvas(srcCanvas) {
  const w = srcCanvas.width, h = srcCanvas.height;
  const sctx = srcCanvas.getContext('2d', { willReadFrequently: true });
  const src = sctx.getImageData(0, 0, w, h);
  const data = src.data;
  const n = w * h;
  const gray = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    gray[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  }

  // 박스 평균용 적분 이미지
  const integ = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    for (let x = 0; x < w; x++) {
      rowSum += gray[y * w + x];
      integ[(y + 1) * (w + 1) + (x + 1)] = integ[y * (w + 1) + (x + 1)] + rowSum;
    }
  }
  const r = Math.max(8, Math.round(Math.min(w, h) * 0.09));
  const G = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const area = (y1 - y0) * (x1 - x0);
      const sum = integ[y1 * (w + 1) + x1] - integ[y0 * (w + 1) + x1] - integ[y1 * (w + 1) + x0] + integ[y0 * (w + 1) + x0];
      const mean = sum / area;
      const g = gray[y * w + x];
      // 로컬 평균보다 어두운(주름) 곳을 더 어둡게, 밝은 살은 밝게 → 선 대비 강화
      let o = 128 + (g - mean) * 2.15 + (g - 128) * 0.30;
      G[y * w + x] = o;
    }
  }

  // 전역 1%·99% 스트레치
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) hist[clamp(Math.round(G[i]), 0, 255)]++;
  let lo = 0, hi = 255, acc = 0;
  const cut = Math.round(n * 0.01);
  for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc > cut) { lo = i; break; } }
  acc = 0;
  for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc > cut) { hi = i; break; } }
  const span = Math.max(1, hi - lo);

  const out = sctx.createImageData(w, h);
  const od = out.data;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const g = clamp(((G[i] - lo) / span) * 255, 0, 255) | 0;
    od[p] = od[p + 1] = od[p + 2] = g;
    od[p + 3] = 255;
  }
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  canvas.getContext('2d').putImageData(out, 0, 0);
  // 선 보정용 그레이스케일(스트레치 후)
  const grayOut = new Float32Array(n);
  for (let i = 0; i < n; i++) grayOut[i] = clamp(((G[i] - lo) / span) * 255, 0, 255);
  return { canvas: canvas, gray: grayOut, w: w, h: h, median: estimateMedian(grayOut) };
}

function estimateMedian(arr) {
  const step = Math.max(1, Math.floor(arr.length / 4096));
  const v = [];
  for (let i = 0; i < arr.length; i += step) v.push(arr[i]);
  v.sort(function (a, b) { return a - b; });
  return v[Math.floor(v.length / 2)] || 128;
}

/* ── 주름에 선 붙이기 (제한된 폭 안에서 가장 어두운 띠로) ────
   랜드마크로 잡은 기준점은 그대로 두고, 중간 제어점만
   ±R 픽셀 안에서 실제 주름 쪽으로 부드럽게 당긴다. */
function bandMin(gray, w, h, x, y) {
  const xi = Math.round(x), yi = Math.round(y);
  if (xi < 2 || yi < 2 || xi >= w - 2 || yi >= h - 2) return null;
  let m = 255;
  for (let dy = -1; dy <= 1; dy++) {
    const row = (yi + dy) * w;
    for (let dx = -1; dx <= 1; dx++) {
      const v = gray[row + xi + dx];
      if (v < m) m = v;
    }
  }
  return m;
}

function densify(pts, per) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    for (let t = 0; t < per; t++) {
      const k = t / per;
      out.push([pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k]);
    }
  }
  out.push(pts[pts.length - 1].slice());
  return out;
}

function decimate(pts, n) {
  if (pts.length <= n) return pts.map(function (p) { return [p[0], p[1]]; });
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push(pts[Math.round(i * (pts.length - 1) / (n - 1))].slice());
  }
  return out;
}

function refineLines(lines, gray, w, h, median) {
  const R = Math.max(6, Math.min(16, Math.round(Math.min(w, h) * 0.022)));
  const pen = median * 0.24;
  Object.keys(lines).forEach(function (key) {
    const base = lines[key];
    const dense = densify(base, 8);
    const snapped = dense.map(function (p, i) {
      if (i === 0 || i === dense.length - 1) return p.slice();
      const a = dense[Math.max(0, i - 2)], b = dense[Math.min(dense.length - 1, i + 2)];
      const tx = b[0] - a[0], ty = b[1] - a[1];
      const L = Math.hypot(tx, ty) || 1;
      const nx = -ty / L, ny = tx / L;
      let best = null, bestD = 0;
      for (let d = -R; d <= R; d++) {
        const v = bandMin(gray, w, h, p[0] + nx * d, p[1] + ny * d);
        if (v == null) continue;
        const score = v + pen * Math.abs(d) / R;
        if (best === null || score < best) { best = score; bestD = d; }
      }
      return [p[0] + nx * bestD * 0.7, p[1] + ny * bestD * 0.7];
    });
    // 이동한 점들을 부드럽게 (끝점은 고정)
    let cur = snapped;
    for (let it = 0; it < 4; it++) {
      cur = cur.map(function (p, i) {
        if (i === 0 || i === cur.length - 1) return p;
        return [0.25 * cur[i - 1][0] + 0.5 * p[0] + 0.25 * cur[i + 1][0],
                0.25 * cur[i - 1][1] + 0.5 * p[1] + 0.25 * cur[i + 1][1]];
      });
    }
    lines[key] = decimate(cur, 6).map(function (p) {
      return [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10];
    });
  });
  return lines;
}

/* ── 5대 손금선 (실제 랜드마크 기반) ───────────────────────── */
function buildLines(frame) {
  const AB = frame.AB;
  const A5 = AB[5], A9 = AB[9], A13 = AB[13], A17 = AB[17], A2 = AB[2], A0 = AB[0];
  const lifeStart = mid(A5, A2);          // 검지 뿌리–엄지 뿌리 중간
  const heartEnd = mid(A5, A9);

  const defs = {
    // 생명선: 엄지두덩을 감싸며 손목으로
    life: [lifeStart, [0.56, 0.56], [0.45, 0.36], [0.32, 0.17], [0.22, 0.02]],
    // 두뇌선: 생명선 시작 부근 → 손바닥 중앙 → 소지 뿌리 아래
    head: [[lifeStart[0] - 0.07, lifeStart[1] - 0.10], [0.34, 0.71], [0.06, 0.70], [A17[0] * 0.45, 0.62], [A17[0] - 0.06, A17[1] - 0.25]],
    // 감정선: 소지 아래 외곽 → 검지·중지 사이
    heart: [[A17[0] - 0.10, A17[1] - 0.18], [A17[0] * 0.62, A17[1] - 0.10], [0.02, 0.82], [heartEnd[0] * 0.7, heartEnd[1] - 0.10], [heartEnd[0], heartEnd[1] - 0.07]],
    // 운명선: 손목 중앙 → 중지 뿌리 아래
    fate: [[A0[0] + 0.02, -0.06], [A0[0], 0.24], [0.0, 0.55], [A9[0], A9[1] - 0.14]],
    // 재물선: 손바닥 중앙 → 약지 뿌리 아래
    wealth: [[A0[0] - 0.10, 0.28], [-0.17, 0.52], [-0.24, 0.74], [A13[0] - 0.02, A13[1] - 0.03]]
  };
  return defs;
}

/* ── 메인: 손바닥 인식 + 크롭 + 고대비 + 손금선 ───────────── */
/**
 * @param {string|HTMLImageElement} source  dataURL / URL / <img>
 * @returns {Promise<object>} 결과 객체
 */
export async function detect(source) {
  let img;
  try { img = await toImage(source); }
  catch (e) {
    return Object.assign({ ok: false, code: 'no_hand', imageError: true }, MESSAGES.no_hand);
  }
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const aspect = iw / ih;

  let landmarker;
  try { landmarker = await loadLandmarker(); }
  catch (e) {
    return Object.assign({ ok: false, code: 'vision_unavailable', error: String(e && e.message || e) }, MESSAGES.vision_unavailable);
  }

  let res = null;
  try { res = landmarker.detect(img); } catch (e) { res = null; }
  if (!res || !res.landmarks || !res.landmarks.length) {
    return Object.assign({ ok: false, code: 'no_hand' }, MESSAGES.no_hand);
  }

  const points = res.landmarks[0].map(p => ({ x: p.x, y: p.y, z: p.z }));
  const handed = ((res.handednesses || [])[0] || [])[0] || null;
  const verdict = evaluateLandmarks(points, aspect, handed ? handed.categoryName : null);
  const frame = verdict.frame;
  const box = cropBox(frame);
  const out = { ok: verdict.ok, code: verdict.code, quality: verdict.quality };
  Object.assign(out, MESSAGES[verdict.code] || {});
  out.handedness = handed ? handed.categoryName : null;
  out.handednessScore = handed ? handed.score : 0;

  // 크롭 + 고대비는 검증에 실패해도 미리보기용으로 만든다
  try {
    const cr = renderCrop(img, frame, box);
    out.crop = { w: cr.w, h: cr.h };
    out.cropDataUrl = cr.canvas.toDataURL('image/jpeg', 0.92);
    const hc = contrastCanvas(cr.canvas);
    out.contrastDataUrl = hc.canvas.toDataURL('image/jpeg', 0.92);

    const S = cr.w / ((box.aMax - box.aMin) * frame.palmW);
    const lines = buildLines(frame);
    out.lines = {};
    Object.keys(lines).forEach(function (key) {
      out.lines[key] = lines[key].map(function (ab) {
        const xy = projectCrop(ab, frame, box, S);
        return [Math.round(xy[0] * 10) / 10, Math.round(xy[1] * 10) / 10];
      });
    });
    // 랜드마크 기준선을 실제 주름 쪽으로 미세 보정
    try { refineLines(out.lines, hc.gray, hc.w, hc.h, hc.median); } catch (e) { /* 보정 실패는 무시 */ }
    out.tags = {};
    Object.keys(out.lines).forEach(function (key) {
      const pts = out.lines[key];
      out.tags[key] = pts[Math.floor((pts.length - 1) * 0.45)];
    });
    // 랜드마크도 크롭 좌표로 (디버그·디자인용)
    out.landmarks = frame.AB.map(function (ab) {
      const xy = projectCrop(ab, frame, box, S);
      return [Math.round(xy[0] * 10) / 10, Math.round(xy[1] * 10) / 10];
    });
  } catch (e) {
    out.cropError = String(e && e.message || e);
  }
  return out;
}

/* 데모/테스트에서 랜드마크만으로 기하 계산을 쓰고 싶을 때 */
export const _internal = { buildFrame: buildFrame, buildLines: buildLines, cropBox: cropBox };
