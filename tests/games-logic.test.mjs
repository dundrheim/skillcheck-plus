import test from "node:test";
import assert from "node:assert/strict";

import { createRng, hasExceededFails, formatTimeMs } from "../scripts/constants.mjs";
import { generateMemoryRound, getMemoryConfig } from "../scripts/games/memory.mjs";
import { generateConnectionBoard, evaluateCircuit, getConnectionConfig, rotateMask } from "../scripts/games/connection.mjs";
import { createTimingBars, getTimingConfig, isTimingHit } from "../scripts/games/timing.mjs";
import { generateTypingForm, getTypingConfig, matchesCode } from "../scripts/games/typing.mjs";
import { getMashConfig, stepMashState } from "../scripts/games/mash.mjs";

test("constants: createRng é determinístico e hasExceededFails respeita morte súbita", () => {
  const a = createRng(12345);
  const b = createRng(12345);
  assert.equal(a(), b());
  assert.equal(a(), b());
  assert.equal(hasExceededFails(0, 0), false);
  assert.equal(hasExceededFails(1, 0), true);
  assert.equal(hasExceededFails(2, 2), false);
  assert.equal(hasExceededFails(3, 2), true);
  assert.equal(formatTimeMs(9450), "9.4s");
});

test("memory: gera tiles únicos com cores dentro da paleta da dificuldade", () => {
  for (const diff of ["easy", "medium", "hard"]) {
    const cfg = getMemoryConfig(diff);
    const rng = createRng(42);
    const tiles = generateMemoryRound(cfg.gridSize, cfg.colorCount, cfg.baseTiles, rng);
    const keys = Object.keys(tiles).map(Number);
    assert.equal(keys.length, cfg.baseTiles);
    for (const k of keys) {
      assert.ok(k >= 0 && k < cfg.gridSize * cfg.gridSize);
      assert.ok(tiles[k] >= 0 && tiles[k] < cfg.colorCount);
    }
  }
});

test("connection: rotateMask gira corretamente e tabuleiros são 100% solucionáveis (30 seeds/dificuldade)", () => {
  assert.equal(rotateMask(1, 1), 2);
  assert.equal(rotateMask(1, 4), 1);

  for (const diff of ["easy", "medium", "hard"]) {
    const cfg = getConnectionConfig(diff);
    for (let seed = 1; seed <= 30; seed += 1) {
      const board = generateConnectionBoard(cfg.size, cfg, createRng(seed * 97));
      const initialEval = evaluateCircuit(board);
      assert.equal(initialEval.solved, false, `seed ${seed} (${diff}) começou resolvida`);

      if (diff === "hard") {
        const lockedCount = board.tiles.filter((t) => t.locked).length;
        assert.ok(lockedCount >= 2, `seed ${seed} (hard) sem peças travadas`);
      }

      // Restaura as rotações solucionadas e confirma conectividade total A -> (waypoint) -> B.
      board.tiles.forEach((t) => { t.rot = t.solvedRot; });
      const solvedEval = evaluateCircuit(board);
      assert.equal(solvedEval.solved, true, `seed ${seed} (${diff}) não é solucionável`);
    }
  }
});

test("timing: cria barras corretas, estreita zona e valida bordas", () => {
  const easy = createTimingBars("easy", createRng(7));
  const med = createTimingBars("medium", createRng(7));
  const hard = createTimingBars("hard", createRng(7));
  assert.equal(easy.length, getTimingConfig("easy").count);
  assert.equal(med.length, getTimingConfig("medium").count);
  assert.equal(hard.length, getTimingConfig("hard").count);

  const w0 = hard[0].zoneEnd - hard[0].zoneStart;
  const wLast = hard[hard.length - 1].zoneEnd - hard[hard.length - 1].zoneStart;
  assert.ok(wLast < w0);

  const bar = { zoneStart: 0.4, zoneEnd: 0.6 };
  assert.equal(isTimingHit(0.4, bar), true);
  assert.equal(isTimingHit(0.5, bar), true);
  assert.equal(isTimingHit(0.6, bar), true);
  assert.equal(isTimingHit(0.399, bar), false);
  assert.equal(isTimingHit(0.601, bar), false);
});

test("typing: gera quantidade certa de campos, sem caracteres ambíguos e valida código", () => {
  for (const diff of ["easy", "medium", "hard"]) {
    const cfg = getTypingConfig(diff);
    const form = generateTypingForm(diff, createRng(99));
    assert.equal(form.length, cfg.totalFields);
    assert.equal(form.filter((f) => f.kind === "select").length, cfg.selectCount);
    for (const f of form.filter((x) => x.kind === "text")) {
      assert.equal(f.target.length, cfg.codeLen);
      assert.ok(!/[01IO]/.test(f.target));
    }
  }
  assert.equal(matchesCode(" ab23 ", "AB23"), true);
  assert.equal(matchesCode("ab24", "AB23"), false);
});

test("mash: decai quando armado, drena em 0% e vence em 100%", () => {
  const cfg = getMashConfig("medium");
  const idle = stepMashState({ progress: 0, armed: false }, 1, cfg);
  assert.equal(idle.outcome, "running");
  assert.equal(idle.state.progress, 0);

  const decaying = stepMashState({ progress: 50, armed: true }, 0.5, cfg);
  assert.equal(decaying.outcome, "running");
  assert.ok(decaying.state.progress < 50);

  const drained = stepMashState({ progress: 5, armed: true }, 1, cfg);
  assert.equal(drained.outcome, "drained");
  assert.equal(drained.state.progress, 0);

  const won = stepMashState({ progress: 100, armed: true }, 0.016, cfg);
  assert.equal(won.outcome, "win");
});
