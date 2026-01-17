// src/game/types.ts

export type TileType =
  | "RETO"
  | "VERDAD"
  | "DECISION"
  | "ECONOMIA"
  | "EVENTO"
  | "SORPRESA";

export type Zone = 1 | 2 | 3;

export type WildcardType =
  | "SHIELD"
  | "SKIP"
  | "REROLL"
  | "STEAL_COINS"
  | "PUSH_BACK"
  | "FREEZE"
  | "SWAP"
  | "PASS_CARD";

export type PlayerId = string;

export interface Player {
  id: PlayerId;
  name: string;
  position: number; // 1..totalTiles (empieza en 1)
  coins: number;
  wildcards: Record<WildcardType, number>;
  shieldActive?: boolean;
  skipTurns?: number;
}

export interface BoardTile {
  i: number; // 1..totalTiles
  type: TileType;
}

export interface BoardData {
  totalTiles: number;
  zones: { zone: Zone; start: number; end: number }[];
  tiles: BoardTile[];
}

export type CardType = TileType; // por ahora 1:1 (luego puedes separarlos si quieres)

export interface CardEffect {
  target?: "SELF" | "CHOOSE_PLAYER" | "ALL";
  move?: number; // positivo o negativo
  coins?: number; // positivo o negativo
  stealCoins?: number; // roba monedas al objetivo y se las da al jugador actual
  freezeTurns?: number; // el objetivo pierde N turnos
  swapPositions?: boolean; // intercambia posición entre jugador actual y objetivo
  giveWildcard?: {
    type: WildcardType;
    count?: number;
    costCoins?: number;
  };
  duel?: {
    target?: "CHOOSE_PLAYER";
    prompt?: string;
    winMove: number;
    loseMove: number;
    winCoins?: number;
    loseCoins?: number;
  };
}

export interface CardOption {
  id: string;
  text: string;
  effect?: CardEffect;
}

export interface Card {
  id: string;
  type: CardType;
  difficulty: 1 | 2 | 3 | 4 | 5;
  text: string;
  effect?: CardEffect;
  options?: CardOption[];
}

export type CardResult = "COMPLETADO" | "NO_COMPLETADO";

export type Phase =
  | "LOBBY"
  | "TURN_START"      // puede ir a tienda / usar comodín
  | "ROLLING"         // tirando dado
  | "MOVING"          // animación movimiento
  | "CARD"            // mostrando carta overlay
  | "DUEL"            // minijuego (elegir ganador manualmente)
  | "RESOLVING"       // aplicando consecuencias
  | "GAME_OVER";

export interface DuelState {
  challengerId: PlayerId;
  opponentId: PlayerId;
  prompt?: string;
  winMove: number;
  loseMove: number;
  winCoins?: number;
  loseCoins?: number;
}

export interface GameConfig {
  // Penalización base por no completar (retroceso casillas) por zona
  failBackByZone: Record<Zone, number>;

  // Recompensa base por completar (avance extra) por zona (puede ser 0)
  successForwardByZone: Record<Zone, number>;

  // Monedas por completar / fallar (por zona) (puede ser 0)
  coinsOnSuccessByZone: Record<Zone, number>;
  coinsOnFailByZone: Record<Zone, number>;

  // Meta (casilla final)
  finishTile: number;

  // Final: cuántas cartas seguidas hay que completar
  finalStreakNeeded: number;

  // Coste de comodines en la tienda
  wildcardCosts: Record<WildcardType, number>;
}

export interface GameState {
  phase: Phase;
  board: BoardData;
  config: GameConfig;

  players: Player[];
  currentPlayerIndex: number;

  // última tirada / movimiento
  lastRoll?: number;

  // carta actual (por ahora placeholder)
  currentTileType?: TileType;
  currentCard?: Card;
  currentCardTargetPlayerId?: PlayerId;

  // duelo
  currentDuel?: DuelState;

  // final
  finalStreak: Record<PlayerId, number>; // racha completada estando en meta
  winnerId?: PlayerId;
}
