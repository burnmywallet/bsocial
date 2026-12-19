import type { ReactionKind } from '@/lib/types';

/** The six kinds the backend accepts, in the order the picker shows them. */
export const REACTION_KINDS: ReactionKind[] = ['like', 'love', 'haha', 'wow', 'sad', 'angry'];

export const REACTION_GLYPHS: Record<ReactionKind, string> = {
  like: '👍',
  love: '❤️',
  haha: '😂',
  wow: '😮',
  sad: '😢',
  angry: '😡',
};
