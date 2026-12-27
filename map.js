// map.js — tiny wall map with a dot for everyone here now
import { collection, doc, setDoc, deleteDoc, onSnapshot, serverTimestamp }
  from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js';

const BEAT = 30000, STALE = 75000, THROTTLE = 4000, SIZE = 96;

export function initMap({ db, state, wallSize, moveTo }) {
  const box = document.getElementById('miniMap');
  const canvas = box.querySelector('canvas');
  const strip = document.getElementById('compass');
  const sctx = strip.getContext('2d');
  strip.width = 320 * dpr; strip.height = 34 * dpr;
  sctx.scale(dpr, dpr);
  const NAMES = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  let heading = 0, last = null, lastScale = 0, view = null, dragging = false;

  // Compass shows the direction you are travelling across the wall (up = North)
  function compass() {
    const c = center();
    if (last && state.scale === lastScale) {
      const dx = c.x - last.x, dy = c.y - last.y;
      if (Math.hypot(dx, dy) * state.scale < 6) return;
      const target = Math.atan2(dx, -dy) * 180 / Math.PI;
      heading = (heading + (((target - heading + 540) % 360) - 180) * 0.35 + 360) % 360;
    }
    last = c; lastScale = state.scale;
    sctx.clearRect(0, 0, 320, 34);
    sctx.textAlign = 'center';
    for (let a = 0; a < 360; a += 15) {
      const x = 160 + (((a - heading + 540) % 360) - 180) * 2;
      if (x < 0 || x > 320) continue;
      const main = a % 45 === 0;
      sctx.globalAlpha = 1 - Math.abs(x - 160) / 200;
      sctx.fillStyle = '#E8E4DC';
      sctx.fillRect(x, 6, 1, main ? 8 : 5);
      if (main) {
        sctx.font = `${a % 90 ? 500 : 700} ${a % 90 ? 11 : 14}px Inter, sans-serif`;
        sctx.fillText(NAMES[a / 45], x, 29);
      }
    }
    sctx.globalAlpha = 1;
    sctx.fillStyle = '#FFD27A';
    sctx.beginPath(); sctx.moveTo(155, 0); sctx.lineTo(165, 0); sctx.lineTo(160, 7); sctx.fill();
  }
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  canvas.width = canvas.height = SIZE * dpr;
  ctx.scale(dpr, dpr);

  const col = collection(db, 'presence');
  const id = Math.random().toString(36).slice(2, 12);
  const me = doc(col, id);
  let others = [], offset = 0, sentAt = 0, lastSend = 0, timer = null, blocked = false;

  const center = () => ({
    x: (innerWidth / 2 - state.tx) / state.scale,
    y: (innerHeight / 2 - state.ty) / state.scale
  });
  const dot = (p, color, r) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc((p.x - view.x) * view.k, (p.y - view.y) * view.k, r, 0, Math.PI * 2);
    ctx.fill();
  };

  // Square area covering the wall plus every note and person, however far
  function bounds(points) {
    let x1 = 0, y1 = 0, x2 = wallSize, y2 = wallSize;
    points.forEach((p) => {
      x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y);
      x2 = Math.max(x2, p.x); y2 = Math.max(y2, p.y);
    });
    const size = Math.max(x2 - x1, y2 - y1) * 1.1;
    return { x: (x1 + x2 - size) / 2, y: (y1 + y2 - size) / 2, size, k: SIZE / size };
  }

  function draw() {
    const live = others.filter((p) => Date.now() + offset - p.t < STALE);
    // Hold the scale still while a finger is on the map
    if (!dragging) view = bounds([...state.notes.values(), ...live, center()]);
    const { x, y, k } = view;
    ctx.clearRect(0, 0, SIZE, SIZE);
    ctx.fillStyle = 'rgba(232,228,220,0.28)';
    state.notes.forEach((n) => ctx.fillRect((n.x - x) * k - 1.5, (n.y - y) * k - 1, 3, 2));
    ctx.strokeStyle = 'rgba(201,169,110,0.9)';
    ctx.strokeRect((-state.tx / state.scale - x) * k, (-state.ty / state.scale - y) * k,
      innerWidth / state.scale * k, innerHeight / state.scale * k);
    live.forEach((p) => dot(p, '#7FD18B', 2.5));
    dot(center(), '#FFD27A', 3.5);
    compass();
  }

  function send() {
    clearTimeout(timer);
    timer = null;
    if (document.hidden || blocked) return;
    lastSend = sentAt = Date.now();
    setDoc(me, { ...center(), t: serverTimestamp() }).catch((err) => {
      console.warn('Presence unavailable:', err);
      blocked = true;
      draw();
    });
  }

  onSnapshot(col, { includeMetadataChanges: true }, (snap) => {
    others = [];
    snap.forEach((d) => {
      const p = d.data();
      if (!p.t) return;
      if (d.id !== id) others.push({ x: p.x, y: p.y, t: p.t.toMillis() });
      else if (!d.metadata.hasPendingWrites) offset = p.t.toMillis() - sentAt; // fix clock skew
    });
    draw();
  }, (err) => { console.warn('Presence unavailable:', err); blocked = true; draw(); });

  const jump = (e) => {
    const r = canvas.getBoundingClientRect();
    const f = (v) => Math.max(0, Math.min(1, v));
    moveTo(view.x + f((e.clientX - r.left) / r.width) * view.size,
           view.y + f((e.clientY - r.top) / r.height) * view.size);
  };
  canvas.addEventListener('pointerdown', (e) => {
    dragging = true;
    canvas.setPointerCapture(e.pointerId);
    jump(e);
  });
  canvas.addEventListener('pointermove', (e) => { if (dragging) jump(e); });
  const stop = () => { dragging = false; draw(); };
  canvas.addEventListener('pointerup', stop);
  canvas.addEventListener('pointercancel', stop);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) deleteDoc(me).catch(() => {});
    else send();
  });
  addEventListener('pagehide', () => deleteDoc(me).catch(() => {}));
  setInterval(() => { send(); draw(); }, BEAT);
  send();

  return {
    update() {
      draw();
      if (!timer) timer = setTimeout(send, Math.max(0, THROTTLE - (Date.now() - lastSend)));
    }
  };
}
