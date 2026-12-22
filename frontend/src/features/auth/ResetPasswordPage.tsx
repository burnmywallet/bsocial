import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AuthLayout } from './AuthLayout';
import { Input } from '@/components/ui/Field';
import { Button } from '@/components/ui/Button';
import { api } from '@/lib/api';
import { errorMessage } from '@/core';
import { useI18n } from '@/i18n';

const schema = z
  .object({
    password: z.string().min(10).max(128),
    confirm: z.string().min(10).max(128),
  })
  .refine((values) => values.password === values.confirm, { path: ['confirm'], message: 'Passwords do not match' });

type FormValues = z.infer<typeof schema>;

export function ResetPasswordPage() {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [done, setDone] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { password: '', confirm: '' } });

  const onSubmit = async (values: FormValues) => {
    setFormError(null);
    try {
      await api.auth.resetPassword(token, values.password);
      setDone(true);
    } catch (error) {
      setFormError(errorMessage(error, t, 'errors.network'));
    }
  };

  return (
    <AuthLayout
      title={t('auth.resetTitle')}
      footer={
        <Link className="link" to="/login">
          {t('nav.signIn')}
        </Link>
      }
    >
      {done ? (
        <p className="rounded-xl border border-[color:var(--success)]/40 bg-[color:var(--success)]/10 px-3 py-3 text-sm text-[color:var(--success)]">
          {t('auth.resetDone')}
        </p>
      ) : (
        <form className="space-y-4" onSubmit={handleSubmit(onSubmit)} noValidate>
          <Input
            label={t('settings.newPassword')}
            type="password"
            autoComplete="new-password"
            hint={t('auth.passwordHint')}
            error={errors.password ? t('errors.validation') : undefined}
            {...register('password')}
          />
          <Input
            label={t('common.confirm')}
            type="password"
            autoComplete="new-password"
            error={errors.confirm?.message}
            {...register('confirm')}
          />
          {formError ? (
            <p className="text-xs text-[color:var(--danger)]" role="alert">
              {formError}
            </p>
          ) : null}
          <Button type="submit" className="w-full" loading={isSubmitting} disabled={!token}>
            {t('common.save')}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
