import { Link, Navigate } from 'react-router-dom';
import {
  ArrowRight,
  Bell,
  Fingerprint,
  Languages,
  Lock,
  MessageSquare,
  Palette,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { Brand } from '@/components/layout/Brand';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/features/auth/AuthProvider';
import { useI18n } from '@/i18n';
import { useTheme, THEMES } from '@/theme/ThemeProvider';

/**
 * The front door.
 *
 * Someone who is already signed in has no use for a sales page, so they are sent to their
 * feed. Everyone else gets the product itself: a real screenshot of the running app, what it
 * does, and the three things they will do in their first minute.
 */
export function LandingPage() {
  const { t, lang, setLang } = useI18n();
  const { status } = useAuth();
  const { theme, setTheme } = useTheme();

  if (status === 'authenticated') return <Navigate to="/home" replace />;

  const features = [
    { icon: <Users className="h-5 w-5" />, title: t('landing.featureProfilesTitle'), body: t('landing.featureProfilesBody') },
    { icon: <Fingerprint className="h-5 w-5" />, title: t('landing.featurePrivacyTitle'), body: t('landing.featurePrivacyBody') },
    { icon: <ShieldCheck className="h-5 w-5" />, title: t('landing.featureSecurityTitle'), body: t('landing.featureSecurityBody') },
    { icon: <Palette className="h-5 w-5" />, title: t('landing.featureThemesTitle'), body: t('landing.featureThemesBody') },
  ];

  const steps = [
    { icon: <Sparkles className="h-4 w-4" />, title: t('landing.step1Title'), body: t('landing.step1Body') },
    { icon: <Users className="h-4 w-4" />, title: t('landing.step2Title'), body: t('landing.step2Body') },
    { icon: <MessageSquare className="h-4 w-4" />, title: t('landing.step3Title'), body: t('landing.step3Body') },
  ];

  const promises = [
    t('landing.securityPoint1'),
    t('landing.securityPoint2'),
    t('landing.securityPoint3'),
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
            className="input hidden max-w-[9rem] py-1.5 text-xs sm:block"
          >
            {THEMES.map((name) => (
              <option key={name} value={name}>
                {t(`themes.${name}`)}
              </option>
            ))}
          </select>
          <Link to="/login">
            <Button size="sm" variant="secondary" className="whitespace-nowrap">
              {t('nav.signIn')}
            </Button>
          </Link>
        </div>
      </header>

      <section className="mx-auto grid w-full max-w-6xl items-center gap-10 px-6 pb-12 pt-6 lg:grid-cols-[0.95fr_1.05fr]">
        <div>
          <p className="chip mb-5 border-transparent bg-[color:var(--primary)]/12 text-[color:var(--primary-text)]">
            <Sparkles className="h-3.5 w-3.5" />
            {t('landing.badge')}
          </p>
          <h1 className="text-4xl font-black leading-tight tracking-tight sm:text-5xl">
            {t('landing.heroTitle')}
          </h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-muted">{t('landing.heroSubtitle')}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/register">
              <Button>
                {t('landing.ctaPrimary')}
                <ArrowRight className="h-4 w-4 rtl:rotate-180" />
              </Button>
            </Link>
            <Link to="/login">
              <Button variant="secondary">{t('landing.ctaSecondary')}</Button>
            </Link>
          </div>
          <dl className="mt-8 grid max-w-lg grid-cols-3 gap-3">
            {[
              { value: t('landing.statPosts'), label: t('landing.statPostsLabel') },
              { value: t('landing.statPrivacy'), label: t('landing.statPrivacyLabel') },
              { value: t('landing.statSpeed'), label: t('landing.statSpeedLabel') },
            ].map((stat) => (
              <div key={stat.label} className="rounded-xl border bg-surface/60 p-3">
                <dt className="text-lg font-bold">{stat.value}</dt>
                <dd className="text-[11px] text-muted">{stat.label}</dd>
              </div>
            ))}
          </dl>
        </div>

        {/* The product, not an illustration: a screenshot of the running app. */}
        <div className="card overflow-hidden p-0">
          <div className="flex items-center gap-1.5 border-b bg-surface-2/70 px-3 py-2">
            <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f57]" aria-hidden />
            <span className="h-2.5 w-2.5 rounded-full bg-[#febc2e]" aria-hidden />
            <span className="h-2.5 w-2.5 rounded-full bg-[#28c840]" aria-hidden />
            <span className="ms-3 truncate text-[11px] text-muted">bsocial</span>
          </div>
          <img
            src="/brand/app-home.png"
            alt={t('landing.screenshotAlt')}
            className="w-full"
            loading="eager"
            width={1280}
            height={800}
          />
        </div>
      </section>

      <section className="mx-auto w-full max-w-6xl px-6 pb-4">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">{t('landing.featuresTitle')}</h2>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          {features.map((feature) => (
            <article key={feature.title} className="card p-5">
              <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-surface-2 text-[color:var(--primary-text)]">
                {feature.icon}
              </div>
              <h3 className="text-sm font-semibold">{feature.title}</h3>
              <p className="mt-1 text-xs leading-relaxed text-muted">{feature.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="mx-auto w-full max-w-6xl px-6 py-10">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">{t('landing.howTitle')}</h2>
        <ol className="mt-3 grid gap-4 sm:grid-cols-3">
          {steps.map((step, index) => (
            <li key={step.title} className="card p-5">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[color:var(--primary)] text-xs font-bold text-white">
                  {index + 1}
                </span>
                <span className="text-[color:var(--primary-text)]">{step.icon}</span>
              </div>
              <h3 className="mt-3 text-sm font-semibold">{step.title}</h3>
              <p className="mt-1 text-xs leading-relaxed text-muted">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="mx-auto w-full max-w-6xl px-6 pb-12">
        <div className="card grid gap-6 p-6 sm:grid-cols-[1fr_1.2fr] sm:items-center">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Lock className="h-4 w-4 text-[color:var(--primary-text)]" />
              {t('landing.securityTitle')}
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-muted">{t('landing.securityBody')}</p>
          </div>
          <ul className="space-y-2">
            {promises.map((promise) => (
              <li key={promise} className="flex items-start gap-2 text-xs">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[color:var(--primary-text)]" />
                <span>{promise}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <footer className="mx-auto w-full max-w-6xl px-6 pb-10">
        <div className="flex flex-col items-center gap-2 border-t pt-6 text-center text-xs text-muted">
          <p className="flex items-center gap-1.5">
            <Bell className="h-3.5 w-3.5" />
            {t('landing.footerLine')}
          </p>
          <nav className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
            <Link to="/terms" className="hover:text-text">
              {t('legal.terms')}
            </Link>
            <Link to="/privacy" className="hover:text-text">
              {t('legal.privacy')}
            </Link>
            <Link to="/cookies" className="hover:text-text">
              {t('legal.cookies')}
            </Link>
            <Link to="/community-standards" className="hover:text-text">
              {t('legal.communityStandards')}
            </Link>
            <Link to="/data-deletion" className="hover:text-text">
              {t('legal.dataDeletion')}
            </Link>
          </nav>
          <p>
            {t('common.appName')} — {t('common.tagline')}
          </p>
          <p>Developed by BurnMyWallet · MIT License</p>
          <p>{t('common.stickerCredit')}</p>
        </div>
      </footer>
    </div>
  );
}
