import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Switch } from '@/components/ui/Switch';
import { useI18n } from '@/i18n';
import { useAuth } from '@/features/auth/AuthProvider';
import type { NotificationType } from '@/lib/types';

/** Every type the API can send. A type missing here would render a blank row. */
const order: NotificationType[] = [
  'reaction',
  'comment',
  'reply',
  'message',
  'follow',
  'moderation',
  'friend_request',
  'friend_accepted',
];

const labelKeys: Record<NotificationType, string> = {
  reaction: 'notifications.reacted',
  comment: 'notifications.commented',
  reply: 'notifications.replied',
  follow: 'notifications.followed',
  friend_request: 'notifications.friendRequest',
  friend_accepted: 'notifications.friendAccepted',
  message: 'notifications.messaged',
  moderation: 'notifications.moderated',
};

/**
 * Which notifications arrive, and on which channel.
 *
 * This lives in Settings, not on the notifications screen: reading what happened
 * and deciding what should reach you are two different jobs, and mixing them put a
 * settings table under an activity list.
 */
export function NotificationPreferences() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const prefs = useQuery({ queryKey: ['notifications', 'prefs'], queryFn: () => api.notifications.preferences() });
  const { user } = useAuth();
  const emailAllowed = user?.settings.email_notifications ?? false;

  const togglePref = useMutation({
    mutationFn: ({ type, in_app, email }: { type: NotificationType; in_app?: boolean; email?: boolean }) =>
      api.notifications.updatePreference(type, { in_app, email }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications', 'prefs'] }),
  });

  return (
    <section className="card p-4">
      <h2 className="text-title-sm font-semibold">{t('notifications.prefsTitle')}</h2>
      <p className="mt-1 text-meta text-muted">{t('notifications.prefsBody')}</p>
      <ul className="mt-2 divide-y">
        {order.map((type) => {
          const current = prefs.data?.find((item) => item.type === type);
          return (
            <li key={type} className="flex items-center gap-3 py-3">
              {/* The setting takes the free space; each channel keeps a fixed column,
                  so a long label wraps instead of pushing the toggles into it. */}
              <span className="min-w-0 flex-1 text-body leading-snug">{t(labelKeys[type])}</span>
              <div className="flex shrink-0 items-center gap-1.5">
                <Switch
                  compact
                  checked={current?.in_app ?? true}
                  label={t('notifications.inApp')}
                  onChange={(checked) => togglePref.mutate({ type, in_app: checked })}
                />
                {/* Email is the second switch on purpose: the account-wide email setting
                    in privacy turns the whole channel off, and this one picks the types. */}
                <Switch
                  compact
                  checked={current?.email ?? false}
                  label={t('notifications.byEmail')}
                  disabled={!emailAllowed}
                  hint={emailAllowed ? undefined : t('notifications.emailOffHint')}
                  onChange={(checked) => togglePref.mutate({ type, email: checked })}
                />
              </div>
            </li>
          );
        })}
      </ul>
      {emailAllowed ? null : <p className="mt-2 text-caption text-muted">{t('notifications.emailOffHint')}</p>}
    </section>
  );
}
