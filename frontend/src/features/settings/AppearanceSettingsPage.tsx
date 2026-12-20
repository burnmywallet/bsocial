import { useState } from 'react';
import { Check, MonitorSmartphone, Smartphone, TabletSmartphone } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { useI18n, type Language } from '@/i18n';
import { DENSITIES, PLATFORMS, THEMES, useTheme, type Density, type PlatformChoice, type ThemeName } from '@/theme/ThemeProvider';
import type { Preferences } from '@/lib/types';
import { Switch } from '@/components/ui/Switch';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';

const previews: Record<ThemeName, string> = {
  'bsocial-dark': 'linear-gradient(135deg,#ff7a2f 0%,#a855f7 55%,#6a35f5 100%)',
  'bsocial-light': 'linear-gradient(135deg,#d9480f 0%,#8b5cf6 55%,#5a25e0 100%)',
  midnight: 'linear-gradient(135deg,#6ee7ff 0%,#4c7dff 55%,#2f5fe0 100%)',
  ember: 'linear-gradient(135deg,#ffc14d 0%,#ff6b35 55%,#e8541f 100%)',
};

const platformIcons: Record<PlatformChoice, typeof Smartphone> = {
  auto: MonitorSmartphone,
  material: Smartphone,
  ios: TabletSmartphone,
};

/**
 * Appearance, in one place.
 *
 * Every choice here is the account's: it is written to the API and read back with
 * the session, so the same person gets the same look on the next device. Each
 * change paints immediately and rolls back to what was there before if the server
 * refuses it.
 */
export function AppearanceSettingsPage() {
  const { t, lang, setLang } = useI18n();
  const { theme, density, platform, resolvedPlatform, reducedMotion, setTheme, setDensity, setPlatform, setReducedMotion } = useTheme();
  const { user, setUser } = useAuth();
  const { push } = useToast();
  const [saving, setSaving] = useState(false);

  const save = async (
    patch: Partial<Preferences>,
    rollback: () => void,
  ) => {
    if (!user) return;
    const previousUser = user;
    setSaving(true);
    try {
      // The account owns appearance: the endpoint answers with the whole preference
      // set, and the session's copy of it is replaced with that answer.
      const preferences = await api.me.updatePreferences(patch);
      setUser({
        ...previousUser,
        settings: {
          ...previousUser.settings,
          theme: preferences.color_theme,
          language: preferences.language,
          platform_theme: preferences.platform_theme,
          density: preferences.density,
        },
      });
    } catch (error) {
      rollback();
      setUser(previousUser);
      push(error instanceof ApiError ? error.message : t('common.error'), 'error');
    } finally {
      setSaving(false);
    }
  };

  // Motion is a settings field rather than an appearance preference, so it keeps
  // its own write; the rollback is the same.
  const saveMotion = async (value: boolean, rollback: () => void) => {
    if (!user) return;
    const previousUser = user;
    setSaving(true);
    try {
      const settings = await api.me.updateSettings({ reduced_motion: value });
      setUser({ ...previousUser, settings });
    } catch (error) {
      rollback();
      setUser(previousUser);
      push(error instanceof ApiError ? error.message : t('common.error'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const chooseTheme = (name: ThemeName) => {
    const before = theme;
    setTheme(name);
    void save({ color_theme: name }, () => setTheme(before));
  };

  const choosePlatform = (choice: PlatformChoice) => {
    const before = platform;
    setPlatform(choice);
    void save({ platform_theme: choice }, () => setPlatform(before));
  };

  const chooseDensity = (next: Density) => {
    const before = density;
    setDensity(next);
    void save({ density: next }, () => setDensity(before));
  };

  const chooseLanguage = (next: Language) => {
    const before = lang;
    setLang(next);
    void save({ language: next }, () => setLang(before));
  };

  return (
    <div className="space-y-5">
      <p className="text-meta text-muted">{t('settings.appearanceSubtitle')}</p>

      <section className="card p-4">
        <h2 className="text-title-sm font-semibold">{t('settings.platformLabel')}</h2>
        <p className="mt-1 text-meta text-muted">{t('settings.platformHint')}</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          {PLATFORMS.map((choice) => {
            const Icon = platformIcons[choice];
            const active = platform === choice;
            return (
              <button
                key={choice}
                type="button"
                onClick={() => choosePlatform(choice)}
                disabled={saving}
                aria-pressed={active}
                className={cn(
                  'flex min-h-[56px] items-center gap-2.5 rounded-2xl border bg-surface-2 px-3 py-2 text-start transition active:scale-[0.98]',
                  active ? 'border-[color:var(--primary)] text-text' : 'border-transparent text-muted',
                )}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span className="min-w-0 flex-1 text-meta font-semibold">
                  {t(`settings.platform.${choice}`)}
                  {choice === 'auto' ? (
                    <span className="block text-caption font-normal text-muted">
                      {t(`settings.platform.${resolvedPlatform}`)}
                    </span>
                  ) : null}
                </span>
                {active ? <Check className="h-4 w-4 shrink-0 text-[color:var(--primary-text)]" /> : null}
              </button>
            );
          })}
        </div>
      </section>

      <section className="card p-4">
        <h2 className="text-title-sm font-semibold">{t('settings.themeLabel')}</h2>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {THEMES.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => chooseTheme(name)}
              disabled={saving}
              aria-pressed={theme === name}
              className={cn(
                'flex min-h-[56px] items-center gap-3 rounded-2xl border bg-surface-2 p-2.5 text-start transition active:scale-[0.98]',
                theme === name ? 'border-[color:var(--primary)]' : 'border-transparent',
              )}
            >
              <span className="h-9 w-12 shrink-0 rounded-lg" style={{ background: previews[name] }} />
              <span className="flex-1 text-meta font-medium">{t(`themes.${name}`)}</span>
              {theme === name ? <Check className="h-4 w-4 text-[color:var(--primary-text)]" /> : null}
            </button>
          ))}
        </div>
      </section>

      <section className="card p-4">
        <h2 className="text-title-sm font-semibold">{t('settings.languageLabel')}</h2>
        <div className="segmented mt-3 max-w-[280px]">
          {(['en', 'ar'] as Language[]).map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => chooseLanguage(code)}
              disabled={saving}
              data-active={lang === code ? 'true' : undefined}
              aria-pressed={lang === code}
            >
              {code === 'en' ? 'English' : 'العربية'}
            </button>
          ))}
        </div>
      </section>

      <section className="card p-4">
        <h2 className="text-title-sm font-semibold">{t('settings.densityLabel')}</h2>
        <p className="mt-1 text-meta text-muted">{t('settings.densityHint')}</p>
        <div className="segmented mt-3 max-w-[320px]">
          {DENSITIES.map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => chooseDensity(value)}
              disabled={saving}
              data-active={density === value ? 'true' : undefined}
              aria-pressed={density === value}
            >
              {t(`settings.density.${value}`)}
            </button>
          ))}
        </div>
      </section>

      <section className="card p-4">
        <Switch
          label={t('settings.reducedMotion')}
          hint={t('settings.reducedMotionHint')}
          checked={reducedMotion}
          onChange={(value) => {
            const before = reducedMotion;
            setReducedMotion(value);
            void saveMotion(value, () => setReducedMotion(before));
          }}
        />
      </section>
    </div>
  );
}
