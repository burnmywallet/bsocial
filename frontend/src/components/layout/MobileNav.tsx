import { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { MoreHorizontal, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useI18n } from '@/i18n';

const PRIMARY_PATHS = ['/home', '/discover', '/search', '/reels', '/messages'];

export interface NavItem {
  to: string;
  label: string;
  /** A shorter word for the bar itself; the spoken name stays `label`. */
  short?: string;
  icon: React.ReactNode;
}

/**
 * The phone navigation.
 *
 * A narrow screen cannot hold every destination in one row: ten labels at 390px run into
 * each other and stop being readable. So the bar keeps the five everyday destinations and
 * one More button, and everything else lives in a sheet the button opens. Nothing is
 * dropped, and every control keeps a spoken name.
 */
export function MobileNav({ items }: { items: NavItem[] }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  // The bar keeps the five places people open all day; everything else is one tap away.
  const primary = items.filter((item) => PRIMARY_PATHS.includes(item.to));
  const rest = items.filter((item) => !PRIMARY_PATHS.includes(item.to));

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      {open && rest.length > 0 ? (
        <>
          <button
            type="button"
            aria-label={t('common.close')}
            tabIndex={-1}
            onClick={() => setOpen(false)}
            className="sheet-scrim fixed inset-0 z-40 lg:hidden"
          />
          {/* The sheet rises from behind the tab bar rather than pushing the page up:
              it is a layer above the app, so the tab bar stays where it is. */}
          <div className="sheet fixed inset-x-0 bottom-0 z-50 pb-[calc(var(--tab-bar-h)+var(--safe-bottom)+12px)] lg:hidden">
            <div className="sheet-grabber" />
            <p className="px-5 pb-2 pt-1 text-meta font-semibold uppercase tracking-wide text-muted">
              {t('nav.more')}
            </p>
            <ul className="grid grid-cols-3 gap-1 px-3 pb-3">
              {rest.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    aria-label={item.label}
                    onClick={() => setOpen(false)}
                    className={({ isActive }) =>
                      cn(
                        'flex min-h-[76px] flex-col items-center justify-center gap-2 rounded-2xl px-1 py-3 text-[11px] font-medium text-muted transition active:scale-95',
                        isActive && 'bg-surface-2 text-text',
                      )
                    }
                  >
                    <span className="text-[color:var(--text)]">{item.icon}</span>
                    <span className="max-w-full truncate">{item.label}</span>
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        </>
      ) : null}

      <nav className="tab-bar lg:hidden" aria-label={t('nav.primary')}>
        {primary.map((item) => (
          <NavLink key={item.to} to={item.to} aria-label={item.label} onClick={() => setOpen(false)} className="tab-item">
            <span className="tab-icon">{item.icon}</span>
            <span className="w-full truncate px-0.5 text-center">{item.short ?? item.label}</span>
          </NavLink>
        ))}
        {rest.length > 0 ? (
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            aria-label={open ? t('nav.closeMenu') : t('nav.more')}
            data-active={open ? 'true' : undefined}
            className="tab-item"
          >
            <span className="tab-icon">{open ? <X className="h-5 w-5" /> : <MoreHorizontal className="h-5 w-5" />}</span>
            <span className="w-full truncate px-0.5 text-center">{t('nav.more')}</span>
          </button>
        ) : null}
      </nav>
    </>
  );
}
