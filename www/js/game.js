(() => {
  const MAX_LEVELS = 2000;
  const DIRS = [{ name:'UP', dx:0, dy:-1 }, { name:'DOWN', dx:0, dy:1 }, { name:'LEFT', dx:-1, dy:0 }, { name:'RIGHT', dx:1, dy:0 }];
  let unlockedLevel = parseInt(localStorage.getItem('ap_unlocked') || '1', 10);
  let currentLevel = parseInt(localStorage.getItem('ap_current') || '1', 10);
  let coins = parseInt(localStorage.getItem('ap_coins') || '0', 10);
  let activeSkin = localStorage.getItem('ap_skin') || 'classic';
  let ownedSkins = JSON.parse(localStorage.getItem('ap_owned_skins') || '["classic"]');
  let soundOn = localStorage.getItem('ap_sound') !== '0';
  let vibOn = localStorage.getItem('ap_vib') !== '0';

  let gridW = 7, gridH = 8, validMask = [], arrows = [], lives = 3;
  let boosters = { hint: 1, eraser: 1, scale: 1 };
  let hintArrowId = null, eraserActive = false, scaleActive = false, levelsClearedSession = 0, levelWon = false;
  let cam = { scale: 1, x: 0, y: 0 }, pointers = new Map(), lastPinchDist = null, dragMoved = false, downPos = { x: 0, y: 0 };
  let floaters = [];

  const SKINS = [
    { id:'classic', name:'Classic Navy (Light)', bg:'#ffffff', dot:'#cbd5e1', arrow:'#0a194e', cost:0 },
    { id:'neon', name:'Cyber Dark Neon', bg:'#0f172a', dot:'#334155', arrow:'#38bdf8', cost:100 },
    { id:'emerald', name:'Mint Emerald', bg:'#ecfdf5', dot:'#a7f3d0', arrow:'#047857', cost:150 },
    { id:'royal', name:'Royal Gold Dark', bg:'#18181b', dot:'#3f3f46', arrow:'#facc15', cost:250 }
  ];
  const getSkin = () => SKINS.find(s => s.id === activeSkin) || SKINS[0];
  const canvas = document.getElementById('gameCanvas'), ctx = canvas.getContext('2d'), wrap = document.getElementById('boardWrap');

  let audioCtx = null;
  function playTone(type) {
    if (!soundOn) return;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioCtx.createOscillator(), gain = audioCtx.createGain(), now = audioCtx.currentTime;
      osc.connect(gain); gain.connect(audioCtx.destination);
      if (type === 'whoosh') { osc.type = 'sine'; osc.frequency.setValueAtTime(340, now); osc.frequency.exponentialRampToValueAtTime(820, now + 0.14); gain.gain.setValueAtTime(0.15, now); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15); osc.start(now); osc.stop(now + 0.15); }
      else if (type === 'error') { osc.type = 'sawtooth'; osc.frequency.setValueAtTime(160, now); osc.frequency.linearRampToValueAtTime(110, now + 0.18); gain.gain.setValueAtTime(0.16, now); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19); osc.start(now); osc.stop(now + 0.19); }
      else if (type === 'win') { osc.type = 'triangle'; osc.frequency.setValueAtTime(523, now); osc.frequency.setValueAtTime(659, now + 0.1); osc.frequency.setValueAtTime(784, now + 0.2); gain.gain.setValueAtTime(0.18, now); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4); osc.start(now); osc.stop(now + 0.4); }
    } catch (e) {}
  }
  const vibrate = (ms) => { if (vibOn && navigator.vibrate) navigator.vibrate(ms); };

  function mulberry32(a) {
    return function() { let t = a += 0x6D2B79F5; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }

  // 99% Brain-Hard Progressive Difficulty Scaling
  function getLevelConfig(lvl) {
    if (lvl === 1) return { w: 6, h: 7, minLen: 3, maxLen: 6, shape: 'RECT', diff: 'Hard', multiColor: false };
    if (lvl <= 5) return { w: 7, h: 8, minLen: 3, maxLen: 8, shape: 'RECT', diff: 'Hard', multiColor: lvl === 5 };
    if (lvl <= 25) return { w: 9, h: 10, minLen: 4, maxLen: 10, shape: lvl % 4 === 0 ? 'DIAMOND' : 'RECT', diff: 'Expert', multiColor: lvl % 6 === 0 };
    if (lvl <= 100) return { w: 10, h: 12, minLen: 4, maxLen: 13, shape: ['RECT', 'HEART', 'FRAME', 'CROSS'][lvl % 4], diff: 'Master', multiColor: lvl % 5 === 0 };
    return { w: 12, h: 14, minLen: 5, maxLen: 16, shape: ['RECT', 'HEART', 'DIAMOND', 'FRAME', 'CROSS'][lvl % 5], diff: 'IQ 99%', multiColor: lvl % 4 === 0 };
  }

  function buildShapeMask(w, h, shape) {
    const mask = Array.from({ length: h }, () => Array(w).fill(true)), cx = (w - 1) / 2, cy = (h - 1) / 2;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (shape === 'DIAMOND') mask[y][x] = (Math.abs(x - cx) / (w / 2) + Math.abs(y - cy) / (h / 2)) <= 1.05;
      else if (shape === 'CROSS') mask[y][x] = (Math.abs(x - cx) <= w * 0.24) || (Math.abs(y - cy) <= h * 0.24);
      else if (shape === 'FRAME') mask[y][x] = !(Math.abs(x - cx) < w * 0.22 && Math.abs(y - cy) < h * 0.22);
      else if (shape === 'HEART') { const nx = (x - cx) / (w * 0.48), ny = -(y - cy) / (h * 0.45) + 0.15; mask[y][x] = (Math.pow(nx * nx + ny * ny - 1, 3) - nx * nx * Math.pow(ny, 3)) <= 0.12; }
    }
    return mask;
  }

  // Ultra-Dense Zigzag & Interlocking Reverse-Solvable Generator
  function generateLevel(lvl) {
    const cfg = getLevelConfig(lvl); gridW = cfg.w; gridH = cfg.h; validMask = buildShapeMask(gridW, gridH, cfg.shape);
    const rng = mulberry32(lvl * 9973 + 4219), occupied = Array.from({ length: gridH }, () => Array(gridW).fill(null)), generated = [];
    const palette = ['#0a194e', '#e11d48', '#d97706', '#059669', '#2563eb'], candidates = [];
    for (let y = 0; y < gridH; y++) for (let x = 0; x < gridW; x++) if (validMask[y][x]) candidates.push({ x, y });

    let attempts = 0, idCounter = 1;
    while (attempts < 3500) {
      attempts++;
      const start = candidates[Math.floor(rng() * candidates.length)];
      if (occupied[start.y][start.x] !== null) continue;

      // Prefer directions that look clear now, prioritizing inward/tricky exit rays
      let chosenDir = null;
      const shuffledDirs = [...DIRS].sort(() => rng() - 0.5);
      for (const d of shuffledDirs) {
        let rx = start.x + d.dx, ry = start.y + d.dy, clear = true, rayDist = 0;
        while (rx >= 0 && rx < gridW && ry >= 0 && ry < gridH) {
          if (occupied[ry][rx] !== null) { clear = false; break; }
          rx += d.dx; ry += d.dy; rayDist++;
        }
        if (clear && (rayDist >= 1 || rng() < 0.35)) { chosenDir = d; break; }
      }
      if (!chosenDir) continue;

      const targetLen = cfg.minLen + Math.floor(rng() * (cfg.maxLen - cfg.minLen + 1));
      const cells = [{ x: start.x, y: start.y }], tempSet = new Set([`${start.x},${start.y}`]);
      let bx = start.x - chosenDir.dx, by = start.y - chosenDir.dy;
      if (bx < 0 || bx >= gridW || by < 0 || by >= gridH || !validMask[by][bx] || occupied[by][bx] !== null) continue;
      cells.push({ x: bx, y: by }); tempSet.add(`${bx},${by}`);

      let lastDir = { dx: -chosenDir.dx, dy: -chosenDir.dy };
      while (cells.length < targetLen) {
        const tail = cells[cells.length - 1];
        // Bias 75% toward turning (L/U/spiral bends) to create heavy brain-twisting tangles!
        const turns = DIRS.filter(nd => !(nd.dx === lastDir.dx && nd.dy === lastDir.dy) && !(nd.dx === -lastDir.dx && nd.dy === -lastDir.dy)).sort(() => rng() - 0.5);
        const ordered = rng() < 0.75 ? [...turns, lastDir] : [lastDir, ...turns];
        let grew = false;
        for (const nd of ordered) {
          const nx = tail.x + nd.dx, ny = tail.y + nd.dy;
          if (nx >= 0 && nx < gridW && ny >= 0 && ny < gridH && validMask[ny][nx] && occupied[ny][nx] === null && !tempSet.has(`${nx},${ny}`)) {
            cells.push({ x: nx, y: ny }); tempSet.add(`${nx},${ny}`); lastDir = nd; grew = true; break;
          }
        }
        if (!grew) break;
      }

      const id = idCounter++;
      for (const c of cells) occupied[c.y][c.x] = id;
      generated.push({ id, cells, dir: chosenDir, color: cfg.multiColor ? palette[id % palette.length] : '#0a194e', flying: false, snakeProg: 0, shake: 0 });
    }
    arrows = generated; document.getElementById('diffBadge').textContent = cfg.diff;
  }
  function isArrowFree(arrow) {
    const head = arrow.cells[0]; let rx = head.x + arrow.dir.dx, ry = head.y + arrow.dir.dy;
    while (rx >= 0 && rx < gridW && ry >= 0 && ry < gridH) {
      for (const o of arrows) { if (o.id !== arrow.id && !o.flying && o.cells.some(c => c.x === rx && c.y === ry)) return false; }
      rx += arrow.dir.dx; ry += arrow.dir.dy;
    }
    return true;
  }

  function loadLevel(lvl) {
    currentLevel = Math.max(1, Math.min(MAX_LEVELS, lvl)); localStorage.setItem('ap_current', currentLevel);
    lives = 3; boosters = { hint: 1, eraser: 1, scale: 1 }; hintArrowId = null; eraserActive = false; scaleActive = false; levelWon = false; cam = { scale: 1, x: 0, y: 0 };
    generateLevel(currentLevel); updateHUD();
  }

  function updateHUD() {
    document.getElementById('levelTitle').innerHTML = `Level ${currentLevel} <span style="font-size:13px;color:#007aff;">&#9662;</span>`;
    document.getElementById('arrowCount').textContent = arrows.filter(a => !a.flying).length;
    const cc = document.getElementById('coinCount'); if (cc) cc.textContent = coins;
    document.querySelectorAll('#heartsBox .heart').forEach((el, i) => el.classList.toggle('lost', i >= lives));
    [['badgeHint', boosters.hint], ['badgeEraser', boosters.eraser], ['badgeScale', boosters.scale]].forEach(([id, v]) => {
      const el = document.getElementById(id); el.textContent = v > 0 ? v : 'Ad'; el.classList.toggle('ad', v === 0);
    });
    document.getElementById('btnEraser').classList.toggle('active', eraserActive);
    document.getElementById('btnScale').classList.toggle('active', scaleActive);
    document.getElementById('eraserBanner').classList.toggle('hidden', !eraserActive);
  }

  function getMetrics() {
    const r = wrap.getBoundingClientRect(), cell = Math.min((r.width - 48) / gridW, (r.height - 48) / gridH, 40);
    return { width: r.width, height: r.height, cell, startX: (r.width - cell * gridW) / 2, startY: (r.height - cell * gridH) / 2 };
  }

  function screenToGrid(sx, sy) {
    const m = getMetrics(), cx = m.width / 2, cy = m.height / 2;
    return { gx: Math.floor(((sx - cx - cam.x) / cam.scale + cx - m.startX) / m.cell), gy: Math.floor(((sy - cy - cam.y) / cam.scale + cy - m.startY) / m.cell) };
  }

  function getSnakePoints(a, m) {
    const pts = [];
    for (let k = a.cells.length - 1; k >= 0; k--) pts.push({ x: m.startX + (a.cells[k].x + 0.5) * m.cell, y: m.startY + (a.cells[k].y + 0.5) * m.cell });
    const headPt = pts[pts.length - 1], exitDist = Math.max(m.width, m.height) * 1.4;
    pts.push({ x: headPt.x + a.dir.dx * exitDist, y: headPt.y + a.dir.dy * exitDist });
    const bodyLen = (a.cells.length - 1) * m.cell, startDist = a.snakeProg * m.cell, endDist = startDist + bodyLen;
    if (startDist >= bodyLen + exitDist) return null;
    const out = []; let acc = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const p1 = pts[i], p2 = pts[i + 1], segLen = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      if (segLen < 0.001) continue;
      const segStart = acc, segEnd = acc + segLen;
      if (segEnd >= startDist && segStart <= endDist) {
        const t1 = Math.max(0, (startDist - segStart) / segLen), t2 = Math.min(1, (endDist - segStart) / segLen);
        if (out.length === 0) out.push({ x: p1.x + (p2.x - p1.x) * t1, y: p1.y + (p2.y - p1.y) * t1 });
        out.push({ x: p1.x + (p2.x - p1.x) * t2, y: p1.y + (p2.y - p1.y) * t2 });
      }
      acc = segEnd;
    }
    return out.length >= 2 ? out : null;
  }

  function render() {
    const dpr = window.devicePixelRatio || 1, r = wrap.getBoundingClientRect();
    if (canvas.width !== Math.floor(r.width * dpr) || canvas.height !== Math.floor(r.height * dpr)) { canvas.width = Math.floor(r.width * dpr); canvas.height = Math.floor(r.height * dpr); }
    ctx.save(); ctx.scale(dpr, dpr); ctx.clearRect(0, 0, r.width, r.height);
    const m = getMetrics(), sk = getSkin();
    document.body.style.background = sk.bg;

    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, m.width, m.height); ctx.clip();
    ctx.translate(m.width / 2 + cam.x, m.height / 2 + cam.y); ctx.scale(cam.scale, cam.scale); ctx.translate(-m.width / 2, -m.height / 2);

    ctx.fillStyle = sk.dot;
    for (let y = 0; y < gridH; y++) for (let x = 0; x < gridW; x++) {
      if (!validMask[y][x]) continue;
      ctx.beginPath(); ctx.arc(m.startX + (x + 0.5) * m.cell, m.startY + (y + 0.5) * m.cell, Math.max(1.5, m.cell * 0.055), 0, Math.PI * 2); ctx.fill();
    }

    if (scaleActive) {
      ctx.save(); ctx.setLineDash([4, 4]); ctx.lineWidth = 1.5;
      for (const a of arrows) {
        if (a.flying) continue;
        const h = a.cells[0], hx = m.startX + (h.x + 0.5) * m.cell, hy = m.startY + (h.y + 0.5) * m.cell;
        ctx.strokeStyle = isArrowFree(a) ? 'rgba(52,199,89,0.65)' : 'rgba(255,59,48,0.4)';
        ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx + a.dir.dx * m.cell * 16, hy + a.dir.dy * m.cell * 16); ctx.stroke();
      }
      ctx.restore();
    }

    const alive = [];
    for (const a of arrows) {
      if (a.flying) a.snakeProg += 0.24;
      const pts = getSnakePoints(a, m);
      if (!pts) continue;
      alive.push(a);

      if (a.shake > 0) a.shake *= 0.82;
      const shakeX = a.shake > 0.2 ? Math.sin(a.shake * 25) * 5 : 0, isHint = a.id === hintArrowId;
      const baseCol = sk.id !== 'classic' ? sk.arrow : a.color;
      const col = isHint ? '#10b981' : (a.shake > 0.5 ? '#ff3b30' : baseCol);
      ctx.save(); ctx.translate(shakeX, 0);
      ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = Math.max(2.6, m.cell * 0.13); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      if (isHint) { ctx.shadowColor = 'rgba(16,185,129,0.6)'; ctx.shadowBlur = 10; }

      ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
      for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k].x, pts[k].y);
      ctx.stroke();

      const tip = pts[pts.length - 1]; let prev = pts[pts.length - 2];
      for (let j = pts.length - 2; j >= 0; j--) { if (Math.hypot(tip.x - pts[j].x, tip.y - pts[j].y) > 2) { prev = pts[j]; break; } }
      const ang = Math.atan2(tip.y - prev.y, tip.x - prev.x), hs = Math.max(7, m.cell * 0.28);
      const hx = tip.x + Math.cos(ang) * (hs * 0.35), hy = tip.y + Math.sin(ang) * (hs * 0.35);
      ctx.save(); ctx.translate(hx, hy); ctx.rotate(ang);
      ctx.beginPath(); ctx.moveTo(hs * 0.6, 0); ctx.lineTo(-hs * 0.6, -hs * 0.55); ctx.lineTo(-hs * 0.6, hs * 0.55); ctx.closePath(); ctx.fill();
      ctx.restore(); ctx.restore();
    }
    arrows = alive; ctx.restore();

    for (let i = floaters.length - 1; i >= 0; i--) {
      const fl = floaters[i]; fl.y -= 1.1; fl.alpha -= 0.022;
      if (fl.alpha <= 0) { floaters.splice(i, 1); continue; }
      ctx.save(); ctx.globalAlpha = fl.alpha; ctx.font = 'bold 20px sans-serif'; ctx.fillStyle = '#ff3b30'; ctx.textAlign = 'center';
      ctx.fillText('-1 \u2764', fl.x, fl.y); ctx.restore();
    }
    ctx.restore(); requestAnimationFrame(render);
  }
  function handleTap(cx, cy) {
    if (levelWon) return;
    const r = wrap.getBoundingClientRect(), { gx, gy } = screenToGrid(cx - r.left, cy - r.top);
    if (gx < 0 || gx >= gridW || gy < 0 || gy >= gridH) return;
    const tapped = arrows.find(a => !a.flying && a.cells.some(c => c.x === gx && c.y === gy));
    if (!tapped) return;
    if (eraserActive || isArrowFree(tapped)) {
      eraserActive = false; tapped.flying = true; if (hintArrowId === tapped.id) hintArrowId = null;
      playTone('whoosh'); vibrate(20); updateHUD();
      if (arrows.filter(a => !a.flying).length === 0) {
        levelWon = true;
        setTimeout(() => {
          playTone('win');
          if (currentLevel >= unlockedLevel && unlockedLevel < MAX_LEVELS) { unlockedLevel = currentLevel + 1; localStorage.setItem('ap_unlocked', unlockedLevel); }
          document.getElementById('winTitle').textContent = `Level ${currentLevel} Completed!`;
          document.getElementById('winModal').classList.remove('hidden');
        }, 420);
      }
    } else {
      tapped.shake = 1.0; lives = Math.max(0, lives - 1); playTone('error'); vibrate([40, 40, 40]);
      floaters.push({ x: cx - r.left, y: cy - r.top - 10, alpha: 1.0 }); updateHUD();
      if (lives === 0) setTimeout(() => document.getElementById('loseModal').classList.remove('hidden'), 280);
    }
  }

  wrap.addEventListener('pointerdown', (e) => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) { downPos = { x: e.clientX, y: e.clientY }; dragMoved = false; }
    else if (pointers.size === 2) { const p = Array.from(pointers.values()); lastPinchDist = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y); }
  });
  wrap.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    const prev = pointers.get(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 8) dragMoved = true;
      if (dragMoved && cam.scale > 1.02) { cam.x += e.clientX - prev.x; cam.y += e.clientY - prev.y; }
    } else if (pointers.size === 2) {
      dragMoved = true; const p = Array.from(pointers.values()), dist = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
      if (lastPinchDist) cam.scale = Math.max(0.85, Math.min(3.2, cam.scale * (dist / lastPinchDist)));
      lastPinchDist = dist;
    }
  });
  wrap.addEventListener('pointerup', (e) => {
    pointers.delete(e.pointerId); if (pointers.size < 2) lastPinchDist = null;
    if (pointers.size === 0 && !dragMoved) handleTap(e.clientX, e.clientY);
  });
  wrap.addEventListener('pointercancel', (e) => { pointers.delete(e.pointerId); if (pointers.size < 2) lastPinchDist = null; });

  const runHint = () => { const f = arrows.find(a => !a.flying && isArrowFree(a)); if (f) { hintArrowId = f.id; playTone('whoosh'); updateHUD(); } };
  document.getElementById('btnHint').onclick = () => boosters.hint > 0 ? (boosters.hint--, runHint()) : window.AdManager.showRewarded(runHint);
  document.getElementById('btnEraser').onclick = () => {
    if (eraserActive) { eraserActive = false; updateHUD(); return; }
    boosters.eraser > 0 ? (boosters.eraser--, eraserActive = true, updateHUD()) : window.AdManager.showRewarded(() => { eraserActive = true; updateHUD(); });
  };
  document.getElementById('cancelEraser').onclick = () => { eraserActive = false; updateHUD(); };
  document.getElementById('btnScale').onclick = () => {
    if (scaleActive) { scaleActive = false; updateHUD(); return; }
    boosters.scale > 0 ? (boosters.scale--, scaleActive = true, updateHUD()) : window.AdManager.showRewarded(() => { scaleActive = true; updateHUD(); });
  };

  const finishWin = (reward) => {
    coins += reward; localStorage.setItem('ap_coins', coins);
    document.getElementById('winModal').classList.add('hidden');
    if (++levelsClearedSession % 3 === 0) window.AdManager.showInterstitial();
    loadLevel(currentLevel + 1);
  };
  document.getElementById('btnNextLevel').onclick = () => finishWin(25);
  document.getElementById('btnDoubleAd').onclick = () => window.AdManager.showRewarded(() => finishWin(50));
  document.getElementById('btnReviveAd').onclick = () => window.AdManager.showRewarded(() => { document.getElementById('loseModal').classList.add('hidden'); lives = 3; updateHUD(); });
  document.getElementById('btnRestartLevel').onclick = () => { document.getElementById('loseModal').classList.add('hidden'); loadLevel(currentLevel); };

  const optModal = document.getElementById('optionsModal'), infoModal = document.getElementById('infoModal'), lvlModal = document.getElementById('levelsModal'), shopModal = document.getElementById('shopModal');
  document.getElementById('btnOptions').onclick = () => optModal.classList.remove('hidden');
  document.getElementById('closeOptions').onclick = () => optModal.classList.add('hidden');
  document.getElementById('optSound').checked = soundOn;
  document.getElementById('optSound').onchange = (e) => { soundOn = e.target.checked; localStorage.setItem('ap_sound', soundOn ? '1' : '0'); };
  document.getElementById('optVib').checked = vibOn;
  document.getElementById('optVib').onchange = (e) => { vibOn = e.target.checked; localStorage.setItem('ap_vib', vibOn ? '1' : '0'); };
  document.getElementById('restartFromMenu').onclick = () => { optModal.classList.add('hidden'); loadLevel(currentLevel); };

  const showInfo = (t, h) => { document.getElementById('infoTitle').textContent = t; document.getElementById('infoBody').innerHTML = h; infoModal.classList.remove('hidden'); };
  document.getElementById('backInfo').onclick = () => infoModal.classList.add('hidden');
  document.getElementById('openHelp').onclick = () => showInfo('Help & FAQ', '<div class="group" style="padding:16px;line-height:1.6;font-size:14px;"><b>How do I play?</b><p style="color:#4b5563;margin:6px 0 12px;">Tap arrows with a clear path forward. Clear all arrows to win!</p><b>Boosters:</b><p style="color:#4b5563;margin:6px 0 12px;">Hint highlights a free arrow. Eraser removes any arrow you tap. Scale shows path lines. 1 free use per level, then watch a short ad.</p><b>Zoom:</b><p style="color:#4b5563;margin-top:6px;">Pinch with 2 fingers to zoom in on large levels.</p></div>');
  document.getElementById('openAbout').onclick = () => showInfo('About Game', '<div class="group" style="padding:20px;text-align:center;"><img src="icon.png" style="width:72px;height:72px;border-radius:16px;border:1px solid #e5e7eb;margin-bottom:10px;"/><h3>Arrow Puzzle: Tap Escape</h3><p style="color:#6b7280;font-size:13px;margin-top:4px;">Version 1.0.0</p><p style="color:#6b7280;font-size:12px;margin-top:8px;">&copy; 2026 THE LAST SOVEREIGN STUDIO</p></div>');
  document.getElementById('openPrivacy').onclick = () => showInfo('Privacy & Ads', '<div class="group" style="padding:16px;line-height:1.6;font-size:14px;color:#4b5563;"><p>Progress is saved locally on your device. Google AdMob serves banner, interstitial, and optional rewarded ads.</p></div>');

  let page = 0;
  function renderGrid() {
    const s = page * 50 + 1, e = Math.min(MAX_LEVELS, s + 49), g = document.getElementById('lvlGrid');
    document.getElementById('pageLabel').textContent = `Levels ${s} - ${e} (Unlocked: ${unlockedLevel})`; g.innerHTML = '';
    for (let i = s; i <= e; i++) {
      const d = document.createElement('div'); d.className = 'lvl-cell' + (i === currentLevel ? ' curr' : i < unlockedLevel ? ' done' : i > unlockedLevel ? ' locked' : ''); d.textContent = i;
      if (i <= unlockedLevel) d.onclick = () => { lvlModal.classList.add('hidden'); loadLevel(i); };
      g.appendChild(d);
    }
  }
  const openLevelMap = () => { page = Math.floor((currentLevel - 1) / 50); renderGrid(); lvlModal.classList.remove('hidden'); };
  document.getElementById('btnLevels').onclick = openLevelMap;
  document.getElementById('levelTitle').onclick = openLevelMap;
  document.getElementById('closeLevels').onclick = () => lvlModal.classList.add('hidden');
  document.getElementById('prevPage').onclick = () => { if (page > 0) { page--; renderGrid(); } };
  document.getElementById('nextPage').onclick = () => { if ((page + 1) * 50 < MAX_LEVELS) { page++; renderGrid(); } };

  function renderShop() {
    const list = document.getElementById('skinList'); list.innerHTML = '';
    SKINS.forEach(s => {
      const owned = ownedSkins.includes(s.id), active = activeSkin === s.id;
      const row = document.createElement('div'); row.className = 'row';
      row.innerHTML = `<div class="row-left"><div class="row-ico" style="background:${s.bg};border:1px solid #cbd5e1;color:${s.arrow};">&#10148;</div><div><b>${s.name}</b><div style="font-size:12px;color:#6b7280;">${active ? 'Equipped' : owned ? 'Owned' : s.cost + ' Coins or Free Ad'}</div></div></div>` +
        (active ? '<span style="color:#34c759;font-weight:700;">Active</span>' : owned ? '<button class="pill" style="border:none;background:#007aff;color:#fff;">Use</button>' : `<div style="display:flex;gap:6px;"><button class="pill buy-c" style="border:none;">${s.cost} &#129689;</button><button class="pill buy-a" style="border:none;background:#f59e0b;color:#fff;">&#9654; Ad</button></div>`);
      if (!active && owned) row.querySelector('button').onclick = () => { activeSkin = s.id; localStorage.setItem('ap_skin', activeSkin); renderShop(); };
      if (!owned) {
        row.querySelector('.buy-c').onclick = () => { if (coins >= s.cost) { coins -= s.cost; ownedSkins.push(s.id); activeSkin = s.id; localStorage.setItem('ap_coins', coins); localStorage.setItem('ap_owned_skins', JSON.stringify(ownedSkins)); localStorage.setItem('ap_skin', activeSkin); updateHUD(); renderShop(); } else alert('Not enough coins!'); };

        row.querySelector('.buy-a').onclick = () => window.AdManager.showRewarded(() => { ownedSkins.push(s.id); activeSkin = s.id; localStorage.setItem('ap_owned_skins', JSON.stringify(ownedSkins)); localStorage.setItem('ap_skin', activeSkin); renderShop(); });
      }
      list.appendChild(row);
    });
  }
  const btnShop = document.getElementById('btnShop');
  if (btnShop) btnShop.onclick = () => { renderShop(); shopModal.classList.remove('hidden'); };
  const closeShop = document.getElementById('closeShop');
  if (closeShop) closeShop.onclick = () => shopModal.classList.add('hidden');

  document.addEventListener('backbutton', () => {
    for (const id of ['infoModal', 'shopModal', 'levelsModal', 'optionsModal']) {
      const el = document.getElementById(id);
      if (el && !el.classList.contains('hidden')) { el.classList.add('hidden'); return; }
    }
  });

  loadLevel(currentLevel); requestAnimationFrame(render);
})();
