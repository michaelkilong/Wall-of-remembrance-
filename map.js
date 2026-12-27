// map.js — tiny wall map with a dot for everyone here now
import { collection, doc, setDoc, deleteDoc, onSnapshot, serverTimestamp }
  from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js';

const BEAT = 30000, STALE = 75000, THROTTLE = 4000, SIZE = 96;

export function initMap({ db, state, wallSize, moveTo }) {
  const box = document.getElementById('miniMap');
  const canvas = box.querySelector('canvas');
  const label = box.querySelector('span');
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  canvas.width = canvas.height = SIZE * dpr;
  ctx.scale(dpr, dpr);

  const col = collection(db, 'presence');
  const id = Math.random().toString(36).slice(2, 12);
  const me = doc(col, id);
  let others = [], offset = 0, sentAt = 0, lastSend = 0, timer = null, blocked = false;

  const toMap = (v) => Math.max(3, Math.min(SIZE - 3, v / wallSize * SIZE));
  const center = () => ({
    x: (innerWidth / 2 - state.tx) / state.scale,
    y: (innerHeight / 2 - state.ty) / state.scale
  });
  const dot = (p, color, r) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(toMap(p.x), toMap(p.y), r, 0, Math.PI * 2);
    ctx.fill();
  };

  function draw() {
    const k = SIZE / wallSize;
    ctx.clearRect(0, 0, SIZE, SIZE);
    ctx.fillStyle = 'rgba(232,228,220,0.28)';
    state.notes.forEach((n) => ctx.fillRect(n.x * k - 1.5, n.y * k - 1, 3, 2));
    ctx.strokeStyle = 'rgba(201,169,110,0.9)';
    ctx.strokeRect(-state.tx / state.scale * k, -state.ty / state.scale * k,
      innerWidth / state.scale * k, innerHeight / state.scale * k);
    const live = others.filter((p) => Date.now() + offset - p.t < STALE);
    live.forEach((p) => dot(p, '#7FD18B', 2.5));
    dot(center(), '#FFD27A', 3.5);
    label.textContent = blocked ? 'Map' : `${live.length + 1} here`;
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

  canvas.addEventListener('click', (e) => {
    const r = canvas.getBoundingClientRect();
    moveTo((e.clientX - r.left) / r.width * wallSize, (e.clientY - r.top) / r.height * wallSize);
  });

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
