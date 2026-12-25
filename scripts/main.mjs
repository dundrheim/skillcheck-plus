import { MODULE_ID } from "./constants.mjs";
import { openLauncher } from "./launcher.mjs";
import { SkillcheckWindowApp } from "./minigame-window.mjs";
import { configureSocketWindowFactory, registerSocket } from "./socket.mjs";

Hooks.once("ready", () => {
  configureSocketWindowFactory((session, options) => new SkillcheckWindowApp(session, options));
  registerSocket();
});

Hooks.on("getSceneControlButtons", (controls) => {
  if (!controls?.tokens?.tools) return;
  controls.tokens.tools[MODULE_ID] = {
    name: MODULE_ID,
    title: "Skillcheck+",
    icon: "fa-solid fa-microchip",
    order: Object.keys(controls.tokens.tools).length,
    button: true,
    visible: game.user.isGM,
    onChange: () => openLauncher()
  };
});
