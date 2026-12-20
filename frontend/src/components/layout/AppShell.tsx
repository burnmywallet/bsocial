import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { ChevronLeft, Clapperboard, Compass, Flag, Globe2, Search, Home, LogOut, MessageSquare, Palette, Settings, Shield, ShieldCheck, User as UserIcon, Users } from 'lucide-react';
import { Brand } from './Brand';
import { MobileNav } from './MobileNav';
import { NotificationBell } from '@/features/notifications/NotificationBell';
import { LegalGate } from '@/features/legal/LegalGate';
import { Avatar } from '@/components/ui/Avatar';
import { useAuth } from '@/features/auth/AuthProvider';
import { useI18n } from '@/i18n';
import { useTheme, THEMES } from '@/theme/ThemeProvider';
import { cn } from '@/lib/utils';

interface ShellNavItem {
  to: string;
  label: string;
  short?: string;
  icon: ReactNode;
}

/** Screens that are a tab, not a pushed view: they get the brand, not a back arrow. */
const ROOT_PATHS = ['/home', '/discover', '/search', '/reels', '/messages'];

export function AppShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const { t } = useI18n();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  const items: ShellNavItem[] = [
    { to: '/home', label: t('nav.home'), icon: <Home className="h-5 w-5" /> },
    { to: '/discover', label: t('nav.discover'), icon: <Compass className="h-5 w-5" /> },
    { to: '/search', label: t('nav.search'), icon: <Search className="h-5 w-5" /> },
    { to: '/reels', label: t('nav.reels'), icon: <Clapperboard className="h-5 w-5" /> },
    { to: '/groups', label: t('nav.groups'), icon: <Globe2 className="h-5 w-5" /> },
    { to: '/pages', label: t('nav.pages'), icon: <Flag className="h-5 w-5" /> },
    { to: '/friends', label: t('nav.friends'), icon: <Users className="h-5 w-5" /> },
    {
      to: '/messages',
      label: t('nav.messages'),
      short: t('nav.messagesShort'),
      icon: <MessageSquare className="h-5 w-5" />,
    },
    { to: user ? `/u/${user.username}` : '/login', label: t('nav.profile'), icon: <UserIcon className="h-5 w-5" /> },
    { to: '/settings', label: t('nav.settings'), icon: <Settings className="h-5 w-5" /> },
  ];
  if (user?.role === 'admin') {
    items.push({ to: '/admin', label: t('nav.admin'), icon: <Shield className="h-5 w-5" /> });
  }
  if (user?.role === 'admin' || user?.role === 'moderator') {
    items.push({ to: '/moderation', label: t('nav.moderation'), icon: <ShieldCheck className="h-5 w-5" /> });
  }

  const cycleTheme = () => {
    const index = THEMES.indexOf(theme);
    setTheme(THEMES[(index + 1) % THEMES.length]);
  };

  const handleSignOut = async () => {
    await logout();
    navigate('/');
  };

  // The bar names the screen the person is on. A detail view borrows the name of
  // the section it belongs to, which is what a platform does rather than showing
  // a URL slug.
  const path = location.pathname;
  const isRoot = ROOT_PATHS.includes(path);
  const title = (() => {
    if (path.startsWith('/u/')) return t('nav.profile');
    if (path.startsWith('/p/')) return t('feed.post');
    if (path.startsWith('/pages/')) return t('nav.pages');
    if (path.startsWith('/groups/')) return t('nav.groups');
    if (path.startsWith('/settings')) return t('nav.settings');
    if (path.startsWith('/notifications')) return t('nav.notifications');
    const match = items
      .filter((item) => item.to === path)
      .sort((a, b) => b.to.length - a.to.length)[0];
    return match?.label ?? t('nav.home');
  })();

  // The account menu closes itself when the route changes, so it never hangs over
  // the next screen.
  useEffect(() => {
    setMenuOpen(false);
  }, [path]);

  return (
    <div className="min-h-screen">
      {/* The very first thing a keyboard reaches: it has to come before the sidebar in the
          document, or the first Tab lands on the sidebar instead. */}
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-text focus:shadow-lg"
      >
        {t('common.skipToContent')}
      </a>

      <aside className="fixed inset-y-0 start-0 z-30 hidden w-64 flex-col border-e bg-bg-soft/80 px-3 py-6 backdrop-blur lg:flex">
        <div className="px-2">
          <Brand />
        </div>
        <nav className="mt-8 flex flex-1 flex-col gap-0.5" aria-label={t('nav.primary')}>
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) => cn('nav-item', isActive && 'nav-item-active')}
            >
              {item.icon}
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="mt-6 space-y-3 px-1">
          {user ? <NotificationBell /> : null}
          <button type="button" onClick={cycleTheme} className="nav-item w-full" title={t('common.theme')}>
            <Palette className="h-5 w-5" />
            <span>{t(`themes.${theme}`)}</span>
          </button>
          {user ? (
            <div className="card p-3">
              <div className="flex items-center gap-2.5">
                <Avatar src={user.avatar_url} name={user.display_name} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-body font-semibold">{user.display_name}</p>
                  <p className="truncate text-meta text-muted"><bdi className="handle">@{user.username}</bdi></p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-surface-2 px-3 py-2 text-xs font-semibold text-muted transition hover:text-text"
              >
                <LogOut className="h-3.5 w-3.5" />
                {t('nav.signOut')}
              </button>
            </div>
          ) : null}
        </div>
      </aside>

      {/* The app bar. On a phone it is the only chrome above the content: a back
          arrow or the brand, the screen's name, and the account. */}
      <header className="app-bar lg:hidden">
        <div className="flex w-11 shrink-0 items-center justify-start">
          {isRoot ? (
            <span className="ps-1">
              <Brand compact />
            </span>
          ) : (
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="app-bar-btn"
              aria-label={t('common.back')}
            >
              <ChevronLeft className="h-6 w-6 rtl:rotate-180" />
            </button>
          )}
        </div>
        <h1 className="app-bar-title min-w-0 flex-1 text-center">{title}</h1>
        <div className="flex w-auto shrink-0 items-center justify-end gap-0.5">
          <NotificationBell compact />
          {user ? (
            <button
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              aria-expanded={menuOpen}
              aria-label={t('nav.account')}
              className="app-bar-btn"
            >
              <Avatar src={user.avatar_url} name={user.display_name} size="sm" />
            </button>
          ) : (
            <NavLink to="/login" className="btn btn-primary btn-sm">
              {t('nav.signIn')}
            </NavLink>
          )}
        </div>
      </header>

      {menuOpen && user ? (
        <>
          <button
            type="button"
            aria-label={t('common.close')}
            onClick={() => setMenuOpen(false)}
            className="sheet-scrim fixed inset-0 z-40 lg:hidden"
            tabIndex={-1}
          />
          <div className="sheet fixed inset-x-0 bottom-0 z-50 pb-[calc(var(--safe-bottom)+12px)] lg:hidden">
            <div className="sheet-grabber" />
            <div className="flex items-center gap-3 px-4 py-3">
              <Avatar src={user.avatar_url} name={user.display_name} size="md" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-body font-semibold">{user.display_name}</p>
                <p className="truncate text-meta text-muted"><bdi className="handle">@{user.username}</bdi></p>
              </div>
            </div>
            <div className="px-2 pb-2">
              <NavLink to={user ? `/u/${user.username}` : '/login'} className="list-row rounded-xl">
                <UserIcon className="h-5 w-5 text-muted" />
                <span className="text-body">{t('nav.profile')}</span>
              </NavLink>
              <button type="button" onClick={cycleTheme} className="list-row w-full rounded-xl">
                <Palette className="h-5 w-5 text-muted" />
                <span className="text-body">{t(`themes.${theme}`)}</span>
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="list-row w-full rounded-xl text-[color:var(--danger)]"
              >
                <LogOut className="h-5 w-5" />
                <span className="text-body">{t('nav.signOut')}</span>
              </button>
            </div>
          </div>
        </>
      ) : null}

      <main id="main" tabIndex={-1} className="lg:ms-64">
        {/* Keyed by route so a pushed screen plays its entry transition and a
            return plays it again, without a wrapper that fades the whole page. */}
        <div key={path} className="screen mx-auto w-full max-w-5xl lg:max-w-6xl">
          <LegalGate />
          {children}
        </div>
      </main>

      <MobileNav items={items} />
    </div>
  );
}
