export const MODULE_ID = "skillcheck-plus";
export const SOCKET_CHANNEL = `module.${MODULE_ID}`;
export const TEMPLATE_ROOT = `modules/${MODULE_ID}/templates`;
export const SPECTATE_THROTTLE_MS = 80;

export const GAME_TYPES = Object.freeze({
  memory: {
    id: "memory",
    label: "Memória",
    subtitle: "Hacking / Padrão",
    icon: "fa-solid fa-table-cells"
  },
  connection: {
    id: "connection",
    label: "Conexão",
    subtitle: "Circuito / Fluxo",
    icon: "fa-solid fa-diagram-project"
  },
  timing: {
    id: "timing",
    label: "Timing",
    subtitle: "Arrombamento / Travas",
    icon: "fa-solid fa-sliders"
  },
  typing: {
    id: "typing",
    label: "Digitação",
    subtitle: "Protocolo / Papelada",
    icon: "fa-solid fa-keyboard"
  },
  mash: {
    id: "mash",
    label: "Button Mash",
    subtitle: "Força / Resistência",
    icon: "fa-solid fa-dumbbell"
  }
});

export const DIFFICULTIES = Object.freeze({
  easy: { id: "easy", label: "Fácil" },
  medium: { id: "medium", label: "Médio" },
  hard: { id: "hard", label: "Difícil" }
});

/** Determinista (mulberry32) para que seeds reproduzam o mesmo desafio. */
export function createRng(seed = 1) {
  let state = (Number(seed) >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Com maxFails = 0, a primeira falha já encerra o desafio (morte súbita). */
export function hasExceededFails(fails, maxFails) {
  return fails > maxFails;
}

export function formatTimeMs(ms) {
  const safe = Math.max(0, Number(ms) || 0);
  return `${(safe / 1000).toFixed(1)}s`;
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
