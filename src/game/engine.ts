// src/game/engine.ts

import type {
    BoardData,
    CardEffect,
    CardOption,
    CardResult,
    GameConfig,
    GameState,
    Player,
    TileType,
    WildcardType,
    Zone,
  } from "./types";
import { drawCard } from "./deck";
  
  export function defaultConfig(totalTiles: number): GameConfig {
    return {
      failBackByZone: { 1: 2, 2: 4, 3: 6 },
      successForwardByZone: { 1: 0, 2: 0, 3: 0 },
      coinsOnSuccessByZone: { 1: 2, 2: 4, 3: 7 },
      coinsOnFailByZone: { 1: -1, 2: -3, 3: -6 },
      finishTile: totalTiles,
      finalStreakNeeded: 3,
      wildcardCosts: {
        SHIELD: 4,
        SKIP: 4,
        REROLL: 3,
        STEAL_COINS: 5,
        PUSH_BACK: 5,
        FREEZE: 6,
        SWAP: 7,
        PASS_CARD: 4,
      },
    };
  }
  
  export function getZone(board: BoardData, position: number): Zone {
    const z = board.zones.find((x) => position >= x.start && position <= x.end);
    return (z?.zone ?? 1) as Zone;
  }
  
  export function clampPosition(board: BoardData, pos: number): number {
    if (pos < 1) return 1;
    if (pos > board.totalTiles) return board.totalTiles;
    return pos;
  }
  
  export function tileTypeAt(board: BoardData, position: number): TileType {
    const t = board.tiles.find((x) => x.i === position);
    return (t?.type ?? "RETO") as TileType;
  }
  
  export function rollDie(): number {
    return Math.floor(Math.random() * 6) + 1;
  }
  
  export function initGame(board: BoardData, playerNames: string[]): GameState {
    const players: Player[] = playerNames.map((name, idx) => ({
      id: `p${idx + 1}`,
      name,
      position: 1,
      coins: 0,
      wildcards: {
        SHIELD: 0,
        SKIP: 0,
        REROLL: 0,
        STEAL_COINS: 0,
        PUSH_BACK: 0,
        FREEZE: 0,
        SWAP: 0,
        PASS_CARD: 0,
      },
      skipTurns: 0,
    }));
  
    const config = defaultConfig(board.totalTiles);
  
    const finalStreak: Record<string, number> = {};
    for (const p of players) finalStreak[p.id] = 0;
  
    return {
      phase: "TURN_START",
      board,
      config,
      players,
      currentPlayerIndex: 0,
      finalStreak,
    };
  }
  
  export function currentPlayer(state: GameState): Player {
    return state.players[state.currentPlayerIndex];
  }
  
  export function startTurn(state: GameState): GameState {
    const next: GameState = {
      ...state,
      phase: "TURN_START",
      lastRoll: undefined,
      currentTileType: undefined,
      currentCard: undefined,
      currentCardTargetPlayerId: undefined,
      currentDuel: undefined,
    };
    return ensureCurrentPlayerNotSkipped(next);
  }

  function updatePlayer(state: GameState, player: Player): GameState {
    return {
      ...state,
      players: state.players.map((p) => (p.id === player.id ? player : p)),
    };
  }

  function getPlayerById(state: GameState, playerId: string): Player | undefined {
    return state.players.find((p) => p.id === playerId);
  }

  function cardTargetPlayerId(state: GameState): string {
    return state.currentCardTargetPlayerId ?? currentPlayer(state).id;
  }

  function startDuel(
    state: GameState,
    opponentId: string,
    duel: NonNullable<CardEffect["duel"]>
  ): GameState {
    const challenger = currentPlayer(state);
    if (!getPlayerById(state, opponentId)) return state;
    if (opponentId === challenger.id) return state;

    return {
      ...state,
      phase: "DUEL",
      currentDuel: {
        challengerId: challenger.id,
        opponentId,
        prompt: duel.prompt,
        winMove: duel.winMove,
        loseMove: duel.loseMove,
        winCoins: duel.winCoins,
        loseCoins: duel.loseCoins,
      },
    };
  }

  function ensureCurrentPlayerNotSkipped(state: GameState): GameState {
    if (state.phase === "GAME_OVER") return state;

    let s: GameState = state;
    // máximo una vuelta completa para evitar bucles
    for (let i = 0; i < s.players.length; i++) {
      const p = currentPlayer(s);
      const skips = p.skipTurns ?? 0;
      if (skips <= 0) return s;

      // consume 1 skip y pasa al siguiente
      const updated = updatePlayer(s, { ...p, skipTurns: Math.max(0, skips - 1) });
      s = {
        ...updated,
        currentPlayerIndex: (updated.currentPlayerIndex + 1) % updated.players.length,
        phase: "TURN_START",
        lastRoll: undefined,
        currentTileType: undefined,
        currentCard: undefined,
      } as GameState;
    }
    return s;
  }

  function consumeShieldIfNeeded(player: Player, effect?: CardEffect): {
    player: Player;
    effect?: CardEffect;
  } {
    if (!effect) return { player, effect };

    const hasNegativeMove = (effect.move ?? 0) < 0;
    const hasNegativeCoins = (effect.coins ?? 0) < 0;
    if (!player.shieldActive || (!hasNegativeMove && !hasNegativeCoins)) {
      return { player, effect };
    }

    return {
      player: { ...player, shieldActive: false },
      effect: {
        ...effect,
        move: hasNegativeMove ? 0 : effect.move,
        coins: hasNegativeCoins ? 0 : effect.coins,
      },
    };
  }

  function applyEffect(state: GameState, effect?: CardEffect): GameState {
    if (!effect) return state;

    const player = currentPlayer(state);
    const { player: updatedPlayer, effect: guardedEffect } = consumeShieldIfNeeded(
      player,
      effect
    );

    const moveDelta = guardedEffect?.move ?? 0;
    const coinDelta = guardedEffect?.coins ?? 0;
    const newPos = clampPosition(state.board, updatedPlayer.position + moveDelta);

    return updatePlayer(state, {
      ...updatedPlayer,
      position: newPos,
      coins: Math.max(0, updatedPlayer.coins + coinDelta),
    });
  }

  function applyEffectToAll(state: GameState, effect?: CardEffect): GameState {
    if (!effect) return state;

    let s = state;
    for (const pl of s.players) {
      s = applyEffectToPlayer(s, pl.id, effect);
    }
    return s;
  }

  function applyEffectToPlayer(
    state: GameState,
    playerId: string,
    effect?: CardEffect
  ): GameState {
    if (!effect) return state;
    const target = getPlayerById(state, playerId);
    if (!target) return state;

    const { player: updatedPlayer, effect: guardedEffect } = consumeShieldIfNeeded(
      target,
      effect
    );

    const moveDelta = guardedEffect?.move ?? 0;
    const coinDelta = guardedEffect?.coins ?? 0;
    const freezeTurns = guardedEffect?.freezeTurns ?? 0;
    const newPos = clampPosition(state.board, updatedPlayer.position + moveDelta);

    return updatePlayer(state, {
      ...updatedPlayer,
      position: newPos,
      coins: Math.max(0, updatedPlayer.coins + coinDelta),
      skipTurns: Math.max(0, (updatedPlayer.skipTurns ?? 0) + freezeTurns),
    });
  }

  function applyStealCoins(state: GameState, targetPlayerId: string, amount: number): GameState {
    const actor = currentPlayer(state);
    const target = getPlayerById(state, targetPlayerId);
    if (!target) return state;
    if (targetPlayerId === actor.id) return state;

    const stealAmount = Math.max(0, Math.min(amount, target.coins));
    if (stealAmount <= 0) return state;

    const beforeTarget = getPlayerById(state, targetPlayerId);
    if (!beforeTarget) return state;

    // aplica pérdida al target respetando escudo
    const afterTargetState = applyEffectToPlayer(state, targetPlayerId, { coins: -stealAmount });
    const afterTarget = getPlayerById(afterTargetState, targetPlayerId);
    if (!afterTarget) return afterTargetState;

    const stolen = Math.max(0, beforeTarget.coins - afterTarget.coins);
    if (stolen <= 0) return afterTargetState;

    const actorAfter = getPlayerById(afterTargetState, actor.id);
    if (!actorAfter) return afterTargetState;

    return updatePlayer(afterTargetState, {
      ...actorAfter,
      coins: actorAfter.coins + stolen,
    });
  }

  function applySwapPositions(state: GameState, targetPlayerId: string): GameState {
    const actor = currentPlayer(state);
    if (targetPlayerId === actor.id) return state;
    const a = getPlayerById(state, actor.id);
    const t = getPlayerById(state, targetPlayerId);
    if (!a || !t) return state;

    const players = state.players.map((p) => {
      if (p.id === a.id) return { ...p, position: t.position };
      if (p.id === t.id) return { ...p, position: a.position };
      return p;
    });

    return { ...state, players };
  }

  function applyGiveWildcardToPlayer(
    state: GameState,
    playerId: string,
    give: NonNullable<CardEffect["giveWildcard"]>
  ): GameState {
    const target = getPlayerById(state, playerId);
    if (!target) return state;

    const count = give.count ?? 1;
    if (count <= 0) return state;

    const cost = give.costCoins ?? 0;
    if (cost > 0 && target.coins < cost) return state;

    return updatePlayer(state, {
      ...target,
      coins: Math.max(0, target.coins - cost),
      wildcards: {
        ...target.wildcards,
        [give.type]: (target.wildcards[give.type] ?? 0) + count,
      },
    });
  }

  function consumeWildcard(player: Player, type: WildcardType): Player {
    return {
      ...player,
      wildcards: {
        ...player.wildcards,
        [type]: Math.max(0, (player.wildcards[type] ?? 0) - 1),
      },
    };
  }

  export function buyWildcard(state: GameState, type: WildcardType): GameState {
    if (state.phase !== "TURN_START") return state;

    const player = currentPlayer(state);
    const cost = state.config.wildcardCosts[type];
    if (player.coins < cost) return state;

    return updatePlayer(state, {
      ...player,
      coins: player.coins - cost,
      wildcards: {
        ...player.wildcards,
        [type]: (player.wildcards[type] ?? 0) + 1,
      },
    });
  }

  export function useShield(state: GameState): GameState {
    const player = currentPlayer(state);
    if ((player.wildcards.SHIELD ?? 0) <= 0) return state;

    return updatePlayer(state, {
      ...player,
      wildcards: {
        ...player.wildcards,
        SHIELD: Math.max(0, (player.wildcards.SHIELD ?? 0) - 1),
      },
      shieldActive: true,
    });
  }

  export function useWildcard(
    state: GameState,
    type: WildcardType,
    targetPlayerId?: string
  ): GameState {
    if (state.phase === "GAME_OVER") return state;

    const actor = currentPlayer(state);
    if ((actor.wildcards[type] ?? 0) <= 0) return state;

    // Comodines existentes
    if (type === "SHIELD") return useShield(state);
    if (type === "SKIP") return skipCurrentCard(state);
    if (type === "REROLL") return rerollCurrentCard(state);

    if (type === "PASS_CARD") {
      if (state.phase !== "CARD") return state;
      if (!targetPlayerId) return state;
      if (targetPlayerId === actor.id) return state;
      if (!getPlayerById(state, targetPlayerId)) return state;

      const consumed = updatePlayer(state, consumeWildcard(actor, type));
      return { ...consumed, currentCardTargetPlayerId: targetPlayerId };
    }

    // Ofensivos: requieren objetivo
    if (!targetPlayerId) return state;
    if (targetPlayerId === actor.id) return state;

    const target = getPlayerById(state, targetPlayerId);
    if (!target) return state;

    // consume comodín del actor
    let s = updatePlayer(state, consumeWildcard(actor, type));

    if (type === "STEAL_COINS") {
      const amount = Math.min(2, target.coins);
      const beforeTarget = getPlayerById(s, targetPlayerId);
      if (!beforeTarget) return s;

      // aplica efecto negativo al target (respeta escudo)
      const afterTargetState = applyEffectToPlayer(s, targetPlayerId, { coins: -amount });
      const afterTarget = getPlayerById(afterTargetState, targetPlayerId);
      if (!afterTarget) return afterTargetState;

      const stolen = Math.max(0, beforeTarget.coins - afterTarget.coins);
      const actorAfter = getPlayerById(afterTargetState, actor.id);
      if (!actorAfter) return afterTargetState;

      return updatePlayer(afterTargetState, {
        ...actorAfter,
        coins: actorAfter.coins + stolen,
      });
    }

    if (type === "PUSH_BACK") {
      return applyEffectToPlayer(s, targetPlayerId, { move: -3 });
    }

    if (type === "FREEZE") {
      const t = getPlayerById(s, targetPlayerId);
      if (!t) return s;
      return updatePlayer(s, { ...t, skipTurns: (t.skipTurns ?? 0) + 1 });
    }

    if (type === "SWAP") {
      const a = getPlayerById(s, actor.id);
      const t = getPlayerById(s, targetPlayerId);
      if (!a || !t) return s;

      const players = s.players.map((p) => {
        if (p.id === a.id) return { ...p, position: t.position };
        if (p.id === t.id) return { ...p, position: a.position };
        return p;
      });

      return { ...s, players };
    }

    return s;
  }

  export function rerollCurrentCard(state: GameState): GameState {
    if (state.phase !== "CARD" || !state.currentCard) return state;

    const player = currentPlayer(state);
    if ((player.wildcards.REROLL ?? 0) <= 0) return state;

    const zone = getZone(state.board, player.position);
    const newCard = drawCard(state.currentCard.type, zone);

    const updated = updatePlayer(state, {
      ...player,
      wildcards: {
        ...player.wildcards,
        REROLL: Math.max(0, (player.wildcards.REROLL ?? 0) - 1),
      },
    });

    return {
      ...updated,
      currentCard: newCard,
    };
  }

  export function skipCurrentCard(state: GameState): GameState {
    if (state.phase !== "CARD") return state;

    const player = currentPlayer(state);
    if ((player.wildcards.SKIP ?? 0) <= 0) return state;

    const updated = updatePlayer(state, {
      ...player,
      wildcards: {
        ...player.wildcards,
        SKIP: Math.max(0, (player.wildcards.SKIP ?? 0) - 1),
      },
    });

    return {
      ...updated,
      phase: "RESOLVING",
    };
  }

  export function applyCardOption(
    state: GameState,
    option: CardOption,
    targetPlayerId?: string
  ): GameState {
    if (state.phase !== "CARD") return state;

    const effect = option.effect;
    if (effect?.duel) {
      const duel = effect.duel;
      if (duel.target === "CHOOSE_PLAYER") {
        if (!targetPlayerId) return state;
        return startDuel(state, targetPlayerId, duel);
      }
      return state;
    }

    const targetMode = effect?.target ?? "SELF";

    let withEffect = state;
    if (targetMode === "ALL") {
      withEffect = state;
      if (effect?.giveWildcard) {
        for (const pl of state.players) {
          withEffect = applyGiveWildcardToPlayer(withEffect, pl.id, effect.giveWildcard);
        }
      }
      withEffect = applyEffectToAll(withEffect, effect);
    } else if (targetMode === "CHOOSE_PLAYER") {
      if (!targetPlayerId) return state;
      withEffect = state;

      const steal = effect?.stealCoins ?? 0;

      if (effect?.swapPositions) {
        withEffect = applySwapPositions(withEffect, targetPlayerId);
      }

      if (steal > 0) {
        withEffect = applyStealCoins(withEffect, targetPlayerId, steal);
      }

      if (effect?.giveWildcard) {
        withEffect = applyGiveWildcardToPlayer(withEffect, targetPlayerId, effect.giveWildcard);
      }

      withEffect = applyEffectToPlayer(withEffect, targetPlayerId, effect);
    } else {
      const targetId = cardTargetPlayerId(state);

      // si la carta está "pasada" a otro, estos efectos especiales actúan sobre ese objetivo
      if (targetId !== currentPlayer(state).id) {
        withEffect = state;

        const steal = effect?.stealCoins ?? 0;

        if (effect?.swapPositions) {
          withEffect = applySwapPositions(withEffect, targetId);
        }

        if (steal > 0) {
          withEffect = applyStealCoins(withEffect, targetId, steal);
        }

        if (effect?.giveWildcard) {
          withEffect = applyGiveWildcardToPlayer(withEffect, targetId, effect.giveWildcard);
        }

        withEffect = applyEffectToPlayer(withEffect, targetId, effect);
      } else {
        withEffect = state;
        if (effect?.giveWildcard) {
          withEffect = applyGiveWildcardToPlayer(withEffect, currentPlayer(state).id, effect.giveWildcard);
        }
        withEffect = applyEffect(withEffect, effect);
      }
    }
    return {
      ...withEffect,
      phase: "RESOLVING",
    };
  }

  export function applyCardEffect(
    state: GameState,
    effect?: CardEffect,
    targetPlayerId?: string
  ): GameState {
    if (state.phase !== "CARD") return state;

    if (effect?.duel) {
      const duel = effect.duel;
      if (duel.target === "CHOOSE_PLAYER") {
        if (!targetPlayerId) return state;
        return startDuel(state, targetPlayerId, duel);
      }
      return state;
    }

    const targetMode = effect?.target ?? "SELF";

    let withEffect = state;
    if (targetMode === "ALL") {
      withEffect = state;
      if (effect?.giveWildcard) {
        for (const pl of state.players) {
          withEffect = applyGiveWildcardToPlayer(withEffect, pl.id, effect.giveWildcard);
        }
      }
      withEffect = applyEffectToAll(withEffect, effect);
    } else if (targetMode === "CHOOSE_PLAYER") {
      if (!targetPlayerId) return state;
      withEffect = state;

      const steal = effect?.stealCoins ?? 0;

      if (effect?.swapPositions) {
        withEffect = applySwapPositions(withEffect, targetPlayerId);
      }

      if (steal > 0) {
        withEffect = applyStealCoins(withEffect, targetPlayerId, steal);
      }

      if (effect?.giveWildcard) {
        withEffect = applyGiveWildcardToPlayer(withEffect, targetPlayerId, effect.giveWildcard);
      }

      withEffect = applyEffectToPlayer(withEffect, targetPlayerId, effect);
    } else {
      const targetId = cardTargetPlayerId(state);

      if (targetId !== currentPlayer(state).id) {
        withEffect = state;

        const steal = effect?.stealCoins ?? 0;

        if (effect?.swapPositions) {
          withEffect = applySwapPositions(withEffect, targetId);
        }

        if (steal > 0) {
          withEffect = applyStealCoins(withEffect, targetId, steal);
        }

        if (effect?.giveWildcard) {
          withEffect = applyGiveWildcardToPlayer(withEffect, targetId, effect.giveWildcard);
        }

        withEffect = applyEffectToPlayer(withEffect, targetId, effect);
      } else {
        withEffect = state;
        if (effect?.giveWildcard) {
          withEffect = applyGiveWildcardToPlayer(withEffect, currentPlayer(state).id, effect.giveWildcard);
        }
        withEffect = applyEffect(withEffect, effect);
      }
    }
    return {
      ...withEffect,
      phase: "RESOLVING",
    };
  }
  
  export function doRoll(state: GameState, forcedRoll?: number): GameState {
    const roll = forcedRoll ?? rollDie();
    return {
      ...state,
      phase: "MOVING",
      lastRoll: roll,
    };
  }
  
  export function finishMoveAndDrawCard(state: GameState): GameState {
    const p = currentPlayer(state);
    const roll = state.lastRoll ?? 0;
  
    const newPos = clampPosition(state.board, p.position + roll);
  
    const players = state.players.map((x) =>
      x.id === p.id ? { ...x, position: newPos } : x
    );
  
    const tileType = tileTypeAt(state.board, newPos);
    const zone = getZone(state.board, newPos);
    const card = drawCard(tileType, zone);
  
    return {
      ...state,
      players,
      phase: "CARD",
      currentTileType: tileType,
      currentCard: card,
      currentCardTargetPlayerId: p.id,
    };
  }
  
  export function resolveCard(state: GameState, result: CardResult): GameState {
    const targetId = cardTargetPlayerId(state);
    const p = getPlayerById(state, targetId) ?? currentPlayer(state);
    const zone = getZone(state.board, p.position);

    const failBack = state.config.failBackByZone[zone];
    const successForward = state.config.successForwardByZone[zone];
    const coinsDelta =
      result === "COMPLETADO"
        ? state.config.coinsOnSuccessByZone[zone]
        : state.config.coinsOnFailByZone[zone];

    let newPos = p.position;
    let appliedCoins = coinsDelta;
    let shieldUsed = false;

    if (result === "COMPLETADO") {
      newPos = clampPosition(state.board, newPos + successForward);
    } else {
      if (p.shieldActive) {
        shieldUsed = true;
      } else {
        newPos = clampPosition(state.board, newPos - failBack);
      }
    }

    if (result === "NO_COMPLETADO" && p.shieldActive) {
      appliedCoins = 0;
    }

    const players = state.players.map((x) =>
      x.id === p.id
        ? { ...x, position: newPos, coins: Math.max(0, x.coins + appliedCoins) }
        : x
    );

    const playersWithShield = shieldUsed
      ? players.map((x) => (x.id === p.id ? { ...x, shieldActive: false } : x))
      : players;
  
    // Final: si estás en meta, acumulas racha; si fallas, se resetea; si sales de meta, se resetea.
    const finish = state.config.finishTile;
  
    const finalStreak = { ...state.finalStreak };
    const nowAtFinish = newPos === finish;
  
    if (nowAtFinish) {
      if (result === "COMPLETADO") finalStreak[p.id] = (finalStreak[p.id] ?? 0) + 1;
      else finalStreak[p.id] = 0;
    } else {
      finalStreak[p.id] = 0;
    }
  
    let winnerId: string | undefined = state.winnerId;
    if (nowAtFinish && finalStreak[p.id] >= state.config.finalStreakNeeded) {
      winnerId = p.id;
    }
  
    return {
      ...state,
      players: playersWithShield,
      finalStreak,
      winnerId,
      phase: winnerId ? "GAME_OVER" : "RESOLVING",
    };
  }

  export function resolveDuel(state: GameState, winnerId: string): GameState {
    if (state.phase !== "DUEL" || !state.currentDuel) return state;

    const duel = state.currentDuel;
    const challengerId = duel.challengerId;
    const opponentId = duel.opponentId;
    const loserId = winnerId === challengerId ? opponentId : challengerId;

    let s: GameState = state;
    s = applyEffectToPlayer(s, winnerId, { move: duel.winMove });
    s = applyEffectToPlayer(s, loserId, { move: duel.loseMove });

    if ((duel.winCoins ?? 0) !== 0) {
      s = applyEffectToPlayer(s, winnerId, { coins: duel.winCoins });
    }
    if ((duel.loseCoins ?? 0) !== 0) {
      s = applyEffectToPlayer(s, loserId, { coins: duel.loseCoins });
    }

    return {
      ...s,
      phase: "RESOLVING",
      currentDuel: undefined,
    };
  }
  
  export function nextPlayer(state: GameState): GameState {
    if (state.phase === "GAME_OVER") return state;
  
    const nextIndex = (state.currentPlayerIndex + 1) % state.players.length;
  
    const next: GameState = {
      ...state,
      currentPlayerIndex: nextIndex,
      phase: "TURN_START",
      lastRoll: undefined,
      currentTileType: undefined,
      currentCard: undefined,
      currentCardTargetPlayerId: undefined,
      currentDuel: undefined,
    };
    return ensureCurrentPlayerNotSkipped(next);
  }
  