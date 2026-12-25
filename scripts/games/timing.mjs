import { clamp, createRng, hasExceededFails } from "../constants.mjs";

const TIMING_CONFIGS = Object.freeze({
  easy: { count: 2, timeMs: 20000, baseSpeed: 0.55, speedStep: 0.16, baseZone: 0.24, zoneStep: 0.03, reverseChance: 0 },
  medium: { count: 4, timeMs: 25000, baseSpeed: 0.68, speedStep: 0.14, baseZone: 0.2, zoneStep: 0.025, reverseChance: 0 },
  hard: { count: 5, timeMs: 30000, baseSpeed: 0.82, speedStep: 0.15, baseZone: 0.17, zoneStep: 0.018, reverseChance: 0.008 }
});

export function getTimingConfig(difficulty) {
  return TIMING_CONFIGS[difficulty] ?? TIMING_CONFIGS.easy;
}

export function createTimingBars(difficulty, rng = createRng(1)) {
  const cfg = getTimingConfig(difficulty);
  return Array.from({ length: cfg.count }, (_, i) => {
    const width = Math.max(0.08, cfg.baseZone - i * cfg.zoneStep);
    const maxStart = Math.max(0.05, 0.94 - width);
    const zoneStart = 0.06 + rng() * (maxStart - 0.06);
    return {
      pos: rng(),
      dir: i % 2 === 0 ? 1 : -1,
      speed: cfg.baseSpeed + i * cfg.speedStep,
      zoneStart,
      zoneEnd: zoneStart + width,
      locked: false,
      hit: false
    };
  });
}

export function isTimingHit(pos, bar) {
  return pos >= bar.zoneStart && pos <= bar.zoneEnd;
}

export function createTimingGame(ctx) {
  const cfg = getTimingConfig(ctx.difficulty);
  const rng = createRng(ctx.seed);
  const { doc, win, isSpectator } = ctx;
  const bars = createTimingBars(ctx.difficulty, rng);

  let activeBar = 0;
  let fails = 0;
  let shakeIdx = -1;
  let rafId = null;
  let lastTs = 0;
  let destroyed = false;
  const startedAt = Date.now();
  const endsAt = startedAt + cfg.timeMs;

  let barEls = [];
  let markerEls = [];

  const emitState = (immediate = false) => {
    ctx.onState(
      { activeBar, shake: shakeIdx, bars: bars.map((b) => ({ ...b })) },
      { fails, elapsedMs: Date.now() - startedAt, timeLeftMs: Math.max(0, endsAt - Date.now()) },
      immediate
    );
  };

  const syncDOM = () => {
    bars.forEach((b, i) => {
      const el = barEls[i];
      if (!el) return;
      el.classList.toggle("is-active", i === activeBar && !b.locked);
      el.classList.toggle("is-hit", b.hit);
      if (markerEls[i]) markerEls[i].style.left = `${(b.pos * 100).toFixed(2)}%`;
      if (shakeIdx === i) {
        el.classList.remove("skillcheck-shake");
        void el.offsetWidth;
        el.classList.add("skillcheck-shake");
      }
    });
    shakeIdx = -1;
  };

  const finish = (success) => {
    if (destroyed) return;
    destroyed = true;
    if (rafId !== null) win.cancelAnimationFrame(rafId);
    ctx.onFinish({ success, fails, timeMs: Date.now() - startedAt });
  };

  const attemptLock = () => {
    if (destroyed || isSpectator) return;
    const bar = bars[activeBar];
    if (!bar || bar.locked) return;

    if (isTimingHit(bar.pos, bar)) {
      bar.locked = true;
      bar.hit = true;
      activeBar += 1;
      syncDOM();
      emitState(true);
      if (activeBar >= bars.length) finish(true);
    } else {
      fails += 1;
      shakeIdx = activeBar;
      syncDOM();
      emitState(true);
      ctx.updateHud?.({ fails, timeLeftMs: Math.max(0, endsAt - Date.now()), totalTimeMs: cfg.timeMs });
      if (hasExceededFails(fails, ctx.maxFails)) finish(false);
    }
  };

  const onKeyDown = (event) => {
    if (destroyed || isSpectator || event.code !== "Space") return;
    event.preventDefault();
    if (event.repeat) return;
    attemptLock();
  };

  const loop = (ts) => {
    if (destroyed) return;
    const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0;
    lastTs = ts;

    const left = Math.max(0, endsAt - Date.now());
    ctx.updateHud?.({ fails, timeLeftMs: left, totalTimeMs: cfg.timeMs });
    if (left <= 0) {
      finish(false);
      return;
    }

    const bar = bars[activeBar];
    if (bar && !bar.locked) {
      if (cfg.reverseChance > 0 && rng() < cfg.reverseChance) bar.dir *= -1;
      bar.pos += bar.dir * bar.speed * dt;
      if (bar.pos >= 1) {
        bar.pos = 1;
        bar.dir = -1;
      } else if (bar.pos <= 0) {
        bar.pos = 0;
        bar.dir = 1;
      }
      bar.pos = clamp(bar.pos, 0, 1);
      syncDOM();
      emitState(false);
    }
    rafId = win.requestAnimationFrame(loop);
  };

  const mount = (container) => {
    container.innerHTML = "";
    const wrap = doc.createElement("div");
    wrap.className = "skillcheck-timing";

    const status = doc.createElement("div");
    status.className = "skillcheck-game-status";
    status.textContent = "Aperte [ESPAÇO] ou clique quando o marcador estiver na zona verde";
    wrap.appendChild(status);

    barEls = [];
    markerEls = [];
    bars.forEach((b, i) => {
      const track = doc.createElement("div");
      track.className = "skillcheck-timing-bar";

      const zone = doc.createElement("div");
      zone.className = "skillcheck-timing-zone";
      zone.style.left = `${(b.zoneStart * 100).toFixed(2)}%`;
      zone.style.width = `${((b.zoneEnd - b.zoneStart) * 100).toFixed(2)}%`;
      track.appendChild(zone);

      const marker = doc.createElement("div");
      marker.className = "skillcheck-timing-marker";
      marker.style.left = `${(b.pos * 100).toFixed(2)}%`;
      track.appendChild(marker);

      const label = doc.createElement("span");
      label.className = "skillcheck-timing-label";
      label.textContent = `Trava ${i + 1}`;
      track.appendChild(label);

      wrap.appendChild(track);
      barEls.push(track);
      markerEls.push(marker);
    });

    const btn = doc.createElement("button");
    btn.type = "button";
    btn.className = "skillcheck-btn skillcheck-btn-primary";
    btn.disabled = isSpectator;
    btn.textContent = "TRAVAR [ESPAÇO]";
    btn.addEventListener("click", attemptLock);
    wrap.appendChild(btn);

    container.appendChild(wrap);
    syncDOM();

    if (!isSpectator) {
      doc.addEventListener("keydown", onKeyDown);
      emitState(true);
      rafId = win.requestAnimationFrame(loop);
    }
  };

  const applySnapshot = (snapshot) => {
    if (!snapshot?.bars) return;
    activeBar = snapshot.activeBar ?? 0;
    shakeIdx = snapshot.shake ?? -1;
    snapshot.bars.forEach((b, i) => {
      if (bars[i]) Object.assign(bars[i], b);
    });
    syncDOM();
  };

  const destroy = () => {
    destroyed = true;
    if (rafId !== null) win.cancelAnimationFrame(rafId);
    doc.removeEventListener("keydown", onKeyDown);
  };

  return { mount, applySnapshot, destroy };
}
