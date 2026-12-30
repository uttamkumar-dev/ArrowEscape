const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");
let currentLevel = parseInt(localStorage.getItem("ae_snake_lvl") || "1", 10);
let hintsLeft = 1, erasersLeft = 1, rulersLeft = 1;
let state = null, hearts = 3, hintId = null, eraserMode = false, rulerActive = false;
let soundOn = true, vibOn = true, browsingWorld = Math.floor((currentLevel - 1) / 100);
let cam = { scale: 1, x: 0, y: 0 }, pointers = new Map(), lastPinchDist = 0, isDragging = false, dragMoved = false, lastPan = { x: 0, y: 0 };

const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
function sfx(freq, type = "sine", dur = 0.1) {
  if (!soundOn) return;
  if (audioCtx.state === "suspended") audioCtx.resume();
  const o = audioCtx.createOscillator(), g = audioCtx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, audioCtx.currentTime);
  g.gain.setValueAtTime(0.09, audioCtx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
  o.connect(g); g.connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + dur);
}
function resizeCanvas() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
window.addEventListener("resize", () => { resizeCanvas(); draw(); });

function getLayout() {
  const side = Math.min(canvas.width - 20, canvas.height - 200);
  const offX = (canvas.width - side) / 2;
  const offY = (canvas.height - side) / 2 + 8;
  return { offX, offY, cell: side / state.size };
}

function loadLevel(lvl) {
  currentLevel = lvl; localStorage.setItem("ae_snake_lvl", currentLevel);
  const data = generateSnakePuzzle(lvl);
  hearts = 3; hintsLeft = 1; erasersLeft = 1; rulersLeft = 1;
  hintId = null; eraserMode = false; rulerActive = false; cam = { scale: 1, x: 0, y: 0 };
  document.getElementById("modeBanner").classList.add("hidden");
  document.getElementById("eraserBtn").classList.remove("active");
  document.getElementById("rulerBtn").classList.remove("active");
  state = { ...data, arrows: data.arrows.map(a => ({ ...a, flying: false, slitherDist: 0, track: null, blockedDot: null, permanentlyRed: false })) };
  document.getElementById("levelLabel").textContent = "Level " + lvl;
  const diffEl = document.getElementById("diffTag");
  diffEl.textContent = state.tier; diffEl.className = "pill diff " + state.tier.toLowerCase().replace(" ", "");
  updateHUD(); resizeCanvas(); draw();
}

function updateHUD() {
  const active = state.arrows.filter(a => !a.flying).length;
  document.getElementById("arrowCountPill").textContent = "↗ " + active;
  document.getElementById("heartsBox").textContent = "❤️".repeat(hearts) + "🤍".repeat(3 - hearts);
  document.getElementById("hintBadge").textContent = hintsLeft > 0 ? hintsLeft : "Ad";
  document.getElementById("hintBadge").className = "badge " + (hintsLeft > 0 ? "blue" : "green");
  document.getElementById("eraserBadge").textContent = erasersLeft > 0 ? erasersLeft : "Ad";
  document.getElementById("eraserBadge").className = "badge " + (erasersLeft > 0 ? "blue" : "green");
  document.getElementById("rulerBadge").textContent = rulersLeft > 0 ? rulersLeft : "Ad";
  document.getElementById("rulerBadge").className = "badge " + (rulersLeft > 0 ? "blue" : "green");
}
function getOccupiedGrid() {
  const occ = Array.from({ length: state.size }, () => Array(state.size).fill(null));
  (state.walls || []).forEach(w => { occ[w.r][w.c] = "WALL"; });
  state.arrows.forEach(a => { if (!a.flying) a.path.forEach(p => { occ[p.r][p.c] = a.id; }); });
  return occ;
}
function refreshBlockedStates() {
  const occ = getOccupiedGrid();
  state.arrows.forEach(a => {
    if (!a.flying && a.permanentlyRed) {
      const b = getBlockedCell(occ, state.size, a.path[0], a.dir);
      if (!b) { a.permanentlyRed = false; a.blockedDot = null; } else { a.blockedDot = b; }
    }
  });
}
function buildSlitherTrack(a) {
  const d = DIRS[a.dir], rev = [...a.path].reverse(), head = a.path[0];
  for (let s = 1; s <= state.size + a.path.length + 5; s++) rev.push({ r: head.r + d.dr * s, c: head.c + d.dc * s });
  return rev;
}
function checkWin() {
  if (state.arrows.length === 0) {
    sfx(760, "sine", 0.25);
    maybeShowInterstitial(); showModal("Level " + currentLevel + " Cleared!", "Every arrow escaped!", "Next Level ➔", () => loadLevel(currentLevel + 1));
  }
}
function processTap(clientX, clientY) {
  const rect = canvas.getBoundingClientRect(), cx = canvas.width / 2, cy = canvas.height / 2;
  const sx = (clientX - rect.left - cx - cam.x) / cam.scale + cx;
  const sy = (clientY - rect.top - cy - cam.y) / cam.scale + cy;
  const { offX, offY, cell } = getLayout();
  const c = Math.floor((sx - offX) / cell), r = Math.floor((sy - offY) / cell);
  if (r < 0 || r >= state.size || c < 0 || c >= state.size) return;
  const tapped = state.arrows.find(a => !a.flying && a.path.some(p => p.r === r && p.c === c));
  if (!tapped) return;
  if (eraserMode) {
    state.arrows = state.arrows.filter(a => a.id !== tapped.id); eraserMode = false;
    document.getElementById("eraserBtn").classList.remove("active"); document.getElementById("modeBanner").classList.add("hidden");
    refreshBlockedStates(); sfx(640, "sine", 0.15); updateHUD(); checkWin(); return;
  }
  const occ = getOccupiedGrid(), blocker = getBlockedCell(occ, state.size, tapped.path[0], tapped.dir);
  if (!blocker) {
    tapped.flying = true; tapped.slitherDist = 0; tapped.track = buildSlitherTrack(tapped);
    tapped.blockedDot = null; tapped.permanentlyRed = false; hintId = null;
    refreshBlockedStates(); sfx(560, "triangle", 0.12); updateHUD();
  } else {
    if (!tapped.permanentlyRed) { tapped.permanentlyRed = true; hearts = Math.max(0, hearts - 1); }
    tapped.blockedDot = blocker; sfx(160, "sawtooth", 0.18);
    if (vibOn && navigator.vibrate) navigator.vibrate(60); updateHUD();
    if (hearts === 0) setTimeout(() => showModal("Out of Hearts!", "Retry this puzzle to find the right order.", "Try Again", () => loadLevel(currentLevel)), 250);
  }
}
canvas.addEventListener("pointerdown", e => {
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) { isDragging = true; dragMoved = false; lastPan = { x: e.clientX, y: e.clientY }; }
  else if (pointers.size === 2) { const pts = [...pointers.values()]; lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y); }
});
canvas.addEventListener("pointermove", e => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) {
    const pts = [...pointers.values()], dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    if (lastPinchDist > 0) cam.scale = Math.max(0.45, Math.min(6.0, cam.scale * (dist / lastPinchDist)));
    lastPinchDist = dist; dragMoved = true;
  } else if (pointers.size === 1 && isDragging) {
    const dx = e.clientX - lastPan.x, dy = e.clientY - lastPan.y;
    if (Math.hypot(dx, dy) > 5) dragMoved = true;
    if (dragMoved) { cam.x += dx; cam.y += dy; lastPan = { x: e.clientX, y: e.clientY }; }
  }
});
canvas.addEventListener("pointerup", e => {
  if (pointers.size === 1 && !dragMoved) processTap(e.clientX, e.clientY);
  pointers.delete(e.pointerId); if (pointers.size < 2) lastPinchDist = 0; if (pointers.size === 0) isDragging = false;
});
function showModal(title, sub, btnText, cb) {
  document.getElementById("endTitle").textContent = title; document.getElementById("endSub").textContent = sub;
  const btn = document.getElementById("endActionBtn"); btn.textContent = btnText;
  btn.onclick = () => { document.getElementById("endModal").classList.add("hidden"); cb(); };
  document.getElementById("endModal").classList.remove("hidden");
}
function getPointOnTrack(track, dist, offX, offY, cell) {
  const maxIdx = track.length - 1, clamped = Math.max(0, Math.min(dist, maxIdx));
  const idx = Math.floor(clamped), frac = clamped - idx, p1 = track[idx], p2 = track[Math.min(idx + 1, maxIdx)];
  return { x: offX + (p1.c + (p2.c - p1.c) * frac) * cell + cell / 2, y: offY + (p1.r + (p2.r - p1.r) * frac) * cell + cell / 2 };
}
function drawSnakeArrow(a, offX, offY, cell) {
  let color = a.permanentlyRed ? "#ef4444" : (hintId === a.id ? "#2563eb" : "#141e30");
  if (!a.flying && (a.blockedDot || rulerActive)) {
    const head = a.path[0], d = DIRS[a.dir];
    const hx = offX + head.c * cell + cell / 2, hy = offY + head.r * cell + cell / 2;
    const occ = getOccupiedGrid(), hit = a.blockedDot || getBlockedCell(occ, state.size, head, a.dir);
    const tx = hit ? (offX + hit.c * cell + cell / 2) : (hx + d.dc * canvas.width * 2);
    const ty = hit ? (offY + hit.r * cell + cell / 2) : (hy + d.dr * canvas.height * 2);
    ctx.save(); ctx.strokeStyle = a.blockedDot ? "rgba(239,68,68,0.85)" : (hit ? "rgba(245,158,11,0.75)" : "rgba(16,185,129,0.85)");
    ctx.lineWidth = 1.6; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(tx, ty); ctx.stroke();
    if (hit) { ctx.fillStyle = ctx.strokeStyle; ctx.beginPath(); ctx.arc(tx, ty, 2.8, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }
  ctx.save(); ctx.strokeStyle = color; ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1.4, cell * 0.085); ctx.lineCap = "butt"; ctx.lineJoin = "miter";
  let pts = [];
  if (!a.flying) { for (let i = a.path.length - 1; i >= 0; i--) pts.push({ x: offX + a.path[i].c * cell + cell / 2, y: offY + a.path[i].r * cell + cell / 2 }); }
  else {
    const bodyLen = a.path.length - 1, startD = a.slitherDist, endD = startD + bodyLen;
    pts.push(getPointOnTrack(a.track, startD, offX, offY, cell));
    for (let k = Math.floor(startD) + 1; k <= Math.floor(endD); k++) pts.push(getPointOnTrack(a.track, k, offX, offY, cell));
    pts.push(getPointOnTrack(a.track, endD, offX, offY, cell));
  }
  ctx.beginPath(); pts.forEach((p, idx) => idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)); ctx.stroke();
  const headPt = pts[pts.length - 1], angle = Math.atan2(DIRS[a.dir].dr, DIRS[a.dir].dc), hs = Math.max(4.5, cell * 0.24);
  ctx.translate(headPt.x, headPt.y); ctx.rotate(angle);
  ctx.beginPath(); ctx.moveTo(hs * 0.75, 0); ctx.lineTo(-hs * 0.55, -hs * 0.48); ctx.lineTo(-hs * 0.55, hs * 0.48); ctx.closePath(); ctx.fill(); ctx.restore();
}
function draw() {
  if (!state) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  const cx = canvas.width / 2, cy = canvas.height / 2;
  ctx.translate(cx + cam.x, cy + cam.y); ctx.scale(cam.scale, cam.scale); ctx.translate(-cx, -cy);
  const { offX, offY, cell } = getLayout();
  if (rulerActive) {
    ctx.save(); ctx.strokeStyle = "rgba(148,163,184,0.25)"; ctx.lineWidth = 1;
    for (let i = 0; i <= state.size; i++) {
      ctx.beginPath(); ctx.moveTo(offX + i * cell, -canvas.height * 2); ctx.lineTo(offX + i * cell, canvas.height * 3); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-canvas.width * 2, offY + i * cell); ctx.lineTo(canvas.width * 3, offY + i * cell); ctx.stroke();
    }
    ctx.restore();
  }
  (state.walls || []).forEach(w => { ctx.fillStyle = "#64748b"; ctx.beginPath(); ctx.roundRect(offX + w.c * cell + 2, offY + w.r * cell + 2, cell - 4, cell - 4, 3); ctx.fill(); });
  for (let i = state.arrows.length - 1; i >= 0; i--) {
    const a = state.arrows[i];
    if (a.flying) { a.slitherDist += 0.36; if (a.slitherDist > a.track.length - a.path.length + 1) { state.arrows.splice(i, 1); checkWin(); continue; } }
    drawSnakeArrow(a, offX, offY, cell);
  }
  ctx.restore();
}
setInterval(() => { if (state) draw(); }, 25);

function renderWorldLevels() {
  const startLvl = browsingWorld * 100 + 1;
  document.getElementById("worldTitleHeader").textContent = "World " + (browsingWorld + 1) + " (" + startLvl + "–" + (startLvl + 99) + ")";
  const grid = document.getElementById("levelGrid"); grid.innerHTML = "";
  for (let i = 0; i < 100; i++) {
    const lvlNum = startLvl + i, btn = document.createElement("button"); btn.textContent = lvlNum;
    Object.assign(btn.style, { padding: "10px 4px", borderRadius: "10px", border: "none", fontWeight: "700", background: lvlNum === currentLevel ? "#3b82f6" : "#ffffff", color: lvlNum === currentLevel ? "#ffffff" : "#0f172a" });
    btn.onclick = () => { document.getElementById("levelsModal").classList.add("hidden"); loadLevel(lvlNum); };
    grid.appendChild(btn);
  }
}
document.getElementById("levelsBtn").onclick = () => { browsingWorld = Math.floor((currentLevel - 1) / 100); renderWorldLevels(); document.getElementById("levelsModal").classList.remove("hidden"); };
document.getElementById("closeLevels").onclick = () => document.getElementById("levelsModal").classList.add("hidden");
document.getElementById("prevWorldBtn").onclick = () => { if (browsingWorld > 0) { browsingWorld--; renderWorldLevels(); } };
document.getElementById("nextWorldBtn").onclick = () => { if (browsingWorld < 99) { browsingWorld++; renderWorldLevels(); } };
document.getElementById("hintBtn").onclick = () => {
  const occ = getOccupiedGrid(), valid = state.arrows.find(a => !a.flying && isHeadClear(occ, state.size, a.path[0], a.dir));
  if (!valid) return;
  if (hintsLeft > 0) { hintsLeft--; hintId = valid.id; sfx(680, "sine", 0.14); updateHUD(); }

  else { showRewardedAd(() => { hintId = valid.id; sfx(680, "sine", 0.14); updateHUD(); }); }
};
document.getElementById("eraserBtn").onclick = () => {
  if (eraserMode) { eraserMode = false; document.getElementById("eraserBtn").classList.remove("active"); document.getElementById("modeBanner").classList.add("hidden"); return; }
  if (erasersLeft > 0) { erasersLeft--; updateHUD(); } else { showRewardedAd(() => { eraserMode = true; document.getElementById("eraserBtn").classList.add("active"); document.getElementById("modeBanner").classList.remove("hidden"); sfx(500, "sine", 0.08); }); return; }
  eraserMode = true; document.getElementById("eraserBtn").classList.add("active"); document.getElementById("modeBanner").classList.remove("hidden"); sfx(500, "sine", 0.08);
};
document.getElementById("rulerBtn").onclick = () => {
  if (rulerActive) { rulerActive = false; document.getElementById("rulerBtn").classList.remove("active"); return; }
  if (rulersLeft > 0) { rulersLeft--; rulerActive = true; document.getElementById("rulerBtn").classList.add("active"); sfx(620, "sine", 0.1); updateHUD(); }
  else { showRewardedAd(() => { rulerActive = true; document.getElementById("rulerBtn").classList.add("active"); sfx(620, "sine", 0.1); updateHUD(); }); }
};
document.getElementById("restartBtn").onclick = () => loadLevel(currentLevel);
document.getElementById("settingsBtn").onclick = () => document.getElementById("optionsModal").classList.remove("hidden");
document.getElementById("closeOptions").onclick = () => document.getElementById("optionsModal").classList.add("hidden");
document.getElementById("resetZoomBtn").onclick = () => { cam = { scale: 1, x: 0, y: 0 }; document.getElementById("optionsModal").classList.add("hidden"); };
document.getElementById("optSound").onchange = e => soundOn = e.target.checked;
document.getElementById("optVib").onchange = e => vibOn = e.target.checked;
document.getElementById("howToPlayRow").onclick = () => { const b = document.getElementById("infoBox"); b.textContent = "Pinch with 2 fingers to Zoom In or Zoom Out. Tap an arrow with a clear path to slither it off the board!"; b.classList.remove("hidden"); };
document.getElementById("aboutRow").onclick = () => { const b = document.getElementById("infoBox"); b.textContent = "Arrow Escape v1.0 — 100 Worlds & 10,000 Levels by THE LAST SOVEREIGN STUDIO."; b.classList.remove("hidden"); };
loadLevel(currentLevel);

document.getElementById("homeLvlNum").textContent = currentLevel;
document.getElementById("playHomeBtn").onclick = () => {
  document.getElementById("homeScreen").classList.add("hidden");
  loadLevel(currentLevel);
};
document.getElementById("worldsHomeBtn").onclick = () => {
  document.getElementById("homeScreen").classList.add("hidden");
  browsingWorld = Math.floor((currentLevel - 1) / 100);
  renderWorldLevels();
  document.getElementById("levelsModal").classList.remove("hidden");
};
