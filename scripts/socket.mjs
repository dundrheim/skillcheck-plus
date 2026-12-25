import { SOCKET_CHANNEL, SPECTATE_THROTTLE_MS } from "./constants.mjs";

const activeSessions = new Map();
const lastSeqBySession = new Map();
let registered = false;
let windowFactory = null;

export function configureSocketWindowFactory(factory) {
  windowFactory = factory;
}

export function registerSessionWindow(sessionId, app) {
  activeSessions.set(sessionId, app);
  lastSeqBySession.set(sessionId, -1);
}

export function unregisterSessionWindow(sessionId) {
  activeSessions.delete(sessionId);
  lastSeqBySession.delete(sessionId);
}

export function registerSocket() {
  if (registered) return;
  game.socket.on(SOCKET_CHANNEL, onSocketMessage);
  registered = true;
}

export function emitSocket(payload, { localDispatch = false } = {}) {
  game.socket.emit(SOCKET_CHANNEL, payload);
  if (localDispatch) onSocketMessage(payload);
}

/** Cria um emissor com throttle (~80ms) para snapshots contínuos de rAF. */
export function createStateThrottler(sendFn, intervalMs = SPECTATE_THROTTLE_MS) {
  let lastSentAt = 0;
  let seq = 0;
  let timerId = null;
  let pending = null;

  const flush = () => {
    timerId = null;
    if (!pending) return;
    const item = pending;
    pending = null;
    lastSentAt = Date.now();
    seq += 1;
    sendFn({ ...item, seq });
  };

  return {
    push(payload, immediate = false) {
      if (immediate) {
        if (timerId !== null) {
          clearTimeout(timerId);
          timerId = null;
        }
        pending = null;
        lastSentAt = Date.now();
        seq += 1;
        sendFn({ ...payload, seq });
        return;
      }

      const now = Date.now();
      const elapsed = now - lastSentAt;
      if (elapsed >= intervalMs) {
        pending = null;
        lastSentAt = now;
        seq += 1;
        sendFn({ ...payload, seq });
        return;
      }

      pending = payload;
      if (timerId === null) {
        timerId = setTimeout(flush, intervalMs - elapsed);
      }
    },
    cancel() {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      pending = null;
    }
  };
}

export function launchSession({ gameType, difficulty, maxFails, targetUserId, spectate, title }) {
  if (!game.user.isGM) return;
  const sessionId = foundry.utils.randomID();
  const seed = (Math.random() * 0xffffffff) >>> 0;
  const payload = {
    type: "start",
    sessionId,
    gmUserId: game.user.id,
    targetUserId,
    gameType,
    difficulty,
    maxFails,
    spectate: Boolean(spectate),
    title: String(title ?? "").trim(),
    seed,
    config: {}
  };

  const shouldOpenLocally = game.user.id === targetUserId || Boolean(spectate);
  emitSocket(payload, { localDispatch: shouldOpenLocally });
}

function onSocketMessage(message) {
  if (!message || typeof message !== "object" || !message.sessionId) return;
  const { type, sessionId } = message;

  if (type === "start") {
    handleStart(message);
    return;
  }

  const app = activeSessions.get(sessionId);
  if (!app) return;

  if (type === "begin") {
    if (message.senderId !== app.session.targetUserId) return;
    app.handleRemoteBegin(message.startedAt);
  } else if (type === "state") {
    if (message.senderId !== app.session.targetUserId) return;
    const prevSeq = lastSeqBySession.get(sessionId) ?? -1;
    if (typeof message.seq !== "number" || message.seq <= prevSeq) return;
    lastSeqBySession.set(sessionId, message.seq);
    app.handleRemoteState(message);
  } else if (type === "finish") {
    if (message.senderId !== app.session.targetUserId) return;
    app.handleRemoteFinish(message.result);
  } else if (type === "abort") {
    const allowed = message.senderId === app.session.targetUserId
      || message.senderId === app.session.gmUserId;
    if (!allowed) return;
    app.handleRemoteAbort(message.reason);
  }
}

function handleStart(message) {
  const gmUser = game.users.get(message.gmUserId);
  if (!gmUser?.isGM) return;
  if (!windowFactory) return;

  const isTarget = game.user.id === message.targetUserId;
  if (!isTarget && !message.spectate) return;

  const existing = activeSessions.get(message.sessionId);
  if (existing) existing.close();

  const app = windowFactory(message, { isSpectator: !isTarget });
  registerSessionWindow(message.sessionId, app);
  app.render({ force: true });
}
