import type { ReactionKind } from '@/lib/types';

/** The kinds the picker offers, in the order it offers them. */
export const REACTION_KINDS: ReactionKind[] = ['like', 'love', 'haha', 'wow', 'sad', 'angry'];

export type ReactionCounts = Partial<Record<ReactionKind, number>>;

export function totalReactions(counts: ReactionCounts): number {
  return REACTION_KINDS.reduce((total, kind) => total + (counts[kind] ?? 0), 0);
}

/** The kinds people actually picked, biggest first - what the tally line shows. */
export function usedReactions(counts: ReactionCounts): { kind: ReactionKind; count: number }[] {
  return REACTION_KINDS.map((kind) => ({ kind, count: counts[kind] ?? 0 }))
    .filter((entry) => entry.count > 0)
    .sort((a, b) => b.count - a.count);
}

/**
 * Picking the kind you already have takes it back, so one control covers both reacting
 * and undoing. This is the rule; the endpoint is chosen from it.
 */
export function isUndo(current: ReactionKind | null, picked: ReactionKind): boolean {
  return current === picked;
}
