import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Eye, Mail, Radio, UserCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { errorMessage } from '@/core';
import { useI18n } from '@/i18n';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Field';
import { Switch } from '@/components/ui/Switch';
import { useToast } from '@/components/ui/Toast';

/**
 * One place for every audience decision.
 *
 * Each control writes straight through to the setting the server enforces: nothing here
 * is a preference that only the screen believes in.
 */
export function PrivacySettingsPage() {
  const { t } = useI18n();
  const { user, setUser } = useAuth();
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState<string | null>(null);

  const blocks = useQuery({ queryKey: ['blocks'], queryFn: () => api.me.blocks() });

  const update = useMutation({
    mutationFn: async ({ field, patch }: { field: string; patch: Record<string, unknown> }) => {
      setSaving(field);
      if (field === 'visibility') {
        const me = await api.me.updateProfile(patch);
        setUser(me);
        return;
      }
      const settings = await api.me.updateSettings(patch);
      if (user) setUser({ ...user, settings });
    },
    onSuccess: () => {
      push(t('settings.privacySaved'), 'success');
      setSaving(null);
    },
    onError: (error) => {
      push(errorMessage(error, t, 'common.error'), 'error');
      setSaving(null);
    },
  });

  if (!user) return null;
  const settings = user.settings;

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted">{t('settings.privacySubtitle')}</p>

      <section className="card space-y-4 p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Eye className="h-4 w-4 text-[color:var(--primary-text)]" />
          {t('settings.whoSeesYou')}
        </h2>
        <Select
          label={t('settings.visibility')}
          hint={t('settings.visibilityHint')}
          value={user.profile.visibility}
          disabled={saving === 'visibility'}
          onChange={(event) => update.mutate({ field: 'visibility', patch: { visibility: event.target.value } })}
          options={[
            { value: 'public', label: t('settings.visibilityPublic') },
            { value: 'private', label: t('settings.visibilityPrivate') },
          ]}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            label={t('settings.whoCanFollow')}
            value={settings.who_can_follow}
            disabled={saving === 'who_can_follow'}
            onChange={(event) => update.mutate({ field: 'who_can_follow', patch: { who_can_follow: event.target.value } })}
            options={[
              { value: 'everyone', label: t('settings.audiencePublic') },
              { value: 'followers', label: t('settings.whoCanFollowFollowers') },
            ]}
          />
          <Select
            label={t('settings.whoCanMessage')}
            value={settings.who_can_message}
            disabled={saving === 'who_can_message'}
            onChange={(event) => update.mutate({ field: 'who_can_message', patch: { who_can_message: event.target.value } })}
            options={[
              { value: 'everyone', label: t('settings.audiencePublic') },
              { value: 'followers', label: t('settings.whoCanMessageFollowers') },
            ]}
          />
          <Select
            label={t('settings.whoCanComment')}
            hint={t('settings.whoCanCommentHint')}
            value={settings.who_can_comment}
            disabled={saving === 'who_can_comment'}
            onChange={(event) => update.mutate({ field: 'who_can_comment', patch: { who_can_comment: event.target.value } })}
            options={[
              { value: 'everyone', label: t('settings.audiencePublic') },
              { value: 'followers', label: t('settings.audienceFollowers') },
              { value: 'nobody', label: t('settings.audienceNobody') },
            ]}
          />
          <Select
            label={t('settings.whoCanSeeFriends')}
            hint={t('settings.whoCanSeeFriendsHint')}
            value={settings.who_can_see_friends}
            disabled={saving === 'who_can_see_friends'}
            onChange={(event) =>
              update.mutate({ field: 'who_can_see_friends', patch: { who_can_see_friends: event.target.value } })
            }
            options={[
              { value: 'everyone', label: t('settings.audiencePublic') },
              { value: 'friends', label: t('settings.audienceFriends') },
              { value: 'only_me', label: t('settings.audiencePrivate') },
            ]}
          />
        </div>
        <Switch
          label={t('settings.discoverable')}
          hint={t('settings.discoverableHint')}
          checked={settings.discoverable}
          disabled={saving === 'discoverable'}
          onChange={(value) => update.mutate({ field: 'discoverable', patch: { discoverable: value } })}
        />
      </section>

      <section className="card space-y-2 p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Radio className="h-4 w-4 text-[color:var(--primary-text)]" />
          {t('settings.activitySection')}
        </h2>
        <Switch
          label={t('settings.showActivity')}
          hint={t('settings.showActivityHint')}
          checked={settings.show_activity_status}
          disabled={saving === 'show_activity_status'}
          onChange={(value) => update.mutate({ field: 'show_activity_status', patch: { show_activity_status: value } })}
        />
        <p className="text-xs text-muted">{t('settings.activityExample')}</p>
      </section>

      <section className="card space-y-2 p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Mail className="h-4 w-4 text-[color:var(--primary-text)]" />
          {t('settings.emailSection')}
        </h2>
        <Switch
          label={t('settings.emailNotifications')}
          hint={t('settings.emailNotificationsHint')}
          checked={settings.email_notifications}
          disabled={saving === 'email_notifications'}
          onChange={(value) => update.mutate({ field: 'email_notifications', patch: { email_notifications: value } })}
        />
        <p className="text-xs text-muted">{t('settings.emailNotificationsWhere')}</p>
      </section>

      <section className="card p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Ban className="h-4 w-4 text-[color:var(--primary-text)]" />
          {t('settings.blockedSection')}
        </h2>
        <div className="mt-2 space-y-2">
          {blocks.data && blocks.data.length > 0 ? (
            blocks.data.map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-2 py-1">
                <span className="text-sm"><bdi className="handle">@{item.username}</bdi></span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    await api.users.unblock(item.username);
                    await queryClient.invalidateQueries({ queryKey: ['blocks'] });
                  }}
                >
                  {t('profile.unblock')}
                </Button>
              </div>
            ))
          ) : (
            <p className="flex items-center gap-2 text-xs text-muted">
              <UserCheck className="h-3.5 w-3.5" />
              {t('settings.blockedEmpty')}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
