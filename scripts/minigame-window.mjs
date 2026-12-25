import { DIFFICULTIES, GAME_TYPES, TEMPLATE_ROOT, formatTimeMs } from "./constants.mjs";
import { postResultChatCard } from "./chat.mjs";
import { createStateThrottler, emitSocket, unregisterSessionWindow } from "./socket.mjs";
import { createMemoryGame } from "./games/memory.mjs";
import { createConnectionGame } from "./games/connection.mjs";
import { createTimingGame } from "./games/timing.mjs";
import { createTypingGame } from "./games/typing.mjs";
import { createMashGame } from "./games/mash.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const GAME_FACTORIES = Object.freeze({
  memory: createMemoryGame,
  connection: createConnectionGame,
  timing: createTimingGame,
  typing: createTypingGame,
  mash: createMashGame
});

export class SkillcheckWindowApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["skillcheck-app", "skillcheck-window-app"],
    tag: "div",
    window: {
      title: "Skillcheck+",
      icon: "fa-solid fa-microchip",
      minimizable: true,
      resizable: false
    },
    position: {
      width: 520,
      height: "auto"
    },
    actions: {
      begin: SkillcheckWindowApp.#onBegin,
      closeWindow: SkillcheckWindowApp.#onCloseWindow,
      cancelSession: SkillcheckWindowApp.#onCancelSession
    }
  };

  static PARTS = {
    main: {
      template: `${TEMPLATE_ROOT}/minigame-window.hbs`,
      root: true
    }
  };

  constructor(session, { isSpectator = false } = {}) {
    const gameInfo = GAME_TYPES[session.gameType] ?? { label: session.gameType, icon: "fa-solid fa-dice" };
    super({
      id: `skillcheck-session-${session.sessionId}`,
      window: {
        title: session.title ? `${gameInfo.label} — ${session.title}` : `Skillcheck+: ${gameInfo.label}`,
        icon: gameInfo.icon
      }
    });
    this.session = session;
    this.isSpectator = Boolean(isSpectator);
    this.phase = "waiting"; // waiting | running | finished | aborted
    this.result = null;
    this.abortReason = "";
    this.fails = 0;
    this.gameCtrl = null;
    this.throttler = null;
    this.chatPosted = false;
  }

  async _prepareContext() {
    const gameInfo = GAME_TYPES[this.session.gameType] ?? { label: this.session.gameType, subtitle: "", icon: "fa-solid fa-dice" };
    const diffInfo = DIFFICULTIES[this.session.difficulty] ?? { label: this.session.difficulty };
    const targetUser = game.users.get(this.session.targetUserId);

    return {
      title: this.session.title || "",
      gameLabel: gameInfo.label,
      gameSubtitle: gameInfo.subtitle,
      gameIcon: gameInfo.icon,
      difficultyLabel: diffInfo.label,
      playerName: targetUser?.name ?? "Jogador",
      isSpectator: this.isSpectator,
      canCancel: game.user.isGM && (this.phase === "waiting" || this.phase === "running"),
      fails: this.result?.fails ?? this.fails,
      maxFails: this.session.maxFails,
      isWaiting: this.phase === "waiting",
      isRunning: this.phase === "running",
      isFinished: this.phase === "finished",
      isAborted: this.phase === "aborted",
      isSuccess: Boolean(this.result?.success),
      verdictLabel: this.result?.success ? "SUCESSO" : "FALHA",
      timeFormatted: this.result ? formatTimeMs(this.result.timeMs) : "--",
      abortLabel: this.abortReason === "cancelled_by_gm"
        ? "Desafio cancelado pelo GM."
        : "Desafio fechado antes de concluir."
    };
  }

  _onRender(context, options) {
    super._onRender(context, options);
    if (this.phase === "running") {
      this.#mountGameStage();
    }
  }

  #mountGameStage() {
    const stage = this.element?.querySelector(".skillcheck-stage");
    if (!stage) return;
    this.#destroyGameCtrl();

    const factory = GAME_FACTORIES[this.session.gameType];
    if (!factory) return;

    const doc = this.element.ownerDocument;
    const win = doc.defaultView;

    if (!this.isSpectator && this.session.spectate) {
      this.throttler = createStateThrottler(({ snapshot, fails, elapsedMs, timeLeftMs, seq }) => {
        emitSocket({
          type: "state",
          sessionId: this.session.sessionId,
          senderId: game.user.id,
          seq,
          fails,
          maxFails: this.session.maxFails,
          elapsedMs,
          timeLeftMs,
          snapshot
        });
      });
    }

    this.gameCtrl = factory({
      difficulty: this.session.difficulty,
      maxFails: this.session.maxFails,
      seed: this.session.seed,
      isSpectator: this.isSpectator,
      doc,
      win,
      updateHud: ({ fails, timeLeftMs, totalTimeMs }) => this.#updateHud(fails, timeLeftMs, totalTimeMs),
      onState: (snapshot, meta, immediate = false) => {
        this.fails = meta.fails ?? this.fails;
        if (this.throttler) {
          this.throttler.push({
            snapshot,
            fails: meta.fails ?? 0,
            elapsedMs: meta.elapsedMs ?? 0,
            timeLeftMs: meta.timeLeftMs ?? 0
          }, immediate);
        }
      },
      onFinish: (outcome) => this.#completeSession(outcome)
    });

    this.gameCtrl.mount(stage);
  }

  #updateHud(fails, timeLeftMs, totalTimeMs) {
    if (!this.element) return;
    this.fails = fails;
    const failsEl = this.element.querySelector(".skillcheck-hud-fails");
    if (failsEl) failsEl.textContent = `${fails} / ${this.session.maxFails}`;
    const timerEl = this.element.querySelector(".skillcheck-hud-timer");
    if (timerEl && typeof timeLeftMs === "number") {
      timerEl.textContent = formatTimeMs(timeLeftMs);
    }
    const barEl = this.element.querySelector(".skillcheck-timer-fill");
    if (barEl && totalTimeMs > 0 && typeof timeLeftMs === "number") {
      const pct = Math.max(0, Math.min(100, (timeLeftMs / totalTimeMs) * 100));
      barEl.style.width = `${pct.toFixed(1)}%`;
    }
  }

  #destroyGameCtrl() {
    this.throttler?.cancel();
    this.throttler = null;
    if (this.gameCtrl) {
      this.gameCtrl.destroy();
      this.gameCtrl = null;
    }
  }

  async #completeSession(outcome) {
    if (this.phase === "finished" || this.phase === "aborted") return;
    this.#destroyGameCtrl();

    const result = {
      success: Boolean(outcome.success),
      gameType: this.session.gameType,
      difficulty: this.session.difficulty,
      fails: outcome.fails ?? this.fails,
      maxFails: this.session.maxFails,
      timeMs: outcome.timeMs ?? 0
    };

    this.result = result;
    this.phase = "finished";

    if (!this.isSpectator) {
      emitSocket({
        type: "finish",
        sessionId: this.session.sessionId,
        senderId: game.user.id,
        result
      });
      if (!this.chatPosted) {
        this.chatPosted = true;
        await postResultChatCard(result, this.session);
      }
    }
    await this.render();
  }

  async handleRemoteBegin() {
    if (this.phase !== "waiting") return;
    this.phase = "running";
    await this.render();
  }

  handleRemoteState(message) {
    if (!this.isSpectator || this.phase !== "running") return;
    this.#updateHud(message.fails ?? 0, message.timeLeftMs, message.timeLeftMs + message.elapsedMs);
    this.gameCtrl?.applySnapshot(message.snapshot);
  }

  async handleRemoteFinish(result) {
    if (this.phase === "finished") return;
    this.#destroyGameCtrl();
    this.result = result;
    this.phase = "finished";
    await this.render();
  }

  async handleRemoteAbort(reason) {
    if (this.phase === "finished" || this.phase === "aborted") return;
    this.#destroyGameCtrl();
    this.abortReason = reason ?? "";
    this.phase = "aborted";
    await this.render();
  }

  async _onClose(options) {
    this.#destroyGameCtrl();
    if (!this.isSpectator && (this.phase === "waiting" || this.phase === "running")) {
      emitSocket({
        type: "abort",
        sessionId: this.session.sessionId,
        senderId: game.user.id,
        reason: "closed_by_player"
      });
    }
    unregisterSessionWindow(this.session.sessionId);
    return super._onClose(options);
  }

  static async #onBegin() {
    if (this.isSpectator || this.phase !== "waiting") return;
    this.phase = "running";
    if (this.session.spectate) {
      emitSocket({
        type: "begin",
        sessionId: this.session.sessionId,
        senderId: game.user.id,
        startedAt: Date.now()
      });
    }
    await this.render();
  }

  static async #onCloseWindow() {
    await this.close();
  }

  static async #onCancelSession() {
    if (!game.user.isGM) return;
    emitSocket(
      {
        type: "abort",
        sessionId: this.session.sessionId,
        senderId: game.user.id,
        reason: "cancelled_by_gm"
      },
      { localDispatch: true }
    );
  }
}
