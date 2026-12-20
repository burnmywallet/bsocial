import type { Comment, ReactionKind } from '@/lib/types';
import { arrayOf, asRecord, optionalBoolean, optionalNumber, optionalString, requiredString } from '@/core/validate';
import { parseUserCard } from './user';

export type { Comment };

export function parseComment(raw: unknown): Comment {
  const source = asRecord(raw, 'comment');
  return {
    id: requiredString(source, 'id'),
    content_id: requiredString(source, 'content_id'),
    parent_id: optionalString(source, 'parent_id'),
    body: optionalString(source, 'body') ?? '',
    created_at: requiredString(source, 'created_at'),
    edited_at: optionalString(source, 'edited_at'),
    author: parseUserCard(source.author),
    reaction_count: optionalNumber(source, 'reaction_count') ?? 0,
    reaction_counts: (source.reaction_counts as Comment['reaction_counts']) ?? {},
    my_reaction: (optionalString(source, 'my_reaction') as ReactionKind | null) ?? null,
    can_edit: optionalBoolean(source, 'can_edit'),
    can_delete: optionalBoolean(source, 'can_delete'),
  };
}

export function parseCommentPage(raw: unknown): { items: Comment[]; next_cursor: string | null } {
  const source = asRecord(raw, 'comments');
  return {
    items: arrayOf(source, 'items', parseComment),
    next_cursor: optionalString(source, 'next_cursor'),
  };
}
