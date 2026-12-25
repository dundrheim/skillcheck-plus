import { createRng, hasExceededFails } from "../constants.mjs";

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const SELECT_PROMPTS = [
  { label: "SETOR", options: ["ALFA", "BETA", "GAMA"] },
  { label: "PROTOCOLO", options: ["V-01", "V-04", "X-09"] },
  { label: "LIBERAÇÃO", options: ["N1", "N2", "N3"] },
  { label: "CANAL", options: ["SEG", "OPE", "ADM"] }
];

const TYPING_CONFIGS = Object.freeze({
  easy: { totalFields: 3, selectCount: 1, codeLen: 4, timeMs: 18000 },
  medium: { totalFields: 5, selectCount: 1, codeLen: 5, timeMs: 24000 },
  hard: { totalFields: 7, selectCount: 2, codeLen: 6, timeMs: 28000 }
});

export function getTypingConfig(difficulty) {
  return TYPING_CONFIGS[difficulty] ?? TYPING_CONFIGS.easy;
}

export function matchesCode(input, target) {
  return String(input ?? "").trim().toUpperCase() === String(target ?? "").trim().toUpperCase();
}

function randomCode(len, rng) {
  let out = "";
  for (let i = 0; i < len; i += 1) {
    out += CODE_CHARS[Math.floor(rng() * CODE_CHARS.length)];
  }
  return out;
}

export function generateTypingForm(difficulty, rng = createRng(1)) {
  const cfg = getTypingConfig(difficulty);
  const selectIndices = new Set();
  while (selectIndices.size < cfg.selectCount) {
    selectIndices.add(Math.floor(rng() * cfg.totalFields));
  }

  return Array.from({ length: cfg.totalFields }, (_, idx) => {
    if (selectIndices.has(idx)) {
      const tpl = SELECT_PROMPTS[Math.floor(rng() * SELECT_PROMPTS.length)];
      const answer = tpl.options[Math.floor(rng() * tpl.options.length)];
      return { kind: "select", prompt: `${tpl.label}: ${answer}`, target: answer, options: tpl.options, value: "", status: "pending" };
    }
    const code = randomCode(cfg.codeLen, rng);
    return { kind: "text", prompt: code, target: code, options: null, value: "", status: "pending" };
  });
}

export function createTypingGame(ctx) {
  const cfg = getTypingConfig(ctx.difficulty);
  const rng = createRng(ctx.seed);
  const { doc, win, isSpectator } = ctx;

  let fields = generateTypingForm(ctx.difficulty, rng);
  let activeIdx = 0;
  let fails = 0;
  let resetCount = 0;
  let rafId = null;
  let destroyed = false;
  let listEl = null;
  let fieldControls = [];
  const startedAt = Date.now();
  let endsAt = startedAt + cfg.timeMs;

  const emitState = (immediate = false) => {
    ctx.onState(
      {
        fields: fields.map((f) => ({ kind: f.kind, prompt: f.prompt, value: f.value, options: f.options, status: f.status })),
        activeIdx,
        resetCount
      },
      { fails, elapsedMs: Date.now() - startedAt, timeLeftMs: Math.max(0, endsAt - Date.now()) },
      immediate
    );
  };

  const finish = (success) => {
    if (destroyed) return;
    destroyed = true;
    if (rafId !== null) win.cancelAnimationFrame(rafId);
    ctx.onFinish({ success, fails, timeMs: Date.now() - startedAt });
  };

  const advanceFocus = () => {
    const next = fields.findIndex((f, i) => i > activeIdx && f.status !== "done");
    const fallback = fields.findIndex((f) => f.status !== "done");
    const targetIdx = next >= 0 ? next : fallback;
    if (targetIdx < 0) {
      finish(true);
      return;
    }
    activeIdx = targetIdx;
    syncDOM();
    if (!isSpectator) fieldControls[activeIdx]?.focus?.();
  };

  const markError = (idx) => {
    fields[idx].status = "error";
    const row = listEl?.children[idx];
    if (row) {
      row.classList.add("is-error");
      row.classList.remove("skillcheck-shake");
      void row.offsetWidth;
      row.classList.add("skillcheck-shake");
    }
    emitState(true);
  };

  const syncDOM = () => {
    if (!listEl) return;
    fields.forEach((f, i) => {
      const row = listEl.children[i];
      if (!row) return;
      row.classList.toggle("is-active", i === activeIdx && f.status !== "done");
      row.classList.toggle("is-done", f.status === "done");
      row.classList.toggle("is-error", f.status === "error");
      const ctrl = fieldControls[i];
      if (f.kind === "text" && ctrl) {
        if (isSpectator || ctrl.value !== f.value) ctrl.value = f.value;
        ctrl.disabled = isSpectator || f.status === "done";
      } else if (f.kind === "select" && Array.isArray(ctrl)) {
        ctrl.forEach((btn) => {
          btn.disabled = isSpectator || f.status === "done";
          btn.classList.toggle("is-picked", btn.dataset.opt === f.value);
        });
      }
    });
  };

  const renderFields = () => {
    if (!listEl) return;
    listEl.innerHTML = "";
    fieldControls = [];
    fields.forEach((f, i) => {
      const row = doc.createElement("div");
      row.className = "skillcheck-typing-row";

      const prompt = doc.createElement("span");
      prompt.className = "skillcheck-typing-prompt";
      prompt.textContent = f.prompt;
      row.appendChild(prompt);

      if (f.kind === "text") {
        const input = doc.createElement("input");
        input.type = "text";
        input.className = "skillcheck-typing-input";
        input.maxLength = cfg.codeLen + 2;
        input.autocomplete = "off";
        input.spellcheck = false;
        input.disabled = isSpectator;
        input.addEventListener("input", () => {
          if (destroyed || isSpectator || f.status === "done") return;
          f.value = input.value.toUpperCase();
          if (f.status === "error") f.status = "pending";
          if (matchesCode(f.value, f.target)) {
            f.status = "done";
            emitState(true);
            advanceFocus();
          } else {
            syncDOM();
            emitState(false);
          }
        });
        input.addEventListener("keydown", (event) => {
          if (event.key !== "Enter" || destroyed || isSpectator) return;
          event.preventDefault();
          if (matchesCode(input.value, f.target)) {
            f.value = f.target;
            f.status = "done";
            emitState(true);
            advanceFocus();
          } else {
            markError(i);
          }
        });
        row.appendChild(input);
        fieldControls.push(input);
      } else {
        const group = doc.createElement("div");
        group.className = "skillcheck-typing-options";
        const btns = f.options.map((opt) => {
          const btn = doc.createElement("button");
          btn.type = "button";
          btn.className = "skillcheck-typing-opt";
          btn.dataset.opt = opt;
          btn.textContent = opt;
          btn.disabled = isSpectator;
          btn.addEventListener("click", () => {
            if (destroyed || isSpectator || f.status === "done") return;
            f.value = opt;
            if (opt === f.target) {
              f.status = "done";
              emitState(true);
              advanceFocus();
            } else {
              markError(i);
            }
          });
          group.appendChild(btn);
          return btn;
        });
        row.appendChild(group);
        fieldControls.push(btns);
      }
      listEl.appendChild(row);
    });
    syncDOM();
  };

  const resetFormOnTimeout = () => {
    fails += 1;
    if (hasExceededFails(fails, ctx.maxFails)) {
      finish(false);
      return;
    }
    resetCount += 1;
    fields = generateTypingForm(ctx.difficulty, rng);
    activeIdx = 0;
    endsAt = Date.now() + cfg.timeMs;
    renderFields();
    if (!isSpectator) fieldControls[0]?.focus?.();
    emitState(true);
  };

  const loop = () => {
    if (destroyed) return;
    const left = Math.max(0, endsAt - Date.now());
    ctx.updateHud?.({ fails, timeLeftMs: left, totalTimeMs: cfg.timeMs });
    if (left <= 0) {
      resetFormOnTimeout();
      if (destroyed) return;
    }
    emitState(false);
    rafId = win.requestAnimationFrame(loop);
  };

  const mount = (container) => {
    container.innerHTML = "";
    const wrap = doc.createElement("div");
    wrap.className = "skillcheck-typing";
    const status = doc.createElement("div");
    status.className = "skillcheck-game-status";
    status.textContent = "Erros apenas destacam o campo; esgotar o tempo consome 1 falha e reseta.";
    wrap.appendChild(status);
    listEl = doc.createElement("div");
    listEl.className = "skillcheck-typing-list";
    wrap.appendChild(listEl);
    container.appendChild(wrap);
    renderFields();

    if (!isSpectator) {
      fieldControls[0]?.focus?.();
      emitState(true);
      rafId = win.requestAnimationFrame(loop);
    }
  };

  const applySnapshot = (snapshot) => {
    if (!snapshot?.fields) return;
    const changed = snapshot.resetCount !== resetCount || snapshot.fields.length !== fields.length;
    resetCount = snapshot.resetCount ?? 0;
    activeIdx = snapshot.activeIdx ?? 0;
    fields = snapshot.fields.map((f) => ({ ...f, target: f.target ?? "" }));
    if (changed) renderFields();
    else syncDOM();
  };

  const destroy = () => {
    destroyed = true;
    if (rafId !== null) win.cancelAnimationFrame(rafId);
  };

  return { mount, applySnapshot, destroy };
}
