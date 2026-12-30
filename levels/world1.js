const DIRS = { U: { dr: -1, dc: 0 }, D: { dr: 1, dc: 0 }, L: { dr: 0, dc: -1 }, R: { dr: 0, dc: 1 } };
const DIR_KEYS = ["U", "D", "L", "R"];

function mulberry32(a) {
  return function() {
    let t = a += 0x6D2B79F5; t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function getLevelConfig(lvl) {
  let tier = "Easy", size = 10, maxLen = 8, blockers = 0;
  if (lvl <= 5) { tier = "Easy"; size = 10 + lvl; maxLen = 8; }
  else if (lvl <= 20) { tier = "Normal"; size = 16 + Math.floor((lvl - 6) / 2); maxLen = 11; }
  else if (lvl <= 100) { tier = "Medium"; size = 24 + Math.floor((lvl - 21) / 8); maxLen = 13; if (lvl % 10 === 0) blockers = 2; }
  else if (lvl <= 1000) { tier = "Hard"; size = 35 + Math.floor((lvl - 101) / 60); maxLen = 15; blockers = 3 + Math.floor(lvl / 250); }
  else if (lvl <= 5000) { tier = "Expert"; size = 50 + Math.floor((lvl - 1001) / 400); maxLen = 16; blockers = 6 + Math.floor(lvl / 1000); }
  else { tier = "Master"; size = Math.min(60 + Math.floor((lvl - 5001) / 1000), 64); maxLen = 18; blockers = Math.min(11 + Math.floor((lvl - 5001) / 1000), 18); }

  if (lvl % 10 === 0 && lvl > 5) { tier = lvl % 100 === 0 ? "World Boss" : "Boss"; size = Math.min(size + 2, 66); }

  const shapes = ["square", "circle", "triangle", "diamond", "heart", "hexagon", "hourglass", "star"];
  let shape = "square";
  if (lvl >= 3) shape = shapes[(lvl * 3 + Math.floor(lvl / 2)) % shapes.length];
  if (lvl % 10 === 0) shape = lvl % 20 === 0 ? "heart" : "star";

  return { lvl, tier, size, maxLen, shape, blockers };
}

function buildBoardMask(size, shape) {
  const mask = Array.from({ length: size }, () => Array(size).fill(true));
  if (shape === "square") return mask;
  const mid = (size - 1) / 2;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const nx = (c - mid) / (size / 2), ny = (mid - r) / (size / 2);
      const dist = Math.hypot(nx, ny), ang = Math.atan2(ny, nx);
      if (shape === "circle") mask[r][c] = dist <= 1.02;
      else if (shape === "diamond") mask[r][c] = Math.abs(nx) + Math.abs(ny) <= 1.04;
      else if (shape === "triangle") mask[r][c] = ny >= -0.82 && Math.abs(nx) <= (0.95 - ny) * 0.62;
      else if (shape === "hexagon") mask[r][c] = Math.abs(nx) <= 0.92 && (Math.abs(nx) * 0.5 + Math.abs(ny) * 0.866) <= 0.92;
      else if (shape === "hourglass") mask[r][c] = Math.abs(nx) <= Math.abs(ny) + 0.24;
      else if (shape === "star") mask[r][c] = dist <= 0.68 + 0.34 * Math.cos(5 * ang - Math.PI / 2);
      else if (shape === "heart") {
        const x = nx * 1.22, y = (ny + 0.14) * 1.22;
        mask[r][c] = Math.pow(x * x + y * y - 1, 3) - x * x * Math.pow(y, 3) <= 0.04;
      }
    }
  }
  return mask;
}

function getBlockedCell(occ, size, head, dirKey) {
  const d = DIRS[dirKey];
  let r = head.r + d.dr, c = head.c + d.dc;
  while (r >= 0 && r < size && c >= 0 && c < size) {
    if (occ[r][c] !== null && occ[r][c] !== "VOID") return { r, c };
    r += d.dr; c += d.dc;
  }
  return null;
}
function isHeadClear(occ, size, head, dirKey) { return getBlockedCell(occ, size, head, dirKey) === null; }

function generateSnakePuzzle(lvl) {
  const cfg = getLevelConfig(lvl);
  const { size, maxLen, shape, blockers } = cfg;
  const mask = buildBoardMask(size, shape);
  let bestPuzzle = null, bestFill = -1;
  const tries = size > 34 ? 2 : (size > 22 ? 5 : 12);

  for (let attempt = 0; attempt < tries; attempt++) {
    const rng = mulberry32(lvl * 9973 + attempt * 131 + 509);
    const occ = Array.from({ length: size }, (_, r) => Array.from({ length: size }, (_, c) => (mask[r][c] ? null : "VOID")));
    const walls = [];
    for (let b = 0; b < blockers; b++) {
      const wr = Math.floor(rng() * (size - 4)) + 2, wc = Math.floor(rng() * (size - 4)) + 2;
      if (occ[wr][wc] === null) { occ[wr][wc] = "WALL"; walls.push({ r: wr, c: wc }); }
    }

    const arrows = [];
    let filledCells = 0;

    // Reverse-peel from INSIDE OUT: inner arrows placed FIRST so outer arrows trap & block them!
    // No center hole ever forms because inner cells are filled before outer blockers exist!
    for (let pass = 0; pass < 12; pass++) {
      const cells = [];
      for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (occ[r][c] === null) cells.push({ r, c });
      if (cells.length === 0) break;

      const mid = (size - 1) / 2;
      cells.sort((a, b) => {
        const da = Math.hypot(a.r - mid, a.c - mid), db = Math.hypot(b.r - mid, b.c - mid);
        return (da - db) + (rng() - 0.5) * 1.8;
      });

      for (const start of cells) {
        if (occ[start.r][start.c] !== null) continue;
        const validDirs = DIR_KEYS.filter(k => isHeadClear(occ, size, start, k));
        if (validDirs.length === 0) continue;
        validDirs.sort(() => rng() - 0.5);

        let chosenDir = null, neck = null;
        for (const k of validDirs) {
          const nr = start.r - DIRS[k].dr, nc = start.c - DIRS[k].dc;
          if (nr >= 0 && nr < size && nc >= 0 && nc < size && occ[nr][nc] === null) { chosenDir = k; neck = { r: nr, c: nc }; break; }
        }
        if (!chosenDir) continue;

        const id = arrows.length + 1, path = [{ r: start.r, c: start.c }, neck];
        occ[start.r][start.c] = id; occ[neck.r][neck.c] = id;
        filledCells += 2;

        const d = DIRS[chosenDir], frontCells = new Set();
        let fr = start.r + d.dr, fc = start.c + d.dc;
        while (fr >= 0 && fr < size && fc >= 0 && fc < size) { frontCells.add(fr + "," + fc); fr += d.dr; fc += d.dc; }

        const targetLen = pass < 5 ? (5 + Math.floor(rng() * (maxLen - 4))) : maxLen;
        let cur = neck, prevDir = chosenDir;
        for (let step = 2; step < targetLen; step++) {
          const neighbors = DIR_KEYS.map(k => ({
            k, r: cur.r + DIRS[k].dr, c: cur.c + DIRS[k].dc
          })).filter(n => n.r >= 0 && n.r < size && n.c >= 0 && n.c < size && occ[n.r][n.c] === null && !frontCells.has(n.r + "," + n.c));
          if (neighbors.length === 0) break;
          // Tangled winding turns (85% bend)
          neighbors.sort((a, b) => (a.k !== prevDir ? -1.4 : 1) + (rng() - 0.5));
          const next = neighbors[0];
          occ[next.r][next.c] = id; path.push({ r: next.r, c: next.c });
          filledCells++; cur = next; prevDir = next.k;
        }
        arrows.push({ id, dir: chosenDir, path });
      }
    }
    if (filledCells > bestFill) { bestFill = filledCells; bestPuzzle = { ...cfg, mask, walls, arrows }; }
  }
  return bestPuzzle || { ...cfg, mask, walls: [], arrows: [] };
}
