import type { Comment, Post, UserCard } from '@/lib/types';

/**
 * What this viewer may do, as the server reported it.
 *
 * The client never decides this on its own: the API already answers `can_edit` and
 * `can_delete` for every post and comment it returns, computed against the same rules the
 * endpoints enforce. These functions only read that answer, so a screen and an endpoint
 * cannot drift apart - and a hidden button is a courtesy, never the protection.
 */
export function canEditPost(post: Pick<Post, 'can_edit'>): boolean {
  return post.can_edit;
}

export function canDeletePost(post: Pick<Post, 'can_delete'>): boolean {
  return post.can_delete;
}

export function canEditComment(comment: Pick<Comment, 'can_edit'>): boolean {
  return comment.can_edit;
}

export function canDeleteComment(comment: Pick<Comment, 'can_delete'>): boolean {
  return comment.can_delete;
}

/** Only these roles see the moderation surface. The API enforces it on every call. */
export function canModerate(viewer: Pick<UserCard, 'id'> & { role?: string } | null): boolean {
  return viewer?.role === 'admin' || viewer?.role === 'super_admin' || viewer?.role === 'moderator';
}
