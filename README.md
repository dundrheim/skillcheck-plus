# Skillcheck+

Módulo para **Foundry VTT v14** (`14.371`) com 5 minigames rápidos em HTML/CSS/JS puro (`ApplicationV2` + `HandlebarsApplicationMixin`), sem build e com modo espectador em tempo real via `game.socket`.

## Minigames

1. **Memória** (Hacking / Padrão): reproduza o padrão colorido em grids `4x4`, `6x6` ou `8x8` com símbolos para acessibilidade.
2. **Conexão** (Circuito / Fluxo): gire peças (`90°`) para energizar de **A** até **B** (com nó intermediário obrigatório e peças travadas no Difícil).
3. **Timing** (Arrombamento / Travas): trave o marcador dentro da zona alvo com `Espaço` ou clique.
4. **Digitação** (Protocolo / Papelada): preencha códigos alfanuméricos e seleções rápidas antes do tempo acabar (erros de digitação não consomem falha; apenas timeout reseta e consome falha).
5. **Button Mash** (Força / Resistência): pressione `Espaço` ou clique rapidamente para chegar a `100%` antes que a barra zere ou o tempo acabe.

## Uso

1. Copie ou clone esta pasta em `Data/modules/skillcheck-plus`.
2. Ative **Skillcheck+** nas configurações de módulos do mundo (Foundry VTT v14).
3. Como GM, clique no botão **Skillcheck+** na barra lateral de controles de Token (`controls.tokens.tools`).
4. Escolha minigame, dificuldade, falhas permitidas, jogador alvo, título opcional e se deseja ativar o **Modo Espectador**.
5. O desafio abre na tela do jogador alvo com o botão **Iniciar** (o cronômetro só começa ao clicar). Ao terminar, um card limpo é postado no Chat.

## Testes

```bash
node --check scripts/*.mjs scripts/games/*.mjs tests/*.mjs
node --test tests/games-logic.test.mjs
```
