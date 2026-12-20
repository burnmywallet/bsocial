import { useI18n } from '@/i18n';
import { NotificationPreferences } from '@/features/notifications/NotificationPreferences';

export function NotificationSettingsPage() {
  const { t } = useI18n();
  return (
    <div className="space-y-5">
      <header>
        <h2 className="text-title-sm font-semibold">{t('settings.notifications')}</h2>
        <p className="mt-1 text-meta text-muted">{t('notifications.subtitle')}</p>
      </header>
      <NotificationPreferences />
    </div>
  );
}
