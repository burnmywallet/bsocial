import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { api } from '@/lib/api';
import { AuthLayout } from './AuthLayout';
import { Input } from '@/components/ui/Field';
import { Button } from '@/components/ui/Button';
import { useAuth } from './AuthProvider';
import { ApiError } from '@/lib/api';
import { errorMessage } from '@/core';
import { useI18n } from '@/i18n';

const schema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  totp_code: z.string().optional(),
});

type FormValues = z.infer<typeof schema>;

export function LoginPage() {
  const { t } = useI18n();
  const { login, status } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [needsTotp, setNeedsTotp] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } });

  if (status === 'authenticated') {
    return <Navigate to="/home" replace />;
  }

  const [facebookReady, setFacebookReady] = useState(false);

  useEffect(() => {
    let alive = true;
    void api.facebook
      .status()
      .then((result) => {
        if (alive) setFacebookReady(result.configured);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const onSubmit = async (values: FormValues) => {
    setFormError(null);
    try {
      await login(values);
      const next = params.get('next');
      navigate(next ? decodeURIComponent(next) : '/home', { replace: true });
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.code === 'totp_required') {
          setNeedsTotp(true);
          setFormError(t('auth.totpHint'));
          return;
        }
        setFormError(error.message);
        return;
      }
      setFormError(t('errors.network'));
    }
  };

  return (
    <AuthLayout
      title={t('auth.signInTitle')}
      subtitle={t('auth.signInSubtitle')}
      footer={
        <>
          {t('auth.noAccount')}{' '}
          <Link className="link font-semibold" to="/register">
            {t('nav.signUp')}
          </Link>
        </>
      }
    >
      <form className="space-y-4" onSubmit={handleSubmit(onSubmit)} noValidate>
        <Input
          label={t('auth.emailLabel')}
          type="email"
          autoComplete="email"
          error={errors.email ? t('errors.validation') : undefined}
          {...register('email')}
        />
        <Input
          label={t('auth.passwordLabel')}
          type="password"
          autoComplete="current-password"
          error={errors.password ? t('errors.validation') : undefined}
          {...register('password')}
        />
        {needsTotp ? (
          <Input
            label={t('auth.totpLabel')}
            inputMode="numeric"
            autoComplete="one-time-code"
            hint={t('auth.totpHint')}
            {...register('totp_code')}
          />
        ) : null}
        {formError ? (
          <p
            className="rounded-xl border border-[color:var(--danger)]/40 bg-[color:var(--danger)]/10 px-3 py-2 text-xs text-[color:var(--danger)]"
            role="alert"
          >
            {formError}
          </p>
        ) : null}
        <Button type="submit" className="w-full" loading={isSubmitting}>
          {t('nav.signIn')}
        </Button>
        {facebookReady ? (
          <Button
            type="button"
            variant="secondary"
            className="w-full"
            onClick={() => {
              void (async () => {
                try {
                  const { authorize_url } = await api.facebook.start();
                  window.location.assign(authorize_url);
                } catch (error) {
                  setFormError(errorMessage(error, t, 'auth.facebookFailed'));
                }
              })();
            }}
          >
            {t('auth.continueWithFacebook')}
          </Button>
        ) : null}
        <div className="text-center">
          <Link to="/forgot-password" className="text-xs text-muted hover:text-text">
            {t('auth.forgotPassword')}
          </Link>
        </div>
      </form>
    </AuthLayout>
  );
}
