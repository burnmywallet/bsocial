import { errorMessage } from '@/core';
import { useState } from 'react';
import { Check } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { useI18n, type Language } from '@/i18n';
import { THEMES, useTheme, type ThemeName } from '@/theme/ThemeProvider';
import { Switch } from '@/components/ui/Switch';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';

const previews: Record<ThemeName, string> = {
  'bsocial-dark': 'linear-gradient(135deg,#ff7a2f 0%,#a855f7 55%,#6a35f5 100%)',
  'bsocial-light': 'linear-gradient(135deg,#d9480f 0%,#8b5cf6 55%,#5a25e0 100%)',
  midnight: 'linear-gradient(135deg,#6ee7ff 0%,#4c7dff 55%,#2f5fe0 100%)',
  ember: 'linear-gradient(135deg,#ffc14d 0%,#ff6b35 55%,#e8541f 100%)',
};

export function AppearanceSettingsPage() {
  const { t, lang, setLang } = useI18n();
  const { theme, setTheme, reducedMotion, setReducedMotion } = useTheme();
  const { user, setUser } = useAuth();
  const { push } = useToast();
  const [saving, setSaving] = useState(false);

  const persist = async (patch: Record<string, unknown>) => {
    if (!user) return;
    setSaving(true);
    try {
      const settings = await api.me.updateSettings(patch);
      setUser({ ...user, settings });
      push(t('settings.appearanceSaved'), 'success');
    } catch (error) {
      push(errorMessage(error, t, 'common.error'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const chooseTheme = async (name: ThemeName) => {
    setTheme(name);
    await persist({ theme: name });
  };

  const chooseLanguage = async (next: Language) => {
    setLang(next);
    await persist({ language: next });
  };

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted">{t('settings.appearanceSubtitle')}</p>

      <section className="card p-5">
        <h2 className="text-sm font-semibold">{t('settings.themeLabel')}</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {THEMES.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => chooseTheme(name)}
              disabled={saving}
              className={cn(
                'flex items-center gap-3 rounded-xl border p-3 text-start transition hover:border-[color:var(--primary)]',
                theme === name && 'border-[color:var(--primary)]',
              )}
              aria-pressed={theme === name}
            >
              <span className="h-10 w-14 rounded-lg" style={{ background: previews[name] }} />
              <span className="flex-1 text-sm font-medium">{t(`themes.${name}`)}</span>
              {theme === name ? <Check className="h-4 w-4 text-[color:var(--primary-text)]" /> : null}
            </button>
          ))}
        </div>
      </section>

      <section className="card p-5">
        <h2 className="text-sm font-semibold">{t('settings.languageLabel')}</h2>
        <div className="mt-3 flex gap-2">
          {(['en', 'ar'] as Language[]).map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => chooseLanguage(code)}
              disabled={saving}
              className={cn('btn btn-secondary', lang === code && 'border-[color:var(--primary)] text-text')}
              aria-pressed={lang === code}
            >
              {code === 'en' ? 'English' : 'العربية'}
              {lang === code ? <Check className="h-3.5 w-3.5" /> : null}
            </button>
          ))}
        </div>
      </section>

      <section className="card p-5">
        <Switch
          label={t('settings.reducedMotion')}
          hint={t('settings.reducedMotionHint')}
          checked={reducedMotion}
          onChange={(value) => {
            setReducedMotion(value);
            void persist({ reduced_motion: value });
          }}
        />
      </section>
    </div>
  );
}
