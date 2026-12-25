import { createRng } from "../constants.mjs";

// Bits: N=1, E=2, S=4, W=8
const N = 1;
const E = 2;
const S = 4;
const W = 8;

const DIRS = [
  { dr: -1, dc: 0, out: N, inn: S },
  { dr: 0, dc: 1, out: E, inn: W },
  { dr: 1, dc: 0, out: S, inn: N },
  { dr: 0, dc: -1, out: W, inn: E }
];

const CONNECTION_CONFIGS = Object.freeze({
  easy: { size: 4, timeMs: 35000, useWaypoint: false, lockedCount: 0 },
  medium: { size: 5, timeMs: 45000, useWaypoint: false, lockedCount: 0 },
  hard: { size: 6, timeMs: 60000, useWaypoint: true, lockedCount: 2 }
});

export function getConnectionConfig(difficulty) {
  return CONNECTION_CONFIGS[difficulty] ?? CONNECTION_CONFIGS.easy;
}

export function rotateMask(mask, rot) {
  const steps = ((rot % 4) + 4) % 4;
  let m = mask & 15;
  for (let i = 0; i < steps; i += 1) {
    m = ((m << 1) | (m >> 3)) & 15;
  }
  return m;
}

function classifyMask(mask) {
  const bits = ((mask & 1) ? 1 : 0) + ((mask & 2) ? 1 : 0) + ((mask & 4) ? 1 : 0) + ((mask & 8) ? 1 : 0);
  if (bits === 4) return { type: "cross", baseMask: N | E | S | W };
  if (bits === 3) return { type: "tee", baseMask: N | E | S };
  if (bits === 2) {
    if (mask === (N | S) || mask === (E | W)) return { type: "straight", baseMask: N | S };
    return { type: "elbow", baseMask: N | E };
  }
  return { type: "end", baseMask: E };
}

function rotationForMask(baseMask, targetMask) {
  for (let r = 0; r < 4; r += 1) {
    if (rotateMask(baseMask, r) === (targetMask & 15)) return r;
  }
  return 0;
}

function findSimplePath(size, from, to, blocked, rng) {
  const visited = new Set(blocked);
  const path = [from];
  visited.add(`${from.r},${from.c}`);

  const dfs = (cur) => {
    if (cur.r === to.r && cur.c === to.c) return true;
    const candidates = DIRS
      .map((d) => ({ r: cur.r + d.dr, c: cur.c + d.dc }))
      .filter((n) => n.r >= 0 && n.r < size && n.c >= 0 && n.c < size && !visited.has(`${n.r},${n.c}`));
    // Embaralha mas favorece aproximar do destino para evitar caminhos gigantes.
    candidates.sort((a, b) => {
      const da = Math.abs(a.r - to.r) + Math.abs(a.c - to.c) + rng() * 2.2;
      const db = Math.abs(b.r - to.r) + Math.abs(b.c - to.c) + rng() * 2.2;
      return da - db;
    });
    for (const next of candidates) {
      const key = `${next.r},${next.c}`;
      visited.add(key);
      path.push(next);
      if (dfs(next)) return true;
      path.pop();
      visited.delete(key);
    }
    return false;
  };

  return dfs(from) ? path : null;
}

export function generateConnectionBoard(size, { useWaypoint = false, lockedCount = 0 } = {}, rng = createRng(1)) {
  const start = { r: Math.floor(rng() * size), c: 0 };
  const end = { r: Math.floor(rng() * size), c: size - 1 };
  let waypoint = null;
  let path = null;

  if (useWaypoint && size >= 4) {
    for (let attempt = 0; attempt < 20 && !path; attempt += 1) {
      const wp = {
        r: 1 + Math.floor(rng() * (size - 2)),
        c: 1 + Math.floor(rng() * (size - 2))
      };
      if ((wp.r === start.r && wp.c === start.c) || (wp.r === end.r && wp.c === end.c)) continue;
      const p1 = findSimplePath(size, start, wp, [`${end.r},${end.c}`], rng);
      if (!p1) continue;
      const blocked2 = p1.slice(0, -1).map((p) => `${p.r},${p.c}`);
      const p2 = findSimplePath(size, wp, end, blocked2, rng);
      if (p2) {
        waypoint = wp;
        path = [...p1, ...p2.slice(1)];
      }
    }
  }

  if (!path) {
    waypoint = null;
    path = findSimplePath(size, start, end, [], rng);
  }

  const total = size * size;
  const solutionMasks = new Array(total).fill(0);
  for (let i = 0; i < path.length - 1; i += 1) {
    const a = path[i];
    const b = path[i + 1];
    const d = DIRS.find((dir) => a.r + dir.dr === b.r && a.c + dir.dc === b.c);
    if (!d) continue;
    solutionMasks[a.r * size + a.c] |= d.out;
    solutionMasks[b.r * size + b.c] |= d.inn;
  }

  const fillerTypes = [
    { type: "straight", baseMask: N | S },
    { type: "elbow", baseMask: N | E },
    { type: "tee", baseMask: N | E | S }
  ];

  const pathIdxSet = new Set(path.map((p) => p.r * size + p.c));
  const startIdx = start.r * size + start.c;
  const endIdx = end.r * size + end.c;
  const wpIdx = waypoint ? waypoint.r * size + waypoint.c : -1;

  const tiles = [];
  for (let i = 0; i < total; i += 1) {
    if (pathIdxSet.has(i)) {
      const { type, baseMask } = classifyMask(solutionMasks[i]);
      const solvedRot = rotationForMask(baseMask, solutionMasks[i]);
      const isTerminal = i === startIdx || i === endIdx;
      tiles.push({
        type,
        baseMask,
        rot: solvedRot,
        solvedRot,
        locked: isTerminal,
        waypoint: i === wpIdx,
        powered: false
      });
    } else {
      const pick = fillerTypes[Math.floor(rng() * fillerTypes.length)];
      const rot = Math.floor(rng() * 4);
      tiles.push({
        type: pick.type,
        baseMask: pick.baseMask,
        rot,
        solvedRot: rot,
        locked: false,
        waypoint: false,
        powered: false
      });
    }
  }

  // Trava peças intermediárias do caminho na rotação correta (modo Difícil).
  if (lockedCount > 0) {
    const lockable = path
      .map((p) => p.r * size + p.c)
      .filter((idx) => idx !== startIdx && idx !== endIdx && idx !== wpIdx);
    for (let i = lockable.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [lockable[i], lockable[j]] = [lockable[j], lockable[i]];
    }
    lockable.slice(0, lockedCount).forEach((idx) => { tiles[idx].locked = true; });
  }

  // Embaralha peças destravadas garantindo que o tabuleiro comece não resolvido.
  const rotables = tiles.map((t, i) => (t.locked ? -1 : i)).filter((i) => i >= 0);
  rotables.forEach((idx) => {
    const tile = tiles[idx];
    if (tile.type === "cross") return;
    tile.rot = (tile.rot + Math.floor(rng() * 4)) % 4;
  });

  const board = { size, start: startIdx, end: endIdx, waypoint: wpIdx, tiles };
  let evalRes = evaluateCircuit(board);
  if (evalRes.solved) {
    const candidate = rotables.find((idx) => pathIdxSet.has(idx) && tiles[idx].type !== "cross");
    if (candidate !== undefined) {
      tiles[candidate].rot = (tiles[candidate].rot + 1) % 4;
      evalRes = evaluateCircuit(board);
    }
  }
  board.tiles.forEach((t, i) => { t.powered = evalRes.powered.has(i); });
  return board;
}

export function evaluateCircuit(board) {
  const { size, start, end, waypoint, tiles } = board;
  const powered = new Set([start]);
  const queue = [start];

  while (queue.length > 0) {
    const idx = queue.shift();
    const r = Math.floor(idx / size);
    const c = idx % size;
    const mask = rotateMask(tiles[idx].baseMask, tiles[idx].rot);
    for (const d of DIRS) {
      if ((mask & d.out) === 0) continue;
      const nr = r + d.dr;
      const nc = c + d.dc;
      if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue;
      const nIdx = nr * size + nc;
      if (powered.has(nIdx)) continue;
      const nMask = rotateMask(tiles[nIdx].baseMask, tiles[nIdx].rot);
      if ((nMask & d.inn) !== 0) {
        powered.add(nIdx);
        queue.push(nIdx);
      }
    }
  }

  const endLit = powered.has(end);
  const wpLit = waypoint < 0 || powered.has(waypoint);
  return { powered, solved: endLit && wpLit };
}

function tileSvg(tile) {
  const mask = tile.baseMask;
  const segs = [];
  if (mask & N) segs.push(`<line x1="50" y1="50" x2="50" y2="0"/>`);
  if (mask & E) segs.push(`<line x1="50" y1="50" x2="100" y2="50"/>`);
  if (mask & S) segs.push(`<line x1="50" y1="50" x2="50" y2="100"/>`);
  if (mask & W) segs.push(`<line x1="50" y1="50" x2="0" y2="50"/>`);
  const node = `<circle cx="50" cy="50" r="10"/>`;
  return `<svg viewBox="0 0 100 100" class="skillcheck-pipe-svg">${segs.join("")}${node}</svg>`;
}

export function createConnectionGame(ctx) {
  const cfg = getConnectionConfig(ctx.difficulty);
  const rng = createRng(ctx.seed);
  const { doc, win, isSpectator } = ctx;
  const board = generateConnectionBoard(cfg.size, cfg, rng);
  const visualDeg = board.tiles.map((t) => t.rot * 90);
  const startedAt = Date.now();
  const endsAt = startedAt + cfg.timeMs;
  let rafId = null;
  let destroyed = false;
  let tileEls = [];

  const emitState = (immediate = false) => {
    ctx.onState(
      {
        size: board.size,
        start: board.start,
        end: board.end,
        waypoint: board.waypoint,
        tiles: board.tiles.map((t) => ({ type: t.type, baseMask: t.baseMask, rot: t.rot, locked: t.locked, waypoint: t.waypoint, powered: t.powered }))
      },
      { fails: 0, elapsedMs: Date.now() - startedAt, timeLeftMs: Math.max(0, endsAt - Date.now()) },
      immediate
    );
  };

  const syncDOM = () => {
    tileEls.forEach((btn, i) => {
      const t = board.tiles[i];
      btn.classList.toggle("is-powered", t.powered);
      btn.classList.toggle("is-locked", t.locked);
      btn.classList.toggle("is-start", i === board.start);
      btn.classList.toggle("is-end", i === board.end);
      btn.classList.toggle("is-waypoint", i === board.waypoint);
      const inner = btn.firstElementChild;
      if (inner) inner.style.transform = `rotate(${visualDeg[i]}deg)`;
    });
  };

  const finish = (success) => {
    if (destroyed) return;
    destroyed = true;
    if (rafId !== null) win.cancelAnimationFrame(rafId);
    ctx.onFinish({ success, fails: success ? 0 : 1, timeMs: Date.now() - startedAt });
  };

  const onTileClick = (idx) => {
    if (destroyed || isSpectator) return;
    const t = board.tiles[idx];
    if (t.locked) return;
    t.rot = (t.rot + 1) % 4;
    visualDeg[idx] += 90;
    const res = evaluateCircuit(board);
    board.tiles.forEach((tile, i) => { tile.powered = res.powered.has(i); });
    syncDOM();
    emitState(true);
    if (res.solved) finish(true);
  };

  const loop = () => {
    if (destroyed) return;
    const left = Math.max(0, endsAt - Date.now());
    ctx.updateHud?.({ fails: 0, timeLeftMs: left, totalTimeMs: cfg.timeMs });
    if (left <= 0) {
      finish(false);
      return;
    }
    emitState(false);
    rafId = win.requestAnimationFrame(loop);
  };

  const mount = (container) => {
    container.innerHTML = "";
    const wrap = doc.createElement("div");
    wrap.className = "skillcheck-connection";
    const status = doc.createElement("div");
    status.className = "skillcheck-game-status";
    status.textContent = cfg.useWaypoint
      ? "Ligue A → Nó (*) → B girando as peças"
      : "Ligue A (Entrada) até B (Saída) girando as peças";
    wrap.appendChild(status);

    const grid = doc.createElement("div");
    grid.className = "skillcheck-conn-grid";
    grid.style.setProperty("--sc-grid-size", String(board.size));
    tileEls = board.tiles.map((t, i) => {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "skillcheck-conn-tile";
      btn.disabled = isSpectator || t.locked;
      const rotWrap = doc.createElement("div");
      rotWrap.className = "skillcheck-pipe-rot";
      rotWrap.innerHTML = tileSvg(t);
      btn.appendChild(rotWrap);
      if (i === board.start) btn.insertAdjacentHTML("beforeend", `<span class="skillcheck-conn-tag">A</span>`);
      if (i === board.end) btn.insertAdjacentHTML("beforeend", `<span class="skillcheck-conn-tag">B</span>`);
      if (i === board.waypoint) btn.insertAdjacentHTML("beforeend", `<span class="skillcheck-conn-tag">*</span>`);
      btn.addEventListener("click", () => onTileClick(i));
      grid.appendChild(btn);
      return btn;
    });
    wrap.appendChild(grid);
    container.appendChild(wrap);
    syncDOM();

    if (!isSpectator) {
      emitState(true);
      rafId = win.requestAnimationFrame(loop);
    }
  };

  const applySnapshot = (snapshot) => {
    if (!snapshot?.tiles) return;
    snapshot.tiles.forEach((t, i) => {
      if (!board.tiles[i]) return;
      board.tiles[i].rot = t.rot;
      board.tiles[i].powered = t.powered;
      visualDeg[i] = t.rot * 90;
    });
    syncDOM();
  };

  const destroy = () => {
    destroyed = true;
    if (rafId !== null) win.cancelAnimationFrame(rafId);
  };

  return { mount, applySnapshot, destroy };
}
