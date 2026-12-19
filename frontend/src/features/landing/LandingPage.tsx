import { Link } from 'react-router-dom';
import { Fingerprint, Languages, Palette, ShieldCheck, Users, Zap } from 'lucide-react';
import { Brand } from '@/components/layout/Brand';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/features/auth/AuthProvider';
import { useI18n } from '@/i18n';
import { useTheme, THEMES } from '@/theme/ThemeProvider';

export function LandingPage() {
  const { t, lang, setLang } = useI18n();
  const { status } = useAuth();
  const { theme, setTheme } = useTheme();

  const features = [
    { icon: <Users className="h-5 w-5" />, title: t('landing.featureProfilesTitle'), body: t('landing.featureProfilesBody') },
    { icon: <Fingerprint className="h-5 w-5" />, title: t('landing.featurePrivacyTitle'), body: t('landing.featurePrivacyBody') },
    { icon: <ShieldCheck className="h-5 w-5" />, title: t('landing.featureSecurityTitle'), body: t('landing.featureSecurityBody') },
    { icon: <Palette className="h-5 w-5" />, title: t('landing.featureThemesTitle'), body: t('landing.featureThemesBody') },
  ];

  return (
    <div className="min-h-screen">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-6 py-6">
        <Brand />
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setLang(lang === 'en' ? 'ar' : 'en')}
            className="btn btn-ghost btn-sm"
            aria-label={t('common.language')}
          >
            <Languages className="h-4 w-4" />
            {lang === 'en' ? 'العربية' : 'English'}
          </button>
          <select
            aria-label={t('common.theme')}
            value={theme}
            onChange={(event) => setTheme(event.target.value as (typeof THEMES)[number])}
            className="input max-w-[9rem] py-1.5 text-xs"
          >
            {THEMES.map((name) => (
              <option key={name} value={name}>
                {t(`themes.${name}`)}
              </option>
            ))}
          </select>
          {status === 'authenticated' ? (
            <Link to="/home">
              <Button size="sm">{t('nav.home')}</Button>
            </Link>
          ) : (
            <Link to="/login">
              <Button size="sm" variant="secondary">
                {t('nav.signIn')}
              </Button>
            </Link>
          )}
        </div>
      </header>

      <section className="mx-auto grid w-full max-w-6xl items-center gap-10 px-6 pb-10 pt-8 lg:grid-cols-[1.1fr_0.9fr]">
        <div>
          <p className="chip mb-5 border-transparent bg-[color:var(--primary)]/12 text-[color:var(--primary)]">
            <Zap className="h-3.5 w-3.5" />
            {t('common.description')}
          </p>
          <h1 className="text-4xl font-black leading-tight tracking-tight sm:text-5xl">
            {t('landing.heroTitle')}
          </h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-muted">{t('landing.heroSubtitle')}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/register">
              <Button>{t('landing.ctaPrimary')}</Button>
            </Link>
            <Link to="/login">
              <Button variant="secondary">{t('landing.ctaSecondary')}</Button>
            </Link>
          </div>
          <p className="mt-6 max-w-xl text-xs leading-relaxed text-muted">{t('landing.phaseNote')}</p>
        </div>

        <div className="card overflow-hidden p-0">
          <img
            src="/brand/bsocial-hero.jpg"
            alt={t('common.appName')}
            className="h-full w-full object-cover"
            loading="eager"
          />
        </div>
      </section>

      <section className="mx-auto w-full max-w-6xl px-6 pb-20">
        <div className="grid gap-4 sm:grid-cols-2">
          {features.map((feature) => (
            <article key={feature.title} className="card p-5">
              <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-surface-2 text-primary">
                {feature.icon}
              </div>
              <h2 className="text-sm font-semibold">{feature.title}</h2>
              <p className="mt-1 text-xs leading-relaxed text-muted">{feature.body}</p>
            </article>
          ))}
        </div>
        <footer className="mt-12 flex flex-col items-center gap-2 border-t pt-6 text-center text-xs text-muted">
          <p>
            {t('common.appName')} — {t('common.tagline')}
          </p>
          <p>Developed by BurnMyWallet · MIT License</p>
          <p>{t('common.stickerCredit')}</p>
        </footer>
      </section>
    </div>
  );
}
