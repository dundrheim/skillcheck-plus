import { createRng, hasExceededFails } from "../constants.mjs";

export const MEMORY_PALETTE = Object.freeze([
  { id: 0, symbol: "A", label: "Azul", color: "#3b82f6" },
  { id: 1, symbol: "B", label: "Âmbar", color: "#f59e0b" },
  { id: 2, symbol: "C", label: "Esmeralda", color: "#10b981" },
  { id: 3, symbol: "D", label: "Carmim", color: "#ef4444" },
  { id: 4, symbol: "E", label: "Violeta", color: "#8b5cf6" }
]);

const MEMORY_CONFIGS = Object.freeze({
  easy: { gridSize: 4, colorCount: 3, totalRounds: 2, baseTiles: 3, tileStep: 1, baseMemMs: 2800, memStepMs: 400, inputMs: 14000 },
  medium: { gridSize: 6, colorCount: 4, totalRounds: 4, baseTiles: 4, tileStep: 1, baseMemMs: 3000, memStepMs: 350, inputMs: 18000 },
  hard: { gridSize: 8, colorCount: 5, totalRounds: 5, baseTiles: 5, tileStep: 2, baseMemMs: 3200, memStepMs: 350, inputMs: 22000 }
});

export function getMemoryConfig(difficulty) {
  return MEMORY_CONFIGS[difficulty] ?? MEMORY_CONFIGS.easy;
}

export function generateMemoryRound(gridSize, colorCount, tileCount, rng) {
  const total = gridSize * gridSize;
  const maxTiles = Math.min(tileCount, total);
  const indices = Array.from({ length: total }, (_, i) => i);
  for (let i = indices.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  const tiles = {};
  for (let k = 0; k < maxTiles; k += 1) {
    tiles[indices[k]] = Math.floor(rng() * colorCount);
  }
  return tiles;
}

export function createMemoryGame(ctx) {
  const cfg = getMemoryConfig(ctx.difficulty);
  const rng = createRng(ctx.seed);
  const { doc, win, isSpectator } = ctx;

  let container = null;
  let round = 0;
  let fails = 0;
  let phase = "memorize";
  let pattern = {};
  let solvedTiles = {};
  let activeColor = 0;
  let phaseEndsAt = 0;
  let phaseDurationMs = 1000;
  let rafId = null;
  let timerId = null;
  let destroyed = false;
  const startedAt = Date.now();

  let statusEl = null;
  let gridEl = null;
  let tileEls = [];
  let paletteEls = [];

  const getTileCount = (r) => cfg.baseTiles + r * cfg.tileStep;
  const getMemMs = (r) => Math.max(1200, cfg.baseMemMs - r * cfg.memStepMs);

  const buildSnapshot = (shakeIdx = -1) => {
    const visibleTiles = phase === "memorize" ? { ...pattern } : { ...solvedTiles };
    return {
      phase,
      round: round + 1,
      totalRounds: cfg.totalRounds,
      gridSize: cfg.gridSize,
      colorCount: cfg.colorCount,
      visibleTiles,
      activeColor,
      shakeIdx
    };
  };

  const emitState = (immediate = false, shakeIdx = -1) => {
    const elapsedMs = Date.now() - startedAt;
    const timeLeftMs = Math.max(0, phaseEndsAt - Date.now());
    ctx.onState(buildSnapshot(shakeIdx), { fails, elapsedMs, timeLeftMs }, immediate);
  };

  const renderTile = (idx, colorId, isError = false) => {
    const el = tileEls[idx];
    if (!el) return;
    if (colorId === undefined || colorId === null) {
      el.classList.remove("is-lit", "is-solved");
      el.style.removeProperty("--sc-tile-color");
      el.textContent = "";
    } else {
      const swatch = MEMORY_PALETTE[colorId];
      el.classList.add("is-lit");
      el.style.setProperty("--sc-tile-color", swatch.color);
      el.textContent = swatch.symbol;
    }
    if (isError) {
      el.classList.remove("skillcheck-shake");
      void el.offsetWidth;
      el.classList.add("skillcheck-shake");
    }
  };

  const paintBoard = (visibleTiles, shakeIdx = -1) => {
    const total = cfg.gridSize * cfg.gridSize;
    for (let i = 0; i < total; i += 1) {
      const colorId = visibleTiles?.[i];
      renderTile(i, colorId, i === shakeIdx);
      if (tileEls[i]) tileEls[i].classList.toggle("is-solved", phase === "input" && colorId !== undefined);
    }
  };

  const updatePaletteUI = () => {
    paletteEls.forEach((btn, idx) => {
      btn.classList.toggle("is-active", idx === activeColor);
    });
  };

  const updateStatusText = (label) => {
    if (statusEl) statusEl.textContent = label;
  };

  const clearTimers = () => {
    if (timerId !== null) {
      win.clearTimeout(timerId);
      timerId = null;
    }
    if (rafId !== null) {
      win.cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const finish = (success) => {
    if (destroyed) return;
    destroyed = true;
    clearTimers();
    ctx.onFinish({ success, fails, timeMs: Date.now() - startedAt });
  };

  const startLoop = () => {
    const tick = () => {
      if (destroyed) return;
      const now = Date.now();
      const left = Math.max(0, phaseEndsAt - now);
      ctx.updateHud?.({ fails, timeLeftMs: left, totalTimeMs: phaseDurationMs });
      if (phase === "input" && left <= 0) {
        fails += 1;
        if (hasExceededFails(fails, ctx.maxFails)) {
          finish(false);
          return;
        }
        startRound(round);
        return;
      }
      emitState(false);
      rafId = win.requestAnimationFrame(tick);
    };
    rafId = win.requestAnimationFrame(tick);
  };

  const startInputPhase = () => {
    if (destroyed) return;
    phase = "input";
    phaseDurationMs = cfg.inputMs;
    phaseEndsAt = Date.now() + phaseDurationMs;
    updateStatusText(`Rodada ${round + 1}/${cfg.totalRounds} — Reproduza o padrão`);
    paintBoard(solvedTiles);
    emitState(true);
  };

  const startRound = (roundIndex) => {
    if (destroyed) return;
    if (timerId !== null) {
      win.clearTimeout(timerId);
      timerId = null;
    }
    round = roundIndex;
    phase = "memorize";
    solvedTiles = {};
    pattern = generateMemoryRound(cfg.gridSize, cfg.colorCount, getTileCount(round), rng);
    phaseDurationMs = getMemMs(round);
    phaseEndsAt = Date.now() + phaseDurationMs;
    updateStatusText(`Rodada ${round + 1}/${cfg.totalRounds} — Memorize!`);
    paintBoard(pattern);
    emitState(true);
    timerId = win.setTimeout(startInputPhase, phaseDurationMs);
  };

  const onTileClick = (idx) => {
    if (destroyed || isSpectator || phase !== "input") return;
    if (solvedTiles[idx] !== undefined) return;
    const expected = pattern[idx];
    if (expected === activeColor) {
      solvedTiles[idx] = expected;
      renderTile(idx, expected);
      tileEls[idx]?.classList.add("is-solved");
      emitState(true);
      const solvedCount = Object.keys(solvedTiles).length;
      const targetCount = Object.keys(pattern).length;
      if (solvedCount >= targetCount) {
        if (round + 1 >= cfg.totalRounds) {
          finish(true);
        } else {
          startRound(round + 1);
        }
      }
    } else {
      fails += 1;
      renderTile(idx, undefined, true);
      emitState(true, idx);
      ctx.updateHud?.({ fails, timeLeftMs: Math.max(0, phaseEndsAt - Date.now()), totalTimeMs: phaseDurationMs });
      if (hasExceededFails(fails, ctx.maxFails)) finish(false);
    }
  };

  const onKeyDown = (event) => {
    if (destroyed || isSpectator) return;
    const idx = Number(event.key) - 1;
    if (Number.isInteger(idx) && idx >= 0 && idx < cfg.colorCount) {
      activeColor = idx;
      updatePaletteUI();
      emitState(true);
    }
  };

  const mount = (el) => {
    container = el;
    container.innerHTML = "";
    const wrap = doc.createElement("div");
    wrap.className = "skillcheck-memory";

    statusEl = doc.createElement("div");
    statusEl.className = "skillcheck-game-status";
    wrap.appendChild(statusEl);

    gridEl = doc.createElement("div");
    gridEl.className = "skillcheck-memory-grid";
    gridEl.style.setProperty("--sc-grid-size", String(cfg.gridSize));
    tileEls = [];
    const total = cfg.gridSize * cfg.gridSize;
    for (let i = 0; i < total; i += 1) {
      const cell = doc.createElement("button");
      cell.type = "button";
      cell.className = "skillcheck-memory-tile";
      cell.disabled = isSpectator;
      cell.addEventListener("click", () => onTileClick(i));
      gridEl.appendChild(cell);
      tileEls.push(cell);
    }
    wrap.appendChild(gridEl);

    const palette = doc.createElement("div");
    palette.className = "skillcheck-memory-palette";
    paletteEls = [];
    for (let c = 0; c < cfg.colorCount; c += 1) {
      const swatch = MEMORY_PALETTE[c];
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "skillcheck-memory-swatch";
      btn.style.setProperty("--sc-tile-color", swatch.color);
      btn.disabled = isSpectator;
      btn.innerHTML = `<span>${swatch.symbol}</span><small>${c + 1}</small>`;
      btn.addEventListener("click", () => {
        activeColor = c;
        updatePaletteUI();
        emitState(true);
      });
      palette.appendChild(btn);
      paletteEls.push(btn);
    }
    wrap.appendChild(palette);
    container.appendChild(wrap);
    updatePaletteUI();

    if (!isSpectator) {
      doc.addEventListener("keydown", onKeyDown);
      startRound(0);
      startLoop();
    } else {
      updateStatusText("Aguardando padrão...");
    }
  };

  const applySnapshot = (snapshot) => {
    if (!snapshot || !gridEl) return;
    phase = snapshot.phase;
    activeColor = snapshot.activeColor ?? 0;
    updatePaletteUI();
    const label = phase === "memorize"
      ? `Rodada ${snapshot.round}/${snapshot.totalRounds} — Memorize!`
      : `Rodada ${snapshot.round}/${snapshot.totalRounds} — Reproduza o padrão`;
    updateStatusText(label);
    paintBoard(snapshot.visibleTiles, snapshot.shakeIdx ?? -1);
  };

  const destroy = () => {
    destroyed = true;
    clearTimers();
    doc.removeEventListener("keydown", onKeyDown);
  };

  return { mount, applySnapshot, destroy };
}
