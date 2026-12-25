import { DIFFICULTIES, GAME_TYPES, MODULE_ID, TEMPLATE_ROOT, formatTimeMs } from "./constants.mjs";

/** Publicado exclusivamente pelo cliente do jogador alvo para evitar cards duplicados. */
export async function postResultChatCard(result, session) {
  const gameInfo = GAME_TYPES[result.gameType] ?? { label: result.gameType, icon: "fa-solid fa-dice" };
  const diffInfo = DIFFICULTIES[result.difficulty] ?? { label: result.difficulty };
  const targetUser = game.users.get(session.targetUserId);

  const context = {
    success: Boolean(result.success),
    statusLabel: result.success ? "SUCESSO" : "FALHA",
    title: session.title || "",
    playerName: targetUser?.name ?? game.user.name,
    gameLabel: gameInfo.label,
    gameIcon: gameInfo.icon,
    difficultyLabel: diffInfo.label,
    fails: result.fails,
    maxFails: result.maxFails,
    timeFormatted: formatTimeMs(result.timeMs)
  };

  const content = await foundry.applications.handlebars.renderTemplate(
    `${TEMPLATE_ROOT}/chat-card.hbs`,
    context
  );

  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ user: game.user }),
    content,
    flags: { [MODULE_ID]: result }
  });
}
