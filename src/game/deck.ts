import type { Card, CardType, Zone } from "./types";
import rawCards from "../data/cards.json";

const cards = rawCards as Card[];

type Difficulty = 1 | 2 | 3 | 4 | 5;

type DifficultyWeights = Record<Difficulty, number>;

type RecentMap = Record<CardType, string[]>;

const RECENT_LIMIT = 3;

const ZONE_WEIGHTS: Record<Zone, DifficultyWeights> = {
  1: { 1: 6, 2: 4, 3: 2, 4: 1, 5: 0 },
  2: { 1: 2, 2: 4, 3: 5, 4: 3, 5: 1 },
  3: { 1: 0, 2: 1, 3: 3, 4: 5, 5: 6 },
};

const recentByType: RecentMap = {
  RETO: [],
  VERDAD: [],
  DECISION: [],
  ECONOMIA: [],
  EVENTO: [],
  SORPRESA: [],
};

function weightedPick<T>(items: T[], weights: number[]): T {
  const total = weights.reduce((sum, w) => sum + w, 0);
  if (total <= 0) {
    return items[Math.floor(Math.random() * items.length)];
  }

  let roll = Math.random() * total;
  for (let i = 0; i < items.length; i += 1) {
    roll -= weights[i];
    if (roll <= 0) return items[i];
  }

  return items[items.length - 1];
}

function updateRecent(type: CardType, cardId: string) {
  const prev = recentByType[type] ?? [];
  const next = [...prev.filter((id) => id !== cardId), cardId];
  recentByType[type] = next.slice(-RECENT_LIMIT);
}

export function drawCard(type: CardType, zone: Zone): Card {
  const cardsByType = cards.filter((card) => card.type === type);
  const recent = new Set(recentByType[type] ?? []);

  let candidates = cardsByType.filter((card) => !recent.has(card.id));
  if (candidates.length === 0) candidates = cardsByType;
  if (candidates.length === 0) candidates = cards;
  if (candidates.length === 0) {
    return {
      id: "fallback",
      type,
      difficulty: 1,
      text: `${type}: carta no disponible`,
    };
  }

  const weights = candidates.map(
    (card) => ZONE_WEIGHTS[zone][card.difficulty as Difficulty] ?? 1
  );

  const card = weightedPick(candidates, weights);
  updateRecent(type, card.id);
  return card;
}
