import { clamp, hasExceededFails } from "../constants.mjs";

const MASH_CONFIGS = Object.freeze({
  easy: { timeMs: 15000, gain: 9.5, decayPerSec: 18 },
  medium: { timeMs: 12000, gain: 7.5, decayPerSec: 26 },
  hard: { timeMs: 10000, gain: 6.2, decayPerSec: 34 }
});

export function getMashConfig(difficulty) {
  return MASH_CONFIGS[difficulty] ?? MASH_CONFIGS.easy;
}

/** Avança o decaimento de resistência e reporta vitória ou queda a 0% após início. */
export function stepMashState(state, dtSec, cfg) {
  const next = { ...state };
  if (next.progress >= 100) {
    next.progress = 100;
    return { state: next, outcome: "win" };
  }
  if (next.armed && dtSec > 0) {
    next.progress = clamp(next.progress - cfg.decayPerSec * dtSec, 0, 100);
    if (next.progress <= 0) {
      return { state: next, outcome: "drained" };
    }
  }
  return { state: next, outcome: "running" };
}

export function createMashGame(ctx) {
  const cfg = getMashConfig(ctx.difficulty);
  const { doc, win, isSpectator } = ctx;

  let state = { progress: 0, armed: false };
  let fails = 0;
  let resetCount = 0;
  let rafId = null;
  let lastTs = 0;
  let destroyed = false;
  const startedAt = Date.now();
  let endsAt = startedAt + cfg.timeMs;

  let fillEl = null;
  let pctEl = null;
  let keyHintEl = null;
  let wrapEl = null;

  const emitState = (immediate = false) => {
    ctx.onState(
      { progress: state.progress, armed: state.armed, resetCount },
      { fails, elapsedMs: Date.now() - startedAt, timeLeftMs: Math.max(0, endsAt - Date.now()) },
      immediate
    );
  };

  const syncDOM = () => {
    const pct = clamp(state.progress, 0, 100);
    if (fillEl) fillEl.style.width = `${pct.toFixed(1)}%`;
    if (pctEl) pctEl.textContent = `${Math.round(pct)}%`;
  };

  const finish = (success) => {
    if (destroyed) return;
    destroyed = true;
    if (rafId !== null) win.cancelAnimationFrame(rafId);
    ctx.onFinish({ success, fails, timeMs: Date.now() - startedAt });
  };

  const handleMashFail = () => {
    fails += 1;
    if (wrapEl) {
      wrapEl.classList.remove("skillcheck-shake");
      void wrapEl.offsetWidth;
      wrapEl.classList.add("skillcheck-shake");
    }
    ctx.updateHud?.({ fails, timeLeftMs: 0, totalTimeMs: cfg.timeMs });
    if (hasExceededFails(fails, ctx.maxFails)) {
      finish(false);
      return;
    }
    resetCount += 1;
    state = { progress: 0, armed: false };
    endsAt = Date.now() + cfg.timeMs;
    lastTs = 0;
    syncDOM();
    emitState(true);
  };

  const pump = () => {
    if (destroyed || isSpectator) return;
    state.armed = true;
    state.progress = clamp(state.progress + cfg.gain, 0, 100);
    if (keyHintEl) {
      keyHintEl.classList.add("is-pressed");
      win.setTimeout(() => keyHintEl?.classList.remove("is-pressed"), 70);
    }
    syncDOM();
    emitState(false);
    if (state.progress >= 100) {
      emitState(true);
      finish(true);
    }
  };

  const onKeyDown = (event) => {
    if (destroyed || isSpectator || event.code !== "Space") return;
    event.preventDefault();
    if (event.repeat) return;
    pump();
  };

  const loop = (ts) => {
    if (destroyed) return;
    const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0;
    lastTs = ts;

    const left = Math.max(0, endsAt - Date.now());
    ctx.updateHud?.({ fails, timeLeftMs: left, totalTimeMs: cfg.timeMs });
    if (left <= 0) {
      handleMashFail();
      if (destroyed) return;
      rafId = win.requestAnimationFrame(loop);
      return;
    }

    const res = stepMashState(state, dt, cfg);
    state = res.state;
    syncDOM();
    if (res.outcome === "drained") {
      handleMashFail();
      if (destroyed) return;
    } else if (res.outcome === "win") {
      finish(true);
      return;
    }
    emitState(false);
    rafId = win.requestAnimationFrame(loop);
  };

  const mount = (container) => {
    container.innerHTML = "";
    wrapEl = doc.createElement("div");
    wrapEl.className = "skillcheck-mash";

    const status = doc.createElement("div");
    status.className = "skillcheck-game-status";
    status.textContent = "Pressione [ESPAÇO] ou clique rapidamente até 100%";
    wrapEl.appendChild(status);

    pctEl = doc.createElement("div");
    pctEl.className = "skillcheck-mash-pct";
    pctEl.textContent = "0%";
    wrapEl.appendChild(pctEl);

    const bar = doc.createElement("div");
    bar.className = "skillcheck-mash-bar";
    fillEl = doc.createElement("div");
    fillEl.className = "skillcheck-mash-fill";
    bar.appendChild(fillEl);
    wrapEl.appendChild(bar);

    const btn = doc.createElement("button");
    btn.type = "button";
    btn.className = "skillcheck-btn skillcheck-btn-primary skillcheck-mash-btn";
    btn.disabled = isSpectator;
    btn.textContent = "FORÇAR!";
    btn.addEventListener("click", pump);
    wrapEl.appendChild(btn);

    keyHintEl = doc.createElement("kbd");
    keyHintEl.className = "skillcheck-key-hint";
    keyHintEl.textContent = "ESPAÇO";
    wrapEl.appendChild(keyHintEl);

    container.appendChild(wrapEl);
    syncDOM();

    if (!isSpectator) {
      doc.addEventListener("keydown", onKeyDown);
      emitState(true);
      rafId = win.requestAnimationFrame(loop);
    }
  };

  const applySnapshot = (snapshot) => {
    if (!snapshot) return;
    state.progress = snapshot.progress ?? 0;
    state.armed = Boolean(snapshot.armed);
    resetCount = snapshot.resetCount ?? 0;
    syncDOM();
  };

  const destroy = () => {
    destroyed = true;
    if (rafId !== null) win.cancelAnimationFrame(rafId);
    doc.removeEventListener("keydown", onKeyDown);
  };

  return { mount, applySnapshot, destroy };
}
