import { DIFFICULTIES, GAME_TYPES, TEMPLATE_ROOT } from "./constants.mjs";
import { launchSession } from "./socket.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

let launcherInstance = null;

export class SkillcheckLauncherApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "skillcheck-plus-launcher",
    classes: ["skillcheck-app", "skillcheck-launcher-app"],
    tag: "div",
    window: {
      title: "Skillcheck+ — Lançar Desafio",
      icon: "fa-solid fa-microchip",
      minimizable: true,
      resizable: false
    },
    position: {
      width: 380,
      height: "auto"
    },
    actions: {
      launch: SkillcheckLauncherApp.#onLaunch
    }
  };

  static PARTS = {
    form: {
      template: `${TEMPLATE_ROOT}/launcher.hbs`,
      root: true
    }
  };

  _canRender() {
    if (!game.user.isGM) return false;
    return undefined;
  }

  async _prepareContext() {
    const activeUsers = [...game.users.values()]
      .filter((u) => u.active)
      .sort((a, b) => Number(a.isGM) - Number(b.isGM) || a.name.localeCompare(b.name));

    const users = activeUsers.map((u) => ({
      id: u.id,
      name: u.isGM ? `${u.name} [GM]` : u.name,
      selected: false
    }));
    if (users.length > 0) users[0].selected = true;

    return {
      games: Object.values(GAME_TYPES),
      difficulties: Object.values(DIFFICULTIES),
      users,
      defaultMaxFails: 1
    };
  }

  static async #onLaunch(event, target) {
    event.preventDefault();
    const form = target.closest("form");
    if (!form) return;

    const formData = new FormData(form);
    const targetUserId = String(formData.get("targetUserId") ?? "").trim();
    if (!targetUserId) {
      ui.notifications.warn("Skillcheck+: selecione um jogador alvo conectado.");
      return;
    }

    const maxFailsRaw = Number(formData.get("maxFails"));
    const maxFails = Number.isFinite(maxFailsRaw) ? Math.max(0, Math.floor(maxFailsRaw)) : 1;

    launchSession({
      gameType: String(formData.get("gameType") ?? "memory"),
      difficulty: String(formData.get("difficulty") ?? "easy"),
      maxFails,
      targetUserId,
      spectate: form.querySelector('input[name="spectate"]')?.checked ?? false,
      title: String(formData.get("title") ?? "").trim()
    });
  }
}

export function openLauncher() {
  if (!game.user.isGM) return;
  if (launcherInstance?.rendered) {
    launcherInstance.close();
    launcherInstance = null;
    return;
  }
  launcherInstance = new SkillcheckLauncherApp();
  launcherInstance.render({ force: true });
}
