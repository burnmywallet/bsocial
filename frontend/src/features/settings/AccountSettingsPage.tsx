import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Download, KeyRound, LogOut, MonitorSmartphone, ShieldCheck, Trash2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { useI18n } from '@/i18n';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';

const passwordSchema = z.object({ current: z.string().min(1), next: z.string().min(10).max(128) });
type PasswordValues = z.infer<typeof passwordSchema>;

const firstPasswordSchema = z.object({ next: z.string().min(10).max(128) });
type FirstPasswordValues = z.infer<typeof firstPasswordSchema>;

export function AccountSettingsPage() {
  const { t, formatDateTime } = useI18n();
  const { user, setUser, logout } = useAuth();
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [confirm, setConfirm] = useState<'deactivate' | 'delete' | null>(null);
  const [passwordForDanger, setPasswordForDanger] = useState('');
  const [confirmUsername, setConfirmUsername] = useState('');
  const [totpSetup, setTotpSetup] = useState<{ secret: string; url: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);

  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => api.auth.sessions() });
  const history = useQuery({ queryKey: ['login-history'], queryFn: () => api.auth.loginHistory() });

  const passwordForm = useForm<PasswordValues>({
    resolver: zodResolver(passwordSchema),
    defaultValues: { current: '', next: '' },
  });

  const firstPasswordForm = useForm<FirstPasswordValues>({
    resolver: zodResolver(firstPasswordSchema),
    defaultValues: { next: '' },
  });

  const revoke = useMutation({
    mutationFn: (id: string) => api.auth.revokeSession(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['sessions'] });
      push(t('settings.revoked'), 'success');
    },
    onError: (error) => push(error instanceof ApiError ? error.message : t('common.error'), 'error'),
  });

  const logoutAll = useMutation({
    mutationFn: () => api.auth.logoutAll(),
    onSuccess: async () => {
      await logout();
      push(t('auth.signedOut'), 'success');
    },
  });

  const changePassword = passwordForm.handleSubmit(async (values) => {
    try {
      await api.auth.changePassword(values.current, values.next);
      passwordForm.reset();
      push(t('settings.passwordChanged'), 'success');
      await queryClient.invalidateQueries({ queryKey: ['sessions'] });
    } catch (error) {
      push(error instanceof ApiError ? error.message : t('common.error'), 'error');
    }
  });

  const setFirstPassword = firstPasswordForm.handleSubmit(async (values) => {
    try {
      await api.auth.setPassword(values.next);
      firstPasswordForm.reset();
      if (user) setUser({ ...user, has_password: true });
      push(t('settings.passwordSet'), 'success');
      await queryClient.invalidateQueries({ queryKey: ['sessions'] });
    } catch (error) {
      push(error instanceof ApiError ? error.message : t('common.error'), 'error');
    }
  });

  const startTwoFactor = async () => {
    try {
      const setup = await api.auth.setupTwoFactor();
      setTotpSetup({ secret: setup.secret, url: setup.otpauth_url });
    } catch (error) {
      push(error instanceof ApiError ? error.message : t('common.error'), 'error');
    }
  };

  const enableTwoFactor = async () => {
    try {
      const result = await api.auth.enableTwoFactor(totpCode);
      setBackupCodes(result.codes);
      setTotpSetup(null);
      setTotpCode('');
      if (user) setUser({ ...user, two_factor_enabled: true });
      push(t('settings.twoFactorEnabled'), 'success');
    } catch (error) {
      push(error instanceof ApiError ? error.message : t('common.error'), 'error');
    }
  };

  const disableTwoFactor = async () => {
    if (!passwordForDanger) {
      push(t('settings.currentPassword'), 'error');
      return;
    }
    try {
      await api.auth.disableTwoFactor(passwordForDanger, totpCode || undefined);
      if (user) setUser({ ...user, two_factor_enabled: false });
      setTotpCode('');
      push(t('settings.twoFactorDisabled'), 'success');
    } catch (error) {
      push(error instanceof ApiError ? error.message : t('common.error'), 'error');
    }
  };

  const deactivate = async () => {
    try {
      await api.me.deactivate(passwordForDanger);
      push(t('settings.accountDeactivated'), 'success');
      await logout();
    } catch (error) {
      push(error instanceof ApiError ? error.message : t('common.error'), 'error');
    }
  };

  const deleteAccount = async () => {
    try {
      await api.me.deleteAccount(passwordForDanger, confirmUsername);
      push(t('settings.accountDeleted'), 'success');
      await logout();
    } catch (error) {
      push(error instanceof ApiError ? error.message : t('common.error'), 'error');
    }
  };

  if (!user) return null;

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted">{t('settings.accountSubtitle')}</p>

      <section className="card p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <KeyRound className="h-4 w-4 text-[color:var(--primary-text)]" />
          {user.has_password ? t('settings.passwordSection') : t('settings.setPasswordSection')}
        </h2>
        {!user.has_password ? (
          <>
            <p className="mt-1 text-xs text-muted">{t('settings.setPasswordHint')}</p>
            <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={setFirstPassword}>
              <Input
                label={t('settings.newPassword')}
                type="password"
                autoComplete="new-password"
                hint={t('auth.passwordHint')}
                error={firstPasswordForm.formState.errors.next ? t('errors.validation') : undefined}
                {...firstPasswordForm.register('next')}
              />
              <div className="sm:col-span-2 flex justify-end">
                <Button type="submit" loading={firstPasswordForm.formState.isSubmitting}>
                  {t('settings.setPassword')}
                </Button>
              </div>
            </form>
          </>
        ) : (
        <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={changePassword}>
          <Input
            label={t('settings.currentPassword')}
            type="password"
            autoComplete="current-password"
            error={passwordForm.formState.errors.current ? t('errors.validation') : undefined}
            {...passwordForm.register('current')}
          />
          <Input
            label={t('settings.newPassword')}
            type="password"
            autoComplete="new-password"
            hint={t('auth.passwordHint')}
            error={passwordForm.formState.errors.next ? t('errors.validation') : undefined}
            {...passwordForm.register('next')}
          />
          <div className="sm:col-span-2 flex justify-end">
            <Button type="submit" loading={passwordForm.formState.isSubmitting}>
              {t('settings.changePassword')}
            </Button>
          </div>
        </form>
        )}
      </section>

      <section className="card p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <ShieldCheck className="h-4 w-4 text-[color:var(--primary-text)]" />
          {t('settings.twoFactorSection')}
        </h2>
        <p className="mt-1 text-xs text-muted">
          {user.two_factor_enabled ? t('settings.twoFactorOn') : t('settings.twoFactorOff')}
        </p>
        <div className="mt-3 space-y-3">
          {!user.two_factor_enabled && !totpSetup ? (
            <Button size="sm" onClick={startTwoFactor}>
              {t('settings.startSetup')}
            </Button>
          ) : null}
          {totpSetup ? (
            <div className="space-y-2 rounded-xl border bg-bg-soft p-3">
              <p className="text-xs text-muted">{t('settings.setupHint')}</p>
              <code className="block break-all rounded-lg bg-surface-2 px-3 py-2 text-xs">{totpSetup.secret}</code>
              <div className="flex flex-wrap items-end gap-2">
                <Input
                  label={t('settings.codeLabel')}
                  inputMode="numeric"
                  value={totpCode}
                  onChange={(event) => setTotpCode(event.target.value)}
                  wrapperClassName="max-w-[12rem]"
                />
                <Button size="sm" onClick={enableTwoFactor} disabled={totpCode.length < 6}>
                  {t('settings.enable')}
                </Button>
              </div>
            </div>
          ) : null}
          {user.two_factor_enabled ? (
            <div className="flex flex-wrap items-end gap-2">
              <Input
                label={t('settings.codeLabel')}
                inputMode="numeric"
                value={totpCode}
                onChange={(event) => setTotpCode(event.target.value)}
                wrapperClassName="max-w-[12rem]"
              />
              <Button size="sm" variant="secondary" onClick={disableTwoFactor}>
                {t('settings.disable')}
              </Button>
            </div>
          ) : null}
          {backupCodes ? (
            <div className="rounded-xl border border-[color:var(--accent)]/40 bg-[color:var(--accent)]/10 p-3">
              <p className="text-xs font-semibold">{t('settings.backupCodes')}</p>
              <p className="mb-2 text-xs text-muted">{t('settings.backupCodesHint')}</p>
              <div className="grid grid-cols-2 gap-1 font-mono text-xs sm:grid-cols-4">
                {backupCodes.map((code) => (
                  <span key={code}>{code}</span>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </section>

      <section className="card p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <MonitorSmartphone className="h-4 w-4 text-[color:var(--primary-text)]" />
            {t('settings.sessionsSection')}
          </h2>
          <Button size="sm" variant="ghost" loading={logoutAll.isPending} onClick={() => logoutAll.mutate()}>
            <LogOut className="h-3.5 w-3.5" />
            {t('settings.logoutAll')}
          </Button>
        </div>
        <p className="mt-1 text-xs text-muted">{t('settings.sessionsHint')}</p>
        <div className="mt-3 divide-y">
          {sessions.isLoading ? <Skeleton className="my-2 h-10" /> : null}
          {sessions.data?.map((session) => (
            <div key={session.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-sm font-medium">
                  {session.device_name}
                  {session.current ? <Badge tone="success">{t('settings.currentSession')}</Badge> : null}
                </p>
                <p className="text-xs text-muted">
                  {session.ip_address ?? '—'} · {formatDateTime(session.created_at)}
                </p>
              </div>
              {!session.current ? (
                <Button size="sm" variant="ghost" loading={revoke.isPending} onClick={() => revoke.mutate(session.id)}>
                  {t('settings.revoke')}
                </Button>
              ) : null}
            </div>
          ))}
        </div>
      </section>

      <section className="card p-5">
        <h2 className="text-sm font-semibold">{t('settings.historySection')}</h2>
        <p className="mt-1 text-xs text-muted">{t('settings.historyHint')}</p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead className="text-muted">
              <tr>
                <th className="py-1 text-start font-medium">{t('admin.when')}</th>
                <th className="py-1 text-start font-medium">{t('settings.success')}</th>
                <th className="py-1 text-start font-medium">IP</th>
              </tr>
            </thead>
            <tbody>
              {history.data?.map((event) => (
                <tr key={event.id} className="border-t">
                  <td className="py-1.5">{formatDateTime(event.created_at)}</td>
                  <td className={event.success ? 'text-[color:var(--success)]' : 'text-[color:var(--danger)]'}>
                    {event.success ? t('settings.success') : event.failure_reason ?? t('settings.failed')}
                  </td>
                  <td className="text-muted">{event.ip_address ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card p-5">
        <h2 className="text-sm font-semibold">{t('settings.dataSection')}</h2>
        <p className="mt-1 text-xs text-muted">{t('settings.exportHint')}</p>
        <Button
          className="mt-3"
          size="sm"
          variant="secondary"
          onClick={async () => {
            try {
              const data = await api.me.exportData();
              const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
              const url = URL.createObjectURL(blob);
              const link = document.createElement('a');
              link.href = url;
              link.download = `bsocial-${user.username}-export.json`;
              link.click();
              URL.revokeObjectURL(url);
            } catch (error) {
              push(error instanceof ApiError ? error.message : t('common.error'), 'error');
            }
          }}
        >
          <Download className="h-3.5 w-3.5" />
          {t('settings.exportData')}
        </Button>
      </section>

      <section className="card border-[color:var(--danger)]/40 p-5">
        <h2 className="text-sm font-semibold text-[color:var(--danger)]">{t('settings.dangerSection')}</h2>
        <p className="mt-1 text-xs text-muted">{t('settings.deactivateHint')}</p>
        {!user.has_password ? <p className="mt-1 text-xs text-muted">{t('settings.needPasswordHint')}</p> : null}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" disabled={!user.has_password} onClick={() => setConfirm('deactivate')}>
            {t('settings.deactivate')}
          </Button>
          <Button size="sm" variant="danger" disabled={!user.has_password} onClick={() => setConfirm('delete')}>
            <Trash2 className="h-3.5 w-3.5" />
            {t('settings.deleteAccount')}
          </Button>
        </div>
      </section>

      <Modal
        open={confirm !== null}
        title={confirm === 'delete' ? t('settings.deleteAccount') : t('settings.deactivate')}
        onClose={() => {
          setConfirm(null);
          setPasswordForDanger('');
          setConfirmUsername('');
        }}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setConfirm(null);
                setPasswordForDanger('');
                setConfirmUsername('');
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              disabled={!passwordForDanger || (confirm === 'delete' && confirmUsername !== user.username)}
              onClick={confirm === 'delete' ? deleteAccount : deactivate}
            >
              {confirm === 'delete' ? t('settings.deleteAccount') : t('settings.deactivate')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-xs text-muted">
            {confirm === 'delete' ? t('settings.deleteHint') : t('settings.deactivateHint')}
          </p>
          <Input
            label={t('settings.currentPassword')}
            type="password"
            value={passwordForDanger}
            onChange={(event) => setPasswordForDanger(event.target.value)}
          />
          {confirm === 'delete' ? (
            <Input
              label={t('settings.confirmDelete')}
              value={confirmUsername}
              onChange={(event) => setConfirmUsername(event.target.value)}
            />
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
