import type { UserCard } from '@/lib/types';

export type FollowState = 'self' | 'following' | 'requested' | 'follows_you' | 'none';

/**
 * What the follow button should say for one person.
 *
 * The server owns the relationship; this only names the state it reported, so every screen
 * shows the same word for the same relationship.
 */
export function followState(user: Pick<UserCard, 'id' | 'is_following' | 'follows_you'>, viewerId: string | null): FollowState {
  if (viewerId && user.id === viewerId) return 'self';
  if (user.is_following) return 'following';
  if (user.follows_you) return 'follows_you';
  return 'none';
}
