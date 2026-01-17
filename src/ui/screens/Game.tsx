import Board from "../components/Board";

import { useEffect, useMemo, useRef, useState } from "react";
import boardData from "../../data/board.json";
import configData from "../../data/config.json";
import {
  applyCardEffect,
  applyCardOption,
  buyWildcard,
  doRoll,
  finishMoveAndDrawCard,
  initGame,
  nextPlayer,
  rerollCurrentCard,
  rollDie,
  resolveDuel,
  resolveCard,
  skipCurrentCard,
  startTurn,
  useShield,
  useWildcard,
} from "../../game/engine";
import type { GameState, WildcardType, Zone } from "../../game/types";

function zoneLabel(z: Zone) {
  return z === 1 ? "Zona 1" : z === 2 ? "Zona 2" : "Zona 3";
}

const wildcardMeta: Record<
  WildcardType,
  { label: string; icon: string; desc: string; shopClass: string; needsTarget: boolean }
> = {
  SHIELD: {
    label: "Escudo",
    icon: "🛡️",
    desc: "Bloquea el próximo efecto negativo (mov/monedas).",
    shopClass: "item-shield",
    needsTarget: false,
  },
  SKIP: {
    label: "Saltar carta",
    icon: "⏭️",
    desc: "Salta la carta actual (solo en Carta).",
    shopClass: "item-skip",
    needsTarget: false,
  },
  REROLL: {
    label: "Repetir carta",
    icon: "🎴",
    desc: "Cambia la carta por otra del mismo tipo (solo en Carta).",
    shopClass: "item-reroll",
    needsTarget: false,
  },
  STEAL_COINS: {
    label: "Robar monedas",
    icon: "🪙",
    desc: "Roba 2 monedas a un jugador.",
    shopClass: "item-steal",
    needsTarget: true,
  },
  PUSH_BACK: {
    label: "Empujón",
    icon: "💥",
    desc: "Empuja a un jugador -3 casillas.",
    shopClass: "item-push",
    needsTarget: true,
  },
  FREEZE: {
    label: "Congelar",
    icon: "🧊",
    desc: "El objetivo pierde su próximo turno.",
    shopClass: "item-freeze",
    needsTarget: true,
  },
  SWAP: {
    label: "Intercambio",
    icon: "🔄",
    desc: "Intercambia tu posición con otro jugador.",
    shopClass: "item-swap",
    needsTarget: true,
  },
  PASS_CARD: {
    label: "Pasar carta",
    icon: "🎯",
    desc: "Pasa el reto/verdad actual a otro jugador.",
    shopClass: "item-pass",
    needsTarget: true,
  },
};

export default function GameScreen(props: {
  playerNames: string[];
  onBackToLobby: () => void;
}) {
  const initial = useMemo(() => {
    const s = initGame(boardData as any, props.playerNames);
    return {
      ...s,
      config: {
        ...s.config,
        failBackByZone: configData.failBackByZone as any,
        successForwardByZone: configData.successForwardByZone as any,
        coinsOnSuccessByZone: configData.coinsOnSuccessByZone as any,
        coinsOnFailByZone: configData.coinsOnFailByZone as any,
        finalStreakNeeded: configData.finalStreakNeeded as any,
        wildcardCosts: configData.wildcardCosts as any,
      },
    } as GameState;
  }, [props.playerNames]);

  const [state, setState] = useState<GameState>(initial);
  const [animPos, setAnimPos] = useState<number | null>(null);
  const [shopOpen, setShopOpen] = useState(false);
  const [isRolling, setIsRolling] = useState(false);
  const [pulseTile, setPulseTile] = useState<number | null>(null);
  const [trailTile, setTrailTile] = useState<number | null>(null);
  const [rollPopup, setRollPopup] = useState<number | null>(null);
  const [pendingTargetWildcard, setPendingTargetWildcard] = useState<WildcardType | null>(null);
  const [toast, setToast] = useState<null | { text: string; kind?: string }>(null);
  const [highlightPlayerId, setHighlightPlayerId] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(() => {
    try {
      return localStorage.getItem("pg_muted") === "1";
    } catch {
      return false;
    }
  });
  const [screenFlash, setScreenFlash] = useState<null | { kind: string; id: number }>(null);
  const [pendingCardTarget, setPendingCardTarget] = useState<
    | null
    | { kind: "OPTION"; optionId: string }
    | { kind: "EFFECT" }
    | { kind: "DUEL_OPTION"; optionId: string }
    | { kind: "DUEL_EFFECT" }
  >(null);
  const audioRef = useRef<AudioContext | null>(null);
  const clickLockRef = useRef(false);
  const lastCardCueRef = useRef<string>("");
  const flashIdRef = useRef(0);
  const prevPhaseRef = useRef<string>("");

  useEffect(() => {
    try {
      localStorage.setItem("pg_muted", isMuted ? "1" : "0");
    } catch {
      // noop
    }
  }, [isMuted]);

  function flashFeedback(message: string, playerId?: string, kind?: string) {
    setToast({ text: message, kind });
    if (playerId) setHighlightPlayerId(playerId);
    setTimeout(() => setToast(null), 1200);
    if (playerId) setTimeout(() => setHighlightPlayerId(null), 900);

    if (kind) playFeedbackSound(kind, message);
  }

  function toastFromDelta(prev: GameState, next: GameState): { text: string; kind?: string; playerId?: string } | null {
    const changes: Array<{ kind: string; text: string; playerId?: string }> = [];

    for (const pl of next.players) {
      const before = prev.players.find((x) => x.id === pl.id);
      if (!before) continue;

      const coinDelta = (pl.coins ?? 0) - (before.coins ?? 0);
      const posDelta = (pl.position ?? 0) - (before.position ?? 0);
      const skipDelta = ((pl as any).skipTurns ?? 0) - ((before as any).skipTurns ?? 0);

      if (coinDelta !== 0) {
        changes.push({
          kind: "coins",
          text: `${pl.name} ${coinDelta > 0 ? "+" : ""}${coinDelta}🪙`,
          playerId: pl.id,
        });
      }
      if (posDelta !== 0) {
        changes.push({
          kind: "move",
          text: `${pl.name} ${posDelta > 0 ? "+" : ""}${posDelta} casillas`,
          playerId: pl.id,
        });
      }
      if (skipDelta !== 0) {
        changes.push({
          kind: "freeze",
          text: `${pl.name} ${skipDelta > 0 ? "pierde" : "recupera"} ${Math.abs(skipDelta)} turno${Math.abs(skipDelta) === 1 ? "" : "s"}`,
          playerId: pl.id,
        });
      }
    }

    if (prev.phase !== "DUEL" && next.phase === "DUEL" && next.currentDuel) {
      const opponent = next.players.find((x) => x.id === next.currentDuel?.opponentId);
      return { text: `⚔️ Duelo contra ${opponent?.name ?? "rival"}`, kind: "duel", playerId: opponent?.id };
    }

    if (changes.length === 0) return null;

    const primary = changes[0];
    const extra = changes.slice(1, 3).map((x) => x.text);
    return {
      text: extra.length ? `${primary.text} · ${extra.join(" · ")}` : primary.text,
      kind: primary.kind,
      playerId: primary.playerId,
    };
  }

  function setStateWithFeedback(reducer: (s: GameState) => GameState, overrideToast?: { text: string; kind?: string; playerId?: string }) {
    setState((prev) => {
      const next = reducer(prev);
      const t = overrideToast ?? toastFromDelta(prev, next);
      if (t) flashFeedback(t.text, t.playerId, t.kind);
      return next;
    });
  }

  function wildcardLabel(type: WildcardType): string {
    return wildcardMeta[type]?.label ?? type;
  }

  function effectToast(actorName: string, effect: any, targetName?: string): { text: string; kind?: string } | null {
    if (!effect) return null;

    if (effect.duel) {
      const prompt = effect.duel.prompt;
      return { text: `⚔️ Duelo: ${prompt ?? "elige la prueba"}`, kind: "duel" };
    }

    const parts: string[] = [];
    let kind: string | undefined;

    const isAll = effect.target === "ALL";
    const who = isAll ? "Todos" : targetName ? targetName : actorName;

    if (effect.giveWildcard) {
      const give = effect.giveWildcard;
      const count = give.count ?? 1;
      const cost = give.costCoins ?? 0;
      const costTxt = cost > 0 ? ` (-${cost}🪙)` : "";
      parts.push(`${who} recibe ${count} ${wildcardLabel(give.type)}${costTxt}`);
      kind = kind ?? "wildcard";
    }

    if (effect.stealCoins && targetName) {
      parts.push(`${actorName} roba ${effect.stealCoins}🪙 a ${targetName}`);
      kind = kind ?? "coins";
    }

    if (effect.swapPositions && targetName) {
      parts.push(`${actorName} hace swap con ${targetName}`);
      kind = kind ?? "move";
    }

    if (effect.freezeTurns) {
      parts.push(`${who} pierde ${effect.freezeTurns} turno${effect.freezeTurns === 1 ? "" : "s"}`);
      kind = kind ?? "freeze";
    }

    if (typeof effect.coins === "number" && effect.coins !== 0) {
      parts.push(`${who} ${effect.coins > 0 ? "+" : ""}${effect.coins}🪙`);
      kind = kind ?? "coins";
    }

    if (typeof effect.move === "number" && effect.move !== 0) {
      parts.push(`${who} ${effect.move > 0 ? "+" : ""}${effect.move} casillas`);
      kind = kind ?? "move";
    }

    if (parts.length === 0) return null;
    return { text: parts.join(" · "), kind };
  }

  function guardedClick(fn: () => void) {
    if (clickLockRef.current) return;
    clickLockRef.current = true;
    try {
      fn();
    } finally {
      setTimeout(() => {
        clickLockRef.current = false;
      }, 350);
    }
  }

  useEffect(() => {
    setState(initial);
    setAnimPos(null);
    setShopOpen(false);
    setIsRolling(false);
    setPulseTile(null);
    setTrailTile(null);
    setRollPopup(null);
    setPendingTargetWildcard(null);
    setPendingCardTarget(null);
    setToast(null);
    setHighlightPlayerId(null);
  }, [initial]);

  const p = state.players[state.currentPlayerIndex];
  const finish = state.config.finishTile;
  const atFinish = p.position === finish;

  const displayPosition = animPos ?? p.position;

  function getZone(position: number): Zone {
    const z = (state.board.zones as any).find(
      (x: any) => position >= x.start && position <= x.end
    );
    return (z?.zone ?? 1) as Zone;
  }

  const zone = getZone(p.position);
  const currentCard = state.currentCard;
  const canUseShield = (p.wildcards.SHIELD ?? 0) > 0 && !p.shieldActive;
  const ownedWildcards = (Object.keys(wildcardMeta) as WildcardType[]).filter(
    (type) => (p.wildcards[type] ?? 0) > 0
  );
  const cardTargetPlayer = state.players.find(
    (x) => x.id === (state.currentCardTargetPlayerId ?? p.id)
  );
  const pendingCardOption =
    pendingCardTarget?.kind === "OPTION"
      ? currentCard?.options?.find((o) => o.id === pendingCardTarget.optionId)
      : undefined;
  const pendingDuelOption =
    pendingCardTarget?.kind === "DUEL_OPTION"
      ? currentCard?.options?.find((o) => o.id === pendingCardTarget.optionId)
      : undefined;

  const duel = state.currentDuel;
  const duelChallenger = duel ? state.players.find((x) => x.id === duel.challengerId) : undefined;
  const duelOpponent = duel ? state.players.find((x) => x.id === duel.opponentId) : undefined;
  const overlayDifficultyClass = `difficulty-${currentCard?.difficulty ?? 1}`;

  const leaderboard = useMemo(() => {
    return state.players
      .slice()
      .sort((a, b) => {
        if (b.position !== a.position) return b.position - a.position;
        return b.coins - a.coins;
      });
  }, [state.players]);

  function playTone(frequency: number, duration = 0.18, volume = 0.12) {
    if (isMuted) return;
    try {
      const ctx = audioRef.current ?? new AudioContext();
      audioRef.current = ctx;
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = "triangle";
      oscillator.frequency.value = frequency;
      gain.gain.value = volume;
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start();
      oscillator.stop(ctx.currentTime + duration);
    } catch {
      // noop
    }
  }

  function playToneWave(
    frequency: number,
    duration = 0.16,
    volume = 0.12,
    type: OscillatorType = "triangle"
  ) {
    if (isMuted) return;
    try {
      const ctx = audioRef.current ?? new AudioContext();
      audioRef.current = ctx;
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = type;
      oscillator.frequency.value = frequency;
      gain.gain.value = volume;
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start();
      oscillator.stop(ctx.currentTime + duration);
    } catch {
      // noop
    }
  }

  function tileFlash(kind: string) {
    flashIdRef.current += 1;
    const id = flashIdRef.current;
    setScreenFlash({ kind, id });
    setTimeout(() => {
      setScreenFlash((x) => (x?.id === id ? null : x));
    }, 520);
  }

  function playTileTypeSound(tileType: any) {
    if (isMuted) return;
    const t = String(tileType ?? "").toUpperCase();

    if (t === "RETO") {
      playToneWave(180, 0.10, 0.14, "sawtooth");
      setTimeout(() => playToneWave(260, 0.10, 0.12, "sawtooth"), 70);
      setTimeout(() => playToneWave(200, 0.14, 0.12, "square"), 140);
      return;
    }
    if (t === "VERDAD") {
      playToneWave(392, 0.14, 0.12, "sine");
      setTimeout(() => playToneWave(494, 0.12, 0.11, "sine"), 80);
      setTimeout(() => playToneWave(587, 0.18, 0.10, "triangle"), 150);
      return;
    }
    if (t === "DECISION") {
      playToneWave(523, 0.10, 0.10, "triangle");
      setTimeout(() => playToneWave(659, 0.10, 0.10, "triangle"), 70);
      setTimeout(() => playToneWave(784, 0.14, 0.11, "triangle"), 140);
      return;
    }
    if (t === "ECONOMIA") {
      playToneWave(784, 0.06, 0.10, "square");
      setTimeout(() => playToneWave(988, 0.06, 0.10, "square"), 55);
      setTimeout(() => playToneWave(784, 0.08, 0.10, "square"), 110);
      return;
    }
    if (t === "EVENTO") {
      playToneWave(330, 0.08, 0.12, "sawtooth");
      setTimeout(() => playToneWave(660, 0.08, 0.12, "sawtooth"), 60);
      setTimeout(() => playToneWave(440, 0.16, 0.10, "triangle"), 120);
      return;
    }
    if (t === "SORPRESA") {
      playToneWave(880, 0.08, 0.10, "sine");
      setTimeout(() => playToneWave(988, 0.08, 0.10, "sine"), 60);
      setTimeout(() => playToneWave(1174, 0.14, 0.10, "triangle"), 120);
      return;
    }
  }

  function playFeedbackSound(kind: string, message?: string) {
    if (isMuted) return;
    if (kind === "coins") {
      const isGain = (message ?? "").includes("+");
      if (isGain) {
        playToneWave(880, 0.08, 0.10, "square");
        setTimeout(() => playToneWave(988, 0.08, 0.09, "square"), 70);
      } else {
        playToneWave(220, 0.12, 0.11, "sawtooth");
      }
      return;
    }
    if (kind === "freeze") {
      playToneWave(740, 0.10, 0.09, "triangle");
      setTimeout(() => playToneWave(370, 0.16, 0.12, "triangle"), 90);
      return;
    }
    if (kind === "duel") {
      playToneWave(392, 0.10, 0.12, "sawtooth");
      setTimeout(() => playToneWave(196, 0.12, 0.12, "sawtooth"), 90);
      setTimeout(() => playToneWave(392, 0.14, 0.12, "square"), 190);
      return;
    }
  }

  function playRollSound() {
    playTone(460, 0.12, 0.1);
    setTimeout(() => playTone(620, 0.12, 0.08), 80);
  }

  function playResolveSound(success: boolean) {
    playTone(success ? 660 : 220, 0.18, 0.12);
  }

  useEffect(() => {
    const phase = state.phase;
    const prevPhase = prevPhaseRef.current;
    prevPhaseRef.current = phase;

    const tileType = (state as any).currentTileType;
    const cardId = (state.currentCard as any)?.id ?? "";

    if (phase === "CARD") {
      const cue = `${tileType ?? ""}::${cardId}`;
      if (cue && cue !== lastCardCueRef.current) {
        lastCardCueRef.current = cue;
        playTileTypeSound(tileType);
        tileFlash(String(tileType ?? "RETO").toLowerCase());
      }
    }

    if (prevPhase !== "DUEL" && phase === "DUEL") {
      playFeedbackSound("duel");
      tileFlash("duel");
    }
  }, [state.phase, (state as any).currentTileType, (state.currentCard as any)?.id]);

  function animateMove() {
    const roll = state.lastRoll ?? 0;
    const start = p.position;
    const target = Math.min(start + roll, state.board.totalTiles);

    let current = start;
    setAnimPos(current);
    setPulseTile(null);
    setTrailTile(current);

    const step = () => {
      current += 1;
      setAnimPos(current);
      setTrailTile(current);

      if (current < target) {
        setTimeout(step, 120);
      } else {
        setAnimPos(null);
        setPulseTile(target);
        setTrailTile(null);
        setTimeout(() => setPulseTile(null), 900);
        setState((s) => finishMoveAndDrawCard(s));
      }
    };

    setTimeout(step, 120);
  }

  return (
    <div className="layout-game">
      {screenFlash && (
        <div
          key={screenFlash.id}
          className={`screen-flash kind-${screenFlash.kind}`}
          aria-hidden="true"
        />
      )}
      {/* Header */}
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h1 className="h2">Verdad, Reto y Resaca 🍺 (1.0 version by Xavi)</h1>
        <div className="row" style={{ gap: 10 }}>
          <button
            className="btn btn-ghost"
            onClick={() => setIsMuted((m) => !m)}
            aria-pressed={isMuted}
            title={isMuted ? "Activar sonido" : "Silenciar"}
          >
            {isMuted ? "🔇" : "🔊"}
          </button>
          <button className="btn btn-ghost" onClick={props.onBackToLobby}>
            Volver
          </button>
        </div>
      </div>

      {/* Split: sidebar + board */}
      <div className="layout-split">
        {/* SIDEBAR */}
        <div className="sidebar">
          <div className="sidebar-stack">
            {/* HUD */}
            <div className="card hud hud-focus">
              <div className="hud-grid">
                <div className="stat stat-turn">
                  <div className="stat-top">
                    <span className="stat-icon">👤</span>
                    <div className="label">Turno</div>
                  </div>
                  <div className="value">
                    {p.name}
                    {((p as any).skipTurns ?? 0) > 0 && (
                      <span style={{ marginLeft: 10, fontSize: 14, fontWeight: 900, color: "rgba(255,120,120,0.95)" }}>
                        ❄️ x{(p as any).skipTurns}
                      </span>
                    )}
                  </div>
                </div>
                <div className="stat stat-coins">
                  <div className="stat-top">
                    <span className="stat-icon">🪙</span>
                    <div className="label">Monedas</div>
                  </div>
                  <div className="value" key={`coins-${p.coins}`}>{p.coins}</div>
                </div>
                <div className="stat stat-pos">
                  <div className="stat-top">
                    <span className="stat-icon">📍</span>
                    <div className="label">Posición</div>
                  </div>
                  <div className="value">
                    <span key={`pos-${displayPosition}`}>{displayPosition}</span> / {finish}
                  </div>
                </div>
                <div className="stat stat-zone">
                  <div className="stat-top">
                    <span className="stat-icon">🗺️</span>
                    <div className="label">Zona</div>
                  </div>
                  <div className="value">{zoneLabel(zone)}</div>
                </div>

                <div className="stat">
                  <div className="stat-top">
                    <span className="stat-icon">🎒</span>
                    <div className="label">Comodines</div>
                  </div>
                  <div className="value">
                    {Object.values(p.wildcards ?? {}).reduce((a: number, b: number) => a + (b ?? 0), 0)}
                  </div>
                </div>
              </div>
            </div>

            {/* Controles */}
            <div className="card" style={{ padding: 14 }}>
              <div className="section-head" style={{ marginBottom: 10 }}>
                <div className="label">Acciones</div>
                <div className="section-badge">{state.phase}</div>
              </div>

              <div className="actions-stack">
                {state.phase === "TURN_START" && (
                  <>
                    <button
                      className="btn btn-cta btn-roll"
                      onClick={() => {
                        setIsRolling(true);
                        playRollSound();
                        const roll = rollDie();
                        setTimeout(() => {
                          setIsRolling(false);
                          setRollPopup(roll);
                          setTimeout(() => setRollPopup(null), 900);
                        }, 3000);
                        setState((s) => doRoll(s, roll));
                      }}
                    >
                      <span className={isRolling ? "dice-spin" : ""}>🎲</span>
                      <span className="btn-cta-text">
                        <span className="btn-cta-title">Tirar dado</span>
                        <span className="btn-cta-sub">Empieza tu turno</span>
                      </span>
                    </button>
                    <button
                      className="btn btn-shop"
                      onClick={() => setShopOpen((open) => !open)}
                    >
                      <span className="btn-icon">🛒</span>
                      {shopOpen ? "Cerrar tienda" : "Abrir tienda"}
                    </button>
                  </>
                )}

                {state.phase === "MOVING" && (
                  <button className="btn btn-cta btn-move" onClick={animateMove}>
                    <span className="btn-icon">🚀</span>
                    <span className="btn-cta-text">
                      <span className="btn-cta-title">Avanzar</span>
                      <span className="btn-cta-sub">{state.lastRoll} casillas</span>
                    </span>
                  </button>
                )}

                {state.phase === "CARD" && (
                  <>
                    {currentCard?.options?.length ? (
                      currentCard.options.map((option) => (
                        <button
                          key={option.id}
                          className="btn btn-primary"
                          onClick={() => {
                            guardedClick(() => {
                              playResolveSound(true);
                              if (option.effect?.duel?.target === "CHOOSE_PLAYER") {
                                setPendingCardTarget({ kind: "DUEL_OPTION", optionId: option.id });
                                return;
                              }
                              if (option.effect?.target === "CHOOSE_PLAYER") {
                                setPendingCardTarget({ kind: "OPTION", optionId: option.id });
                                return;
                              }
                              const t = effectToast(p.name, option.effect);
                              setStateWithFeedback((s) => applyCardOption(s, option), t ? { text: t.text, kind: t.kind, playerId: p.id } : undefined);
                            });
                          }}
                        >
                          {option.text}
                        </button>
                      ))
                    ) : currentCard?.type === "EVENTO" && currentCard?.effect ? (
                      <button
                        className="btn btn-primary"
                        onClick={() => {
                          guardedClick(() => {
                            playResolveSound(true);
                            if (currentCard.effect?.duel?.target === "CHOOSE_PLAYER") {
                              setPendingCardTarget({ kind: "DUEL_EFFECT" });
                              return;
                            }
                            if (currentCard.effect?.target === "CHOOSE_PLAYER") {
                              setPendingCardTarget({ kind: "EFFECT" });
                              return;
                            }
                            const t = effectToast(p.name, currentCard.effect);
                            setStateWithFeedback((s) => applyCardEffect(s, currentCard.effect), t ? { text: t.text, kind: t.kind, playerId: p.id } : undefined);
                          });
                        }}
                      >
                        Aplicar evento
                      </button>
                    ) : (
                      <>
                        <button
                          className="btn btn-primary"
                          onClick={() => {
                            guardedClick(() => {
                              playResolveSound(true);
                              setStateWithFeedback((s) => resolveCard(s, "COMPLETADO"));
                            });
                          }}
                        >
                          Completado
                        </button>
                        <button
                          className="btn"
                          onClick={() => {
                            guardedClick(() => {
                              playResolveSound(false);
                              setStateWithFeedback((s) => resolveCard(s, "NO_COMPLETADO"));
                            });
                          }}
                        >
                          No completado
                        </button>
                      </>
                    )}
                  </>
                )}

                {state.phase === "RESOLVING" && (
                  <button
                    className="btn btn-next"
                    onClick={() => setState((s) => nextPlayer(startTurn(s)))}
                  >
                    <span className="btn-icon">➡️</span>
                    Siguiente turno
                  </button>
                )}

                {state.phase === "GAME_OVER" && (
                  <button
                    className="btn btn-reset"
                    onClick={() => setState(initial)}
                  >
                    <span className="btn-icon">🔁</span>
                    Reiniciar partida
                  </button>
                )}
              </div>

              {atFinish && (
                <div
                  style={{
                    marginTop: 12,
                    color: "rgba(255,255,255,0.78)",
                    fontSize: 16,
                  }}
                >
                  Estás en meta. Racha: <b>{state.finalStreak[p.id] ?? 0}</b> /{" "}
                  <b>{state.config.finalStreakNeeded}</b>
                </div>
              )}
            </div>

            {/* Comodines */}
            {ownedWildcards.length > 0 && (
              <div className="card" style={{ padding: 14 }}>
                <div className="label" style={{ marginBottom: 10 }}>
                  Comodines
                </div>
                <div className="shop-grid">
                  {ownedWildcards.map((type) => {
                    const meta = wildcardMeta[type];
                    const count = p.wildcards[type] ?? 0;
                    const canUse =
                      count > 0 &&
                      (
                        type === "SHIELD" ||
                        type === "STEAL_COINS" ||
                        type === "PUSH_BACK" ||
                        type === "FREEZE" ||
                        type === "SWAP" ||
                        (type === "PASS_CARD" && state.phase === "CARD") ||
                        state.phase === "CARD"
                      );

                    return (
                      <div key={type} className={`shop-item owned ${meta.shopClass}`}>
                        <div className="shop-item-top">
                          <div className="shop-item-icon">{meta.icon}</div>
                          <div className="shop-item-title">{meta.label}</div>
                          <div className="shop-item-count">x{count}</div>
                        </div>
                        <div className="shop-item-desc">{meta.desc}</div>
                        <button
                          className="btn shop-use"
                          disabled={!canUse || (type === "SHIELD" && !canUseShield)}
                          onClick={() => {
                            playTone(520, 0.12, 0.1);
                            if (meta.needsTarget) {
                              setPendingTargetWildcard(type);
                            } else {
                              if (type === "SHIELD") setState((s) => useShield(s));
                              else if (type === "REROLL") setState((s) => rerollCurrentCard(s));
                              else if (type === "SKIP") setState((s) => skipCurrentCard(s));
                            }
                          }}
                        >
                          {meta.needsTarget ? "Elegir objetivo" : type === "SHIELD" ? (p.shieldActive ? "Escudo activo" : "Activar") : "Usar"}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

          </div>

          {/* Tienda (drawer) */}
          {state.phase === "TURN_START" && shopOpen && (
            <div className="shop-drawer-backdrop" onClick={() => setShopOpen(false)}>
              <div className="shop-drawer card" onClick={(e) => e.stopPropagation()}>
                <div className="shop-drawer-head">
                  <div className="label">Tienda</div>
                  <button className="btn btn-ghost" onClick={() => setShopOpen(false)}>
                    Cerrar
                  </button>
                </div>
                <div className="shop-grid">
                  {(Object.keys(wildcardMeta) as WildcardType[]).map((type) => {
                    const meta = wildcardMeta[type];
                    const cost = state.config.wildcardCosts[type];
                    return (
                      <div key={type} className={`shop-item ${meta.shopClass}`}>
                        <div className="shop-item-top">
                          <div className="shop-item-icon">{meta.icon}</div>
                          <div className="shop-item-title">{meta.label}</div>
                        </div>
                        <div className="shop-item-desc">{meta.desc}</div>
                        <button
                          className="btn shop-buy"
                          onClick={() => {
                            playTone(520, 0.1, 0.08);
                            setState((s) => buyWildcard(s, type));
                          }}
                        >
                          Comprar <span className="shop-cost">{cost}🪙</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* BOARD AREA */}
        <div className="board-area card">
          {isRolling && (
            <div className="dice-fly" aria-hidden>
              🎲
            </div>
          )}
          {rollPopup !== null && (
            <div className="roll-popup" aria-hidden>
              <div className="roll-popup-inner">{rollPopup}</div>
            </div>
          )}
          <Board
            board={state.board}
            players={state.players.map((pl) =>
              pl.id === p.id ? { ...pl, position: displayPosition } : pl
            )}
            currentPlayerId={p.id}
            pulseTile={pulseTile}
            trailTile={trailTile}
            highlightPlayerId={highlightPlayerId}
          />

          {toast && (
            <div className="toast" aria-live="polite">
              <div className={`toast-inner ${toast.kind ? `toast-${toast.kind}` : ""}`}>{toast.text}</div>
            </div>
          )}

          {/* Selector de objetivo (comodines) */}
          {pendingTargetWildcard && (
            <div className="overlay">
              <div className="overlay-inner card" style={{ maxWidth: 820 }}>
                <div className="label">Elige un objetivo</div>
                <div style={{ fontSize: 30, fontWeight: 900, marginTop: 8 }}>
                  {wildcardMeta[pendingTargetWildcard].icon} {wildcardMeta[pendingTargetWildcard].label}
                </div>
                <div style={{ marginTop: 10, color: "rgba(255,255,255,0.8)", fontSize: 18 }}>
                  {wildcardMeta[pendingTargetWildcard].desc}
                </div>
                <div className="row" style={{ flexWrap: "wrap", marginTop: 16 }}>
                  {state.players
                    .filter((pl) => pl.id !== p.id)
                    .map((pl) => (
                      <button
                        key={pl.id}
                        className="btn btn-primary"
                        onClick={() => {
                          guardedClick(() => {
                            playTone(600, 0.12, 0.1);
                            setState((s) => useWildcard(s, pendingTargetWildcard, pl.id));
                            flashFeedback(
                              `${p.name} usa ${wildcardMeta[pendingTargetWildcard].label} sobre ${pl.name}`,
                              pl.id,
                              "wildcard"
                            );
                            setPendingTargetWildcard(null);
                          });
                        }}
                      >
                        {pl.name}
                      </button>
                    ))}
                  <button
                    className="btn"
                    onClick={() => setPendingTargetWildcard(null)}
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Selector de objetivo (cartas) */}
          {pendingCardTarget && (
            <div className="overlay">
              <div className="overlay-inner card" style={{ maxWidth: 820 }}>
                <div className="label">Elige un objetivo</div>
                <div style={{ fontSize: 30, fontWeight: 900, marginTop: 8 }}>
                  🎯 Objetivo de carta
                </div>
                <div style={{ marginTop: 10, color: "rgba(255,255,255,0.8)", fontSize: 18 }}>
                  {pendingCardTarget.kind === "OPTION"
                    ? pendingCardOption?.text
                    : pendingCardTarget.kind === "DUEL_OPTION"
                      ? pendingDuelOption?.text
                      : currentCard?.text}
                </div>
                <div className="row" style={{ flexWrap: "wrap", marginTop: 16 }}>
                  {state.players.map((pl) => (
                    <button
                      key={pl.id}
                      className="btn btn-primary"
                      onClick={() => {
                        guardedClick(() => {
                          playTone(600, 0.12, 0.1);
                          if (pendingCardTarget.kind === "OPTION" && pendingCardOption) {
                            const t = effectToast(p.name, pendingCardOption.effect, pl.name);
                            setStateWithFeedback(
                              (s) => applyCardOption(s, pendingCardOption, pl.id),
                              t ? { text: t.text, kind: t.kind, playerId: pl.id } : undefined
                            );
                          } else if (pendingCardTarget.kind === "EFFECT" && currentCard?.effect) {
                            const t = effectToast(p.name, currentCard.effect, pl.name);
                            setStateWithFeedback(
                              (s) => applyCardEffect(s, currentCard.effect, pl.id),
                              t ? { text: t.text, kind: t.kind, playerId: pl.id } : undefined
                            );
                          } else if (pendingCardTarget.kind === "DUEL_OPTION" && pendingDuelOption) {
                            const t = effectToast(p.name, pendingDuelOption.effect, pl.name);
                            setStateWithFeedback(
                              (s) => applyCardOption(s, pendingDuelOption, pl.id),
                              t ? { text: t.text, kind: t.kind, playerId: pl.id } : { text: `⚔️ Duelo contra ${pl.name}`, kind: "duel", playerId: pl.id }
                            );
                          } else if (pendingCardTarget.kind === "DUEL_EFFECT" && currentCard?.effect) {
                            const t = effectToast(p.name, currentCard.effect, pl.name);
                            setStateWithFeedback(
                              (s) => applyCardEffect(s, currentCard.effect, pl.id),
                              t ? { text: t.text, kind: t.kind, playerId: pl.id } : { text: `⚔️ Duelo contra ${pl.name}`, kind: "duel", playerId: pl.id }
                            );
                          }
                          setPendingCardTarget(null);
                        });
                      }}
                    >
                      {pl.name}
                    </button>
                  ))}
                  <button className="btn" onClick={() => setPendingCardTarget(null)}>
                    Cancelar
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Duelo */}
          {state.phase === "DUEL" && duel && (
            <div className="overlay">
              <div className="overlay-inner card" style={{ maxWidth: 900 }}>
                <div className="label">Duelo</div>
                <div style={{ marginTop: 10, fontSize: 18, color: "rgba(255,255,255,0.78)" }}>
                  Carta: <b>{currentCard?.type ?? "EVENTO"}</b>
                </div>
                <div style={{ fontSize: 34, fontWeight: 1000, marginTop: 10 }}>
                  {duel.prompt ?? currentCard?.text ?? "Elegid el ganador del duelo"}
                </div>
                {duel.prompt && currentCard?.text && (
                  <div style={{ marginTop: 10, fontSize: 18, color: "rgba(255,255,255,0.78)" }}>
                    {currentCard.text}
                  </div>
                )}
                <div style={{ marginTop: 12, fontSize: 20, color: "rgba(255,255,255,0.85)" }}>
                  Elegid el ganador y se aplicará el resultado.
                </div>
                <div style={{ marginTop: 12, fontSize: 18, color: "rgba(255,255,255,0.78)" }}>
                  Ganador: +{duel.winMove} casillas · Perdedor: {duel.loseMove} casillas
                  {((duel.winCoins ?? 0) !== 0 || (duel.loseCoins ?? 0) !== 0) && (
                    <>
                      {" "}
                      · Monedas: ganador {duel.winCoins ?? 0} · perdedor {duel.loseCoins ?? 0}
                    </>
                  )}
                </div>
                <div className="row" style={{ flexWrap: "wrap", marginTop: 18 }}>
                  <button
                    className="btn btn-primary"
                    onClick={() => {
                      if (!duelChallenger) return;
                      guardedClick(() => {
                        playTone(700, 0.12, 0.12);
                        setStateWithFeedback(
                          (s) => resolveDuel(s, duelChallenger.id),
                          { text: `🏆 Gana ${duelChallenger.name}`, kind: "duel", playerId: duelChallenger.id }
                        );
                      });
                    }}
                  >
                    Gana {duelChallenger?.name ?? "Jugador"}
                  </button>
                  <button
                    className="btn btn-primary"
                    onClick={() => {
                      if (!duelOpponent) return;
                      guardedClick(() => {
                        playTone(700, 0.12, 0.12);
                        setStateWithFeedback(
                          (s) => resolveDuel(s, duelOpponent.id),
                          { text: `🏆 Gana ${duelOpponent.name}`, kind: "duel", playerId: duelOpponent.id }
                        );
                      });
                    }}
                  >
                    Gana {duelOpponent?.name ?? "Rival"}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Overlay de carta */}
          {state.phase === "CARD" && !pendingTargetWildcard && !pendingCardTarget && (
            <div className="overlay">
              <div className={`overlay-inner card overlay-card ${overlayDifficultyClass}`}>
                <div className="label">Carta</div>
                <div style={{ fontSize: 44, fontWeight: 1000, marginTop: 8 }}>
                  {state.currentCard?.type}
                </div>
                <div style={{ marginTop: 10, fontSize: 18, color: "rgba(255,255,255,0.78)" }}>
                  Objetivo: <b>{cardTargetPlayer?.name ?? p.name}</b>
                </div>
                <div
                  style={{
                    marginTop: 12,
                    fontSize: 22,
                    color: "rgba(255,255,255,0.86)",
                  }}
                >
                  {state.currentCard?.text}
                </div>
                <div
                  style={{
                    marginTop: 12,
                    fontSize: 18,
                    color: "rgba(255,255,255,0.75)",
                    textTransform: "uppercase",
                    letterSpacing: "0.04em",
                  }}
                >
                  Dificultad: {state.currentCard?.difficulty ?? 1} / 5
                </div>
              </div>
            </div>
          )}

          {/* Overlay de fin */}
          {state.phase === "GAME_OVER" && (
            <div className="overlay">
              <div className="overlay-inner card gameover">
                <div className="label">Fin de partida</div>
                <div className="gameover-title">🏁 Podio</div>

                <div className="podium" role="list" aria-label="Podio">
                  {(() => {
                    const first = leaderboard[0];
                    const second = leaderboard[1];
                    const third = leaderboard[2];

                    return (
                      <>
                        <div className="podium-slot" role="listitem">
                          {second ? (
                            <div className="podium-card podium-2">
                              <div className="podium-rank">2</div>
                              <div className="podium-name">{second.name}</div>
                              <div className="podium-meta">📍{second.position} · 🪙{second.coins}</div>
                            </div>
                          ) : (
                            <div className="podium-card podium-empty">—</div>
                          )}
                          <div className="podium-step podium-step-2" aria-hidden />
                        </div>

                        <div className="podium-slot" role="listitem">
                          {first ? (
                            <div className="podium-card podium-1">
                              <div className="podium-rank">1</div>
                              <div className="podium-name">{first.name}</div>
                              <div className="podium-meta">📍{first.position} · 🪙{first.coins}</div>
                            </div>
                          ) : (
                            <div className="podium-card podium-empty">—</div>
                          )}
                          <div className="podium-step podium-step-1" aria-hidden />
                        </div>

                        <div className="podium-slot" role="listitem">
                          {third ? (
                            <div className="podium-card podium-3">
                              <div className="podium-rank">3</div>
                              <div className="podium-name">{third.name}</div>
                              <div className="podium-meta">📍{third.position} · 🪙{third.coins}</div>
                            </div>
                          ) : (
                            <div className="podium-card podium-empty">—</div>
                          )}
                          <div className="podium-step podium-step-3" aria-hidden />
                        </div>
                      </>
                    );
                  })()}
                </div>

                <div className="row" style={{ justifyContent: "center", marginTop: 18, flexWrap: "wrap" }}>
                  <button className="btn btn-reset" onClick={() => setState(initial)}>
                    <span className="btn-icon">🔁</span>
                    Revancha
                  </button>
                  <button className="btn btn-ghost" onClick={props.onBackToLobby}>
                    <span className="btn-icon">↩️</span>
                    Volver al lobby
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
