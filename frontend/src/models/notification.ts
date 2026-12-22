import type { AppNotification } from '@/lib/types';
import { asRecord, optionalString, requiredString } from '@/core/validate';
import { parseUserCard } from './user';

export type { AppNotification };

export function parseNotification(raw: unknown): AppNotification {
  const source = asRecord(raw, 'notification');
  const actor = source.actor;
  return {
    id: requiredString(source, 'id'),
    type: requiredString(source, 'type') as AppNotification['type'],
    actor: actor ? parseUserCard(actor) : null,
    target_type: optionalString(source, 'target_type'),
    target_id: optionalString(source, 'target_id'),
    payload: (source.payload as AppNotification['payload']) ?? null,
    read_at: optionalString(source, 'read_at'),
    created_at: requiredString(source, 'created_at'),
  };
}

/** Where tapping a notification goes, or null when it has nowhere to go. */
export function notificationHref(notification: AppNotification): string | null {
  if (!notification.target_id) return null;
  if (notification.target_type === 'post') return `/p/${notification.target_id}`;
  if (notification.target_type === 'user') return `/u/${notification.target_id}`;
  return null;
}

export function isUnread(notification: Pick<AppNotification, 'read_at'>): boolean {
  return notification.read_at === null;
}
