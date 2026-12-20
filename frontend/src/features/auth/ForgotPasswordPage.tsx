import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AuthLayout } from './AuthLayout';
import { Input } from '@/components/ui/Field';
import { Button } from '@/components/ui/Button';
import { api } from '@/lib/api';
import { errorMessage } from '@/core';
import { useI18n } from '@/i18n';

const schema = z.object({ email: z.string().email() });
type FormValues = z.infer<typeof schema>;

export function ForgotPasswordPage() {
  const { t } = useI18n();
  const [sent, setSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { email: '' } });

  const onSubmit = async (values: FormValues) => {
    setFormError(null);
    try {
      await api.auth.forgotPassword(values.email);
      setSent(true);
    } catch (error) {
      setFormError(errorMessage(error, t, 'errors.network'));
    }
  };

  return (
    <AuthLayout
      title={t('auth.forgotTitle')}
      subtitle={t('auth.forgotSubtitle')}
      footer={
        <Link className="link" to="/login">
          {t('nav.signIn')}
        </Link>
      }
    >
      {sent ? (
        <p className="rounded-xl border border-[color:var(--success)]/40 bg-[color:var(--success)]/10 px-3 py-3 text-sm text-[color:var(--success)]">
          {t('auth.forgotSent')}
        </p>
      ) : (
        <form className="space-y-4" onSubmit={handleSubmit(onSubmit)} noValidate>
          <Input
            label={t('auth.emailLabel')}
            type="email"
            autoComplete="email"
            error={errors.email ? t('errors.validation') : undefined}
            {...register('email')}
          />
          {formError ? (
            <p className="text-xs text-[color:var(--danger)]" role="alert">
              {formError}
            </p>
          ) : null}
          <Button type="submit" className="w-full" loading={isSubmitting}>
            {t('auth.forgotTitle')}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
