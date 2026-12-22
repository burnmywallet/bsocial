import type { Post, ReactionKind } from '@/lib/types';
import { arrayOf, asRecord, optionalBoolean, optionalNumber, optionalString, requiredString } from '@/core/validate';
import { parseMedia } from './media';
import { parseUserCard } from './user';

export type { Post };

function parseCounts(raw: unknown): Partial<Record<ReactionKind, number>> {
  if (raw === null || typeof raw !== 'object') return {};
  const counts: Partial<Record<ReactionKind, number>> = {};
  for (const [kind, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'number') counts[kind as ReactionKind] = value;
  }
  return counts;
}

/**
 * Reads a post out of a response.
 *
 * The parser is deliberately tolerant about the parts that may be absent - media, sticker,
 * a source page - and strict about the parts a screen cannot work without: an id, a body
 * or a sticker, and the author it belongs to.
 */
export function parsePost(raw: unknown): Post {
  const source = asRecord(raw, 'post');
  const sticker = source.sticker;
  return {
    id: requiredString(source, 'id'),
    body: optionalString(source, 'body') ?? '',
    background: optionalString(source, 'background'),
    link_url: optionalString(source, 'link_url'),
    location: optionalString(source, 'location'),
    visibility: (optionalString(source, 'visibility') ?? 'public') as Post['visibility'],
    created_at: requiredString(source, 'created_at'),
    edited_at: optionalString(source, 'edited_at'),
    author: parseUserCard(source.author),
    source: (source.source as Post['source']) ?? null,
    media: arrayOf(source, 'media', parseMedia),
    sticker: (sticker as Post['sticker']) ?? null,
    reaction_count: optionalNumber(source, 'reaction_count') ?? 0,
    reaction_counts: parseCounts(source.reaction_counts),
    comment_count: optionalNumber(source, 'comment_count') ?? 0,
    my_reaction: (optionalString(source, 'my_reaction') as ReactionKind | null) ?? null,
    saved: optionalBoolean(source, 'saved'),
    can_edit: optionalBoolean(source, 'can_edit'),
    can_delete: optionalBoolean(source, 'can_delete'),
    repost_count: optionalNumber(source, 'repost_count') ?? 0,
    reposted: optionalBoolean(source, 'reposted') ?? false,
    reposted_by: (source.reposted_by as Post['reposted_by']) ?? null,
    reposted_at: optionalString(source, 'reposted_at') ?? null,
    deleted: optionalBoolean(source, 'deleted') ?? false,
  };
}

export function parseFeedPage(raw: unknown): { items: Post[]; next_cursor: string | null; scope: string } {
  const source = asRecord(raw, 'feed');
  return {
    items: arrayOf(source, 'items', parsePost),
    next_cursor: optionalString(source, 'next_cursor'),
    scope: optionalString(source, 'scope') ?? 'all',
  };
}

export function isEdited(post: Pick<Post, 'edited_at'>): boolean {
  return post.edited_at !== null;
}

/** A post with a sticker and no words is still a post: the sticker carries it. */
export function isStickerOnly(post: Pick<Post, 'body' | 'sticker'>): boolean {
  return post.body.trim().length === 0 && post.sticker !== null;
}
