(() => {
  const MAX_LEVELS = 2000;
  const DIRS = [{ name:'UP', dx:0, dy:-1 }, { name:'DOWN', dx:0, dy:1 }, { name:'LEFT', dx:-1, dy:0 }, { name:'RIGHT', dx:1, dy:0 }];
  let gameMode = localStorage.getItem('ap_mode') || 'classic'; // 'classic' or 'moving'
  let unlocked = {
    classic: parseInt(localStorage.getItem('ap_unl_classic') || '1', 10),
    moving: parseInt(localStorage.getItem('ap_unl_moving') || '1', 10)
  };
  let currentLevel = unlocked[gameMode];
  let coins = parseInt(localStorage.getItem('ap_coins') || '0', 10);
  let activeSkin = localStorage.getItem('ap_skin') || 'classic';
  let ownedSkins = JSON.parse(localStorage.getItem('ap_owned_skins') || '["classic"]');
  let ownedMaps = JSON.parse(localStorage.getItem('ap_owned_maps') || '["RECT"]');
  let selectedMap = localStorage.getItem('ap_map') || 'AUTO';
  let soundOn = localStorage.getItem('ap_sound') !== '0';
  let vibOn = localStorage.getItem('ap_vib') !== '0';

  let gridW = 7, gridH = 8, validMask = [], arrows = [], lives = 3;
  let boosters = { hint: 1, eraser: 1, scale: 1 };
  let hintArrowId = null, eraserActive = false, scaleActive = false, levelsClearedSession = 0, levelWon = false;
  let cam = { scale: 1, x: 0, y: 0 }, pointers = new Map(), lastPinchDist = null, dragMoved = false, downPos = { x: 0, y: 0 };
  let floaters = [];

  const SKINS = [
    { id:'classic', name:'Classic Navy', bg:'#ffffff', dot:'#cbd5e1', arrow:'#0a194e', cost:0 },
    { id:'neon', name:'Cyber Dark Neon', bg:'#0f172a', dot:'#334155', arrow:'#38bdf8', cost:100 },
    { id:'emerald', name:'Mint Emerald', bg:'#ecfdf5', dot:'#a7f3d0', arrow:'#047857', cost:150 },
    { id:'royal', name:'Royal Gold Dark', bg:'#18181b', dot:'#3f3f46', arrow:'#facc15', cost:250 }
  ];
  const MAPS = [
    { id:'AUTO', name:'Default Progressive Maps', cost:0 },
    { id:'HEART', name:'Heart Shape Map', cost:150 },
    { id:'DIAMOND', name:'Diamond Fortress Map', cost:200 },
    { id:'CROSS', name:'Royal Cross Map', cost:300 }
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
  function mulberry32(a) { return function() { let t = a += 0x6D2B79F5; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  function buildShapeMask(w, h, shape) {
    const mask = Array.from({ length: h }, () => Array(w).fill(true)), cx = (w - 1) / 2, cy = (h - 1) / 2;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (shape === 'DIAMOND') mask[y][x] = (Math.abs(x - cx) / (w / 2) + Math.abs(y - cy) / (h / 2)) <= 1.05;
      else if (shape === 'CROSS') mask[y][x] = (Math.abs(x - cx) <= w * 0.24) || (Math.abs(y - cy) <= h * 0.24);
      else if (shape === 'HEART') { const nx = (x - cx) / (w * 0.48), ny = -(y - cy) / (h * 0.45) + 0.15; mask[y][x] = (Math.pow(nx * nx + ny * ny - 1, 3) - nx * nx * Math.pow(ny, 3)) <= 0.12; }
    }
    return mask;
  }

  function generateLevel(lvl) {
    const rng = mulberry32(lvl * 9973 + (gameMode === 'moving' ? 8888 : 4219));
    const palette = ['#0a194e', '#e11d48', '#d97706', '#059669', '#2563eb'];

    if (gameMode === 'moving') {
      // LIVING MAZE (CHALTI HUI BHOOLBHULAIYA): Dense interlocking snake tracks!
      gridW = Math.min(13, 8 + Math.floor(lvl / 3));
      gridH = Math.min(15, 9 + Math.floor(lvl / 3));
      validMask = buildShapeMask(gridW, gridH, selectedMap !== 'AUTO' ? selectedMap : 'RECT');
      const loops = [];
      const maxRings = Math.floor(Math.min(gridW, gridH) / 2);
      for (let r = 0; r < maxRings; r++) {
        const x1 = r, y1 = r, x2 = gridW - 1 - r, y2 = gridH - 1 - r;
        if (x2 - x1 < 2 || y2 - y1 < 2) break;
        const ring = [];
    const steps = 64;
    const cx = (gridW - 1) / 2, cy = (gridH - 1) / 2;
    const rx = gridW * (0.44 - r * 0.045), ry = gridH * (0.45 - r * 0.045);
    const f1 = 1 + (r % 2), f2 = 2 + ((r + lvl) % 2);
    const phase = (lvl * 1.17 + r * 2.09);
    const wobble = 0.22 + (r * 0.05);
    for (let s = 0; s < steps; s++) {
      const t = (s / steps) * Math.PI * 2;
      const px = cx + Math.cos(t + phase) * rx * (1 - wobble * Math.sin(f2 * t + r));
      const py = cy + Math.sin(t * f1 + phase * 0.7) * ry * (1 - wobble * Math.cos(f1 * t - r));
      ring.push({ x: Math.max(-0.3, Math.min(gridW - 0.7, px)), y: Math.max(-0.3, Math.min(gridH - 0.7, py)) });
    }
    if (r % 2 === 1) ring.reverse();
    loops.push(ring);
      }
      const generated = []; let id = 1;
      loops.forEach((ring, rIdx) => {
        const len = Math.min(8, 4 + Math.floor(lvl / 6) + (rIdx === 0 ? 2 : 0));
        const maxFit = Math.max(1, Math.floor(ring.length / (len + 2)));
        const count = Math.min(maxFit, 2 + Math.floor((lvl + rIdx) / 2));
        const step = Math.floor(ring.length / count);
        for (let c = 0; c < count; c++) {
          generated.push({
            id: id++, isLoop: true, loop: ring, headPos: (c * step) % ring.length,
            len, speed: 0.035 + Math.min(0.05, lvl * 0.0005),
            color: palette[id % palette.length], flying: false, flyDist: 0, shake: 0
          });
        }
      });
      arrows = generated;
      document.getElementById('diffBadge').textContent = 'Living Maze';
      return;
    }

    // DENSE CLASSIC MODE: Progressive size + 98% packed interlocking zig-zag arrows!
    gridW = Math.min(13, 6 + Math.floor((lvl - 1) / 2));
    gridH = Math.min(15, 7 + Math.floor((lvl - 1) / 2));
    const autoShape = lvl % 6 === 0 ? 'DIAMOND' : lvl % 8 === 0 ? 'HEART' : 'RECT';
    validMask = buildShapeMask(gridW, gridH, selectedMap !== 'AUTO' ? selectedMap : autoShape);
    const occupied = Array.from({ length: gridH }, () => Array(gridW).fill(null)), generated = [], candidates = [];
    for (let y = 0; y < gridH; y++) for (let x = 0; x < gridW; x++) if (validMask[y][x]) candidates.push({ x, y });

    let attempts = 0, idCounter = 1, maxLen = Math.min(16, 4 + Math.floor(lvl / 2));
    while (attempts < 7500) {
      attempts++;
      const start = candidates[Math.floor(rng() * candidates.length)];
      if (occupied[start.y][start.x] !== null) continue;
      let chosenDir = null;
      for (const d of [...DIRS].sort(() => rng() - 0.5)) {
        let rx = start.x + d.dx, ry = start.y + d.dy, clear = true;
        while (rx >= 0 && rx < gridW && ry >= 0 && ry < gridH) { if (occupied[ry][rx] !== null) { clear = false; break; } rx += d.dx; ry += d.dy; }
        if (clear) { chosenDir = d; break; }
      }
      if (!chosenDir) continue;
      const targetLen = 3 + Math.floor(rng() * (maxLen - 2)), cells = [{ x: start.x, y: start.y }], tempSet = new Set([`${start.x},${start.y}`]);
      let bx = start.x - chosenDir.dx, by = start.y - chosenDir.dy;
      if (bx < 0 || bx >= gridW || by < 0 || by >= gridH || !validMask[by][bx] || occupied[by][bx] !== null) continue;
      cells.push({ x: bx, y: by }); tempSet.add(`${bx},${by}`);
      let lastDir = { dx: -chosenDir.dx, dy: -chosenDir.dy };
      while (cells.length < targetLen) {
        const tail = cells[cells.length - 1];
        const turns = DIRS.filter(nd => !(nd.dx === lastDir.dx && nd.dy === lastDir.dy) && !(nd.dx === -lastDir.dx && nd.dy === -lastDir.dy)).sort(() => rng() - 0.5);
        const ordered = rng() < 0.8 ? [...turns, lastDir] : [lastDir, ...turns];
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
      generated.push({ id, isLoop: false, cells, dir: chosenDir, color: lvl % 4 === 0 ? palette[id % palette.length] : '#0a194e', flying: false, snakeProg: 0, shake: 0 });
    }
    arrows = generated;
    document.getElementById('diffBadge').textContent = lvl > 15 ? 'IQ 99%' : 'Hard';
  }

  function getLoopCells(a) {
    const out = [], L = a.loop.length, h = Math.floor(a.headPos);
    for (let i = 0; i < a.len; i++) out.push(a.loop[(h - i + L * 10) % L]);
    return out;
  }

  function getLoopHeadDir(a) {
    const L = a.loop.length, h = Math.floor(a.headPos);
    const curr = a.loop[h % L], prev = a.loop[(h - 1 + L) % L];
    return { dx: Math.sign(curr.x - prev.x), dy: Math.sign(curr.y - prev.y) };
  }

  function isArrowFree(arrow) {
    if (arrow.isLoop) {
      const cells = getLoopCells(arrow), head = cells[0], dir = getLoopHeadDir(arrow);
      let rx = head.x + dir.dx, ry = head.y + dir.dy;
      while (rx >= 0 && rx < gridW && ry >= 0 && ry < gridH) {
        for (const o of arrows) {
          if (o.id === arrow.id || o.flying) continue;
          const oCells = o.isLoop ? getLoopCells(o) : o.cells;
          if (oCells.some(c => c.x === rx && c.y === ry)) return false;
        }
        rx += dir.dx; ry += dir.dy;
      }
      return true;
    }
    const head = arrow.cells[0]; let rx = head.x + arrow.dir.dx, ry = head.y + arrow.dir.dy;
    while (rx >= 0 && rx < gridW && ry >= 0 && ry < gridH) {
      for (const o of arrows) { if (o.id !== arrow.id && !o.flying && o.cells.some(c => c.x === rx && c.y === ry)) return false; }
      rx += arrow.dir.dx; ry += arrow.dir.dy;
    }
    return true;
  }

  function loadLevel(lvl) {
    currentLevel = Math.max(1, Math.min(MAX_LEVELS, lvl));
    lives = 3; boosters = { hint: 1, eraser: 1, scale: 1 }; hintArrowId = null; eraserActive = false; scaleActive = false; levelWon = false; cam = { scale: 1, x: 0, y: 0 };
    generateLevel(currentLevel); updateHUD();
  }

  function updateHUD() {
    const tag = gameMode === 'moving' ? '🐍' : '🧩';
    document.getElementById('levelTitle').innerHTML = `${tag} Level ${currentLevel}`;
    document.getElementById('arrowCount').textContent = arrows.filter(a => !a.flying).length;
    document.getElementById('coinCount').textContent = coins;
    const hc = document.getElementById('homeCoins'); if (hc) hc.textContent = coins;
    const mp = document.getElementById('btnMainPlay'); if (mp) mp.innerHTML = `&#9654; PLAY LEVEL ${unlocked[gameMode]}`;
    document.querySelectorAll('#heartsBox .heart').forEach((el, i) => el.classList.toggle('lost', i >= lives));
    [['badgeHint', boosters.hint], ['badgeEraser', boosters.eraser], ['badgeScale', boosters.scale]].forEach(([id, v]) => {
      const el = document.getElementById(id); el.textContent = v > 0 ? v : 'Ad';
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
    if (a.isLoop) {
      const L = a.loop.length, h = a.headPos, baseIdx = Math.floor(h), frac = h - baseIdx;
      for (let i = a.len - 1; i >= 0; i--) {
        const c1 = a.loop[(baseIdx - i + L * 10) % L], c2 = a.loop[(baseIdx - i + 1 + L * 10) % L];
        const x = c1.x + (c2.x - c1.x) * frac, y = c1.y + (c2.y - c1.y) * frac;
        pts.push({ x: m.startX + (x + 0.5) * m.cell, y: m.startY + (y + 0.5) * m.cell });
      }
      const d = getLoopHeadDir(a), headPt = pts[pts.length - 1], exitDist = Math.max(m.width, m.height) * 1.4;
      pts.push({ x: headPt.x + d.dx * exitDist, y: headPt.y + d.dy * exitDist });
      const bodyLen = (a.len - 1) * m.cell, startDist = a.flyDist * m.cell, endDist = startDist + bodyLen;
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
    const m = getMetrics(), sk = getSkin(); document.body.style.background = sk.bg;

    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, m.width, m.height); ctx.clip();
    ctx.translate(m.width / 2 + cam.x, m.height / 2 + cam.y); ctx.scale(cam.scale, cam.scale); ctx.translate(-m.width / 2, -m.height / 2);

    ctx.fillStyle = sk.dot;
    if (gameMode !== 'moving') for (let y = 0; y < gridH; y++) for (let x = 0; x < gridW; x++) {
      if (!validMask[y][x]) continue;
      ctx.beginPath(); ctx.arc(m.startX + (x + 0.5) * m.cell, m.startY + (y + 0.5) * m.cell, Math.max(1.5, m.cell * 0.055), 0, Math.PI * 2); ctx.fill();
    }

    const alive = [];
    for (const a of arrows) {
      if (a.isLoop) {
        if (a.flying) a.flyDist += 0.32;
        else a.headPos = (a.headPos + a.speed) % a.loop.length;
      } else if (a.flying) a.snakeProg += 0.24;

      const pts = getSnakePoints(a, m);
      if (!pts) continue;
      alive.push(a);

      if (a.shake > 0) a.shake *= 0.82;
      const shakeX = a.shake > 0.2 ? Math.sin(a.shake * 25) * 5 : 0, isHint = a.id === hintArrowId;
      const baseCol = sk.id !== 'classic' ? sk.arrow : a.color;
      const col = isHint ? '#10b981' : (a.shake > 0.5 ? '#ff3b30' : baseCol);
      ctx.save(); ctx.translate(shakeX, 0);
      ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = Math.max(2.6, m.cell * 0.13); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
      for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k].x, pts[k].y);
      ctx.stroke();

      const tip = pts[pts.length - 1]; let prev = pts[pts.length - 2];
      for (let j = pts.length - 2; j >= 0; j--) { if (Math.hypot(tip.x - pts[j].x, tip.y - pts[j].y) > 2) { prev = pts[j]; break; } }
      const ang = Math.atan2(tip.y - prev.y, tip.x - prev.x);
      const hs = Math.max(7, m.cell * 0.28), hx = tip.x + Math.cos(ang) * (hs * 0.35), hy = tip.y + Math.sin(ang) * (hs * 0.35);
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
    if (levelWon || !document.getElementById('homeModal').classList.contains('hidden')) return;
    const r = wrap.getBoundingClientRect(), { gx, gy } = screenToGrid(cx - r.left, cy - r.top);
    if (gx < 0 || gx >= gridW || gy < 0 || gy >= gridH) return;
    const tapped = arrows.find(a => !a.flying && (a.isLoop ? getLoopCells(a) : a.cells).some(c => c.x === gx && c.y === gy));
    if (!tapped) return;
    if (eraserActive || isArrowFree(tapped)) {
      eraserActive = false; tapped.flying = true;
      
      if (hintArrowId === tapped.id) hintArrowId = null;
      playTone('whoosh'); vibrate(20); updateHUD();
      if (arrows.filter(a => !a.flying).length === 0) {
        levelWon = true;
        setTimeout(() => {
          playTone('win');
          if (currentLevel >= unlocked[gameMode] && unlocked[gameMode] < MAX_LEVELS) {
            unlocked[gameMode] = currentLevel + 1;
            localStorage.setItem('ap_unl_' + gameMode, unlocked[gameMode]);
          }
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

  wrap.addEventListener('pointerdown', (e) => { pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pointers.size === 1) { downPos = { x: e.clientX, y: e.clientY }; dragMoved = false; } else if (pointers.size === 2) { const p = Array.from(pointers.values()); lastPinchDist = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y); } });
  wrap.addEventListener('pointermove', (e) => { if (!pointers.has(e.pointerId)) return; const prev = pointers.get(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pointers.size === 1) { if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 8) dragMoved = true; if (dragMoved && cam.scale > 1.02) { cam.x += e.clientX - prev.x; cam.y += e.clientY - prev.y; } } else if (pointers.size === 2) { dragMoved = true; const p = Array.from(pointers.values()), dist = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y); if (lastPinchDist) cam.scale = Math.max(0.85, Math.min(3.2, cam.scale * (dist / lastPinchDist))); lastPinchDist = dist; } });
  wrap.addEventListener('pointerup', (e) => { pointers.delete(e.pointerId); if (pointers.size < 2) lastPinchDist = null; if (pointers.size === 0 && !dragMoved) handleTap(e.clientX, e.clientY); });

  const runHint = () => { const f = arrows.find(a => !a.flying && isArrowFree(a)); if (f) { hintArrowId = f.id; playTone('whoosh'); updateHUD(); } };
  document.getElementById('btnHint').onclick = () => boosters.hint > 0 ? (boosters.hint--, runHint()) : window.AdManager.showRewarded(runHint);
  document.getElementById('btnEraser').onclick = () => { if (eraserActive) { eraserActive = false; updateHUD(); return; } boosters.eraser > 0 ? (boosters.eraser--, eraserActive = true, updateHUD()) : window.AdManager.showRewarded(() => { eraserActive = true; updateHUD(); }); };
  document.getElementById('cancelEraser').onclick = () => { eraserActive = false; updateHUD(); };
  document.getElementById('btnScale').onclick = () => { if (scaleActive) { scaleActive = false; updateHUD(); return; } boosters.scale > 0 ? (boosters.scale--, scaleActive = true, updateHUD()) : window.AdManager.showRewarded(() => { scaleActive = true; updateHUD(); }); };

  const finishWin = (rew) => { coins += rew; localStorage.setItem('ap_coins', coins); document.getElementById('winModal').classList.add('hidden'); if (++levelsClearedSession % 3 === 0) window.AdManager.showInterstitial(); loadLevel(currentLevel + 1); };
  document.getElementById('btnNextLevel').onclick = () => finishWin(25);
  document.getElementById('btnDoubleAd').onclick = () => window.AdManager.showRewarded(() => finishWin(50));
  document.getElementById('btnReviveAd').onclick = () => window.AdManager.showRewarded(() => { document.getElementById('loseModal').classList.add('hidden'); lives = 3; updateHUD(); });
  document.getElementById('btnRestartLevel').onclick = () => { document.getElementById('loseModal').classList.add('hidden'); loadLevel(currentLevel); };

  // Home Screen & Mode Switch + Level Grid
  const homeModal = document.getElementById('homeModal');
  let page = 0;
  function renderHomeGrid() {
    const unl = MAX_LEVELS,  s = page * 50 + 1, e = Math.min(MAX_LEVELS, s + 49), g = document.getElementById('lvlGrid');
    document.getElementById('pageLabel').textContent = `Levels ${s} - ${e} (Unlocked: ${unl})`;
    document.getElementById('btnMainPlay').innerHTML = `&#9654; PLAY LEVEL ${unl}`;
    document.getElementById('homeCoins').textContent = coins;
    document.getElementById('tabClassic').classList.toggle('active', gameMode === 'classic');
    document.getElementById('tabMoving').classList.toggle('active', gameMode === 'moving');
    g.innerHTML = '';
    for (let i = s; i <= e; i++) {
      const d = document.createElement('div'); d.className = 'lvl-cell' + (i === unl ? ' curr' : i < unl ? ' done' : ' locked'); d.textContent = i;
      if (i <= unl) d.onclick = () => { homeModal.classList.add('hidden'); loadLevel(i); };
      g.appendChild(d);
    }
  }
  const openHome = () => { page = Math.floor((unlocked[gameMode] - 1) / 50); renderHomeGrid(); homeModal.classList.remove('hidden'); };
  document.getElementById('btnHome').onclick = openHome;
  document.getElementById('levelTitle').onclick = openHome;
  document.getElementById('btnMainPlay').onclick = () => { homeModal.classList.add('hidden'); loadLevel(unlocked[gameMode]); };
  document.getElementById('tabClassic').onclick = () => { gameMode = 'classic'; localStorage.setItem('ap_mode', 'classic'); openHome(); };
  document.getElementById('tabMoving').onclick = () => { gameMode = 'moving'; localStorage.setItem('ap_mode', 'moving'); openHome(); };
  document.getElementById('prevPage').onclick = () => { if (page > 0) { page--; renderHomeGrid(); } };
  document.getElementById('nextPage').onclick = () => { if ((page + 1) * 50 < MAX_LEVELS) { page++; renderHomeGrid(); } };

  // Shop (Skins + Special Maps purchased with Coins)
  const shopModal = document.getElementById('shopModal');
  function renderShop() {
    const box = document.getElementById('shopContent');
    let h = '<div style="font-weight:800;margin-bottom:8px;">Arrow Themes &amp; Skins</div><div class="group">';
    SKINS.forEach(s => {
      const owned = ownedSkins.includes(s.id), act = activeSkin === s.id;
      h += `<div class="row"><div class="row-left"><div class="row-ico" style="background:${s.bg};border:1px solid #cbd5e1;color:${s.arrow};">&#10148;</div><div><b>${s.name}</b><div style="font-size:12px;color:#6b7280;">${act ? 'Equipped' : owned ? 'Owned' : s.cost + ' Coins'}</div></div></div>` +
        (act ? '<span style="color:#34c759;font-weight:700;">Active</span>' : owned ? `<button class="pill use-s" data-id="${s.id}" style="border:none;background:#007aff;color:#fff;">Use</button>` : `<button class="pill buy-s" data-id="${s.id}" data-cost="${s.cost}" style="border:none;background:#f59e0b;color:#fff;">${s.cost} &#129689;</button>`) + '</div>';
    });
    h += '</div><div style="font-weight:800;margin-bottom:8px;">Special Board Maps</div><div class="group">';
    MAPS.forEach(m => {
      const owned = m.cost === 0 || ownedMaps.includes(m.id), act = selectedMap === m.id;
      h += `<div class="row"><div class="row-left"><div class="row-ico" style="background:#0a194e;">&#128506;</div><div><b>${m.name}</b><div style="font-size:12px;color:#6b7280;">${act ? 'Equipped' : owned ? 'Owned' : m.cost + ' Coins'}</div></div></div>` +
        (act ? '<span style="color:#34c759;font-weight:700;">Active</span>' : owned ? `<button class="pill use-m" data-id="${m.id}" style="border:none;background:#007aff;color:#fff;">Use</button>` : `<button class="pill buy-m" data-id="${m.id}" data-cost="${m.cost}" style="border:none;background:#f59e0b;color:#fff;">${m.cost} &#129689;</button>`) + '</div>';
    });
    box.innerHTML = h + '</div>';
    box.querySelectorAll('.use-s').forEach(b => b.onclick = () => { activeSkin = b.dataset.id; localStorage.setItem('ap_skin', activeSkin); renderShop(); });
    box.querySelectorAll('.buy-s').forEach(b => b.onclick = () => { const c = +b.dataset.cost; if (coins >= c) { coins -= c; ownedSkins.push(b.dataset.id); activeSkin = b.dataset.id; localStorage.setItem('ap_coins', coins); localStorage.setItem('ap_owned_skins', JSON.stringify(ownedSkins)); localStorage.setItem('ap_skin', activeSkin); updateHUD(); renderShop(); } else alert('Play levels to earn more coins!'); });
    box.querySelectorAll('.use-m').forEach(b => b.onclick = () => { selectedMap = b.dataset.id; localStorage.setItem('ap_map', selectedMap); loadLevel(currentLevel); renderShop(); });
    box.querySelectorAll('.buy-m').forEach(b => b.onclick = () => { const c = +b.dataset.cost; if (coins >= c) { coins -= c; ownedMaps.push(b.dataset.id); selectedMap = b.dataset.id; localStorage.setItem('ap_coins', coins); localStorage.setItem('ap_owned_maps', JSON.stringify(ownedMaps)); localStorage.setItem('ap_map', selectedMap); loadLevel(currentLevel); updateHUD(); renderShop(); } else alert('Play levels to earn more coins!'); });
  }
  const openShop = () => { renderShop(); shopModal.classList.remove('hidden'); };
  document.getElementById('btnShopHome').onclick = openShop;
  document.getElementById('openShopOpt').onclick = openShop;
  document.getElementById('closeShop').onclick = () => shopModal.classList.add('hidden');


  const optModal = document.getElementById('optionsModal'), infoModal = document.getElementById('infoModal');
  document.getElementById('btnOptions').onclick = () => optModal.classList.remove('hidden');
  document.getElementById('closeOptions').onclick = () => optModal.classList.add('hidden');
  document.getElementById('optSound').checked = soundOn; document.getElementById('optSound').onchange = (e) => { soundOn = e.target.checked; localStorage.setItem('ap_sound', soundOn ? '1' : '0'); };
  document.getElementById('optVib').checked = vibOn; document.getElementById('optVib').onchange = (e) => { vibOn = e.target.checked; localStorage.setItem('ap_vib', vibOn ? '1' : '0'); };
  document.getElementById('restartFromMenu').onclick = () => { optModal.classList.add('hidden'); loadLevel(currentLevel); };
  document.getElementById('backInfo').onclick = () => infoModal.classList.add('hidden');
  document.getElementById('openHelp').onclick = () => { document.getElementById('infoTitle').textContent = 'Help'; document.getElementById('infoBody').innerHTML = '<div class="group" style="padding:16px;line-height:1.6;font-size:14px;"><b>Classic Mode:</b> Tap arrows with a clear path forward.<br><br><b>Moving Arrows Mode:</b> Arrows slither continuously around loops—time your tap when the outward path is clear!<br><br><b>Coins:</b> Unlock Themes, Skins &amp; Special Board Maps.</div>'; infoModal.classList.remove('hidden'); };
  document.getElementById('openAbout').onclick = () => { document.getElementById('infoTitle').textContent = 'About'; document.getElementById('infoBody').innerHTML = '<div class="group" style="padding:20px;text-align:center;"><img src="icon.png" style="width:72px;height:72px;border-radius:16px;margin-bottom:10px;"/><h3>Arrow Puzzle: Tap Escape</h3><p style="color:#6b7280;font-size:13px;">v1.0.0 &bull; THE LAST SOVEREIGN STUDIO</p></div>'; infoModal.classList.remove('hidden'); };

  document.addEventListener('backbutton', () => {
    for (const id of ['infoModal', 'shopModal', 'optionsModal']) { const el = document.getElementById(id); if (el && !el.classList.contains('hidden')) { el.classList.add('hidden'); return; } }
    if (homeModal.classList.contains('hidden')) openHome();
  });

  loadLevel(currentLevel); openHome(); requestAnimationFrame(render);
})();
