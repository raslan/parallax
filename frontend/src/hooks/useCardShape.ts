import { useSyncExternalStore } from "react";
import { CARD_SHAPES, DEFAULT_SHAPE, type CardKind, type CardShape } from "@/lib/fileCard";

const key = (kind: CardKind) => `parallax-card-shape:${kind}`;
const listeners = new Set<() => void>();
const current = new Map<CardKind, CardShape>();

function read(kind: CardKind): CardShape {
  let shape = current.get(kind);
  if (!shape) {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(key(kind));
    } catch {
      // storage unavailable: the default
    }
    shape = CARD_SHAPES.find((s) => s === stored) ?? DEFAULT_SHAPE[kind];
    current.set(kind, shape);
  }
  return shape;
}

export function setCardShape(kind: CardKind, shape: CardShape): void {
  current.set(kind, shape);
  try {
    localStorage.setItem(key(kind), shape);
  } catch {
    // storage unavailable: it lasts for this visit only
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The shape of the pictures on a kind's cards, remembered in this browser. */
export const useCardShape = (kind: CardKind): CardShape =>
  useSyncExternalStore(subscribe, () => read(kind));
