import type { UserCard } from '@/lib/types';
import { asRecord, optionalBoolean, optionalString, requiredString } from '@/core/validate';

export type { UserCard };

export function parseUserCard(raw: unknown): UserCard {
  const source = asRecord(raw, 'user');
  return {
    id: requiredString(source, 'id'),
    username: requiredString(source, 'username'),
    display_name: requiredString(source, 'display_name'),
    avatar_url: optionalString(source, 'avatar_url'),
    is_following: optionalBoolean(source, 'is_following'),
    follows_you: optionalBoolean(source, 'follows_you'),
    is_private: optionalBoolean(source, 'is_private'),
  };
}

/** The handle as it is written in the interface, with the at sign. */
export function handleOf(user: Pick<UserCard, 'username'>): string {
  return `@${user.username}`;
}

export function isSelf(user: Pick<UserCard, 'id'> | null, viewerId: string | null): boolean {
  return Boolean(user && viewerId && user.id === viewerId);
}
