import { NavLink, Outlet } from 'react-router-dom';
import { Bell, Eye, Palette, ShieldCheck, UserCog } from 'lucide-react';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';

export function SettingsLayout() {
  const { t } = useI18n();
  const tabs = [
    { to: '/settings', label: t('settings.profile'), icon: <UserCog className="h-4 w-4 shrink-0" />, end: true },
    { to: '/settings/privacy', label: t('settings.privacy'), icon: <Eye className="h-4 w-4 shrink-0" />, end: false },
    { to: '/settings/account', label: t('settings.account'), icon: <ShieldCheck className="h-4 w-4 shrink-0" />, end: false },
    { to: '/settings/notifications', label: t('settings.notifications'), icon: <Bell className="h-4 w-4 shrink-0" />, end: false },
    { to: '/settings/appearance', label: t('settings.appearance'), icon: <Palette className="h-4 w-4 shrink-0" />, end: false },
  ];

  return (
    <div className="mx-auto w-full max-w-[900px] space-y-5">
      <header>
        <h1 className="text-2xl font-bold">{t('settings.title')}</h1>
      </header>

      {/* Sections read as a rail on desktop and as a scrollable strip on a phone,
          so the four areas stay reachable without wrapping onto a second line. */}
      <div className="gap-5 lg:grid lg:grid-cols-[190px_minmax(0,1fr)] lg:items-start">
        <nav
          aria-label={t('settings.title')}
          className="card -mx-1 flex gap-1 overflow-x-auto p-1 lg:sticky lg:top-4 lg:mx-0 lg:flex-col lg:overflow-visible lg:p-2"
        >
          {tabs.map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              end={tab.end}
              className={({ isActive }) =>
                cn(
                  'relative inline-flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-muted transition-colors hover:bg-surface-2 hover:text-text',
                  isActive && 'bg-surface-2 text-text',
                )
              }
            >
              {tab.icon}
              <span className="whitespace-nowrap">{tab.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="min-w-0 space-y-5">
          <Outlet />
        </div>
      </div>
    </div>
  );
}
