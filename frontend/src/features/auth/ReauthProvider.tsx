import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { api } from '@/lib/api';
import { clearReauthToken, errorMessage, setReauthPrompt, setReauthToken } from '@/core';
import { useI18n } from '@/i18n';
import { useAuth } from './AuthProvider';

/**
 * The password box that appears when a staff action needs a fresh confirmation.
 *
 * It sits above the screens so the client can ask for it from anywhere: a request that
 * comes back asking for a password waits here, gets its token, and carries on. Cancelling
 * resolves to nothing, and the caller then shows the server's own refusal.
 */
export function ReauthProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const settle = useRef<((token: string | null) => void) | null>(null);

  const close = useCallback((token: string | null) => {
    const resolve = settle.current;
    settle.current = null;
    setOpen(false);
    setBusy(false);
    setPassword('');
    setCode('');
    setError(null);
    resolve?.(token);
  }, []);

  useEffect(() => {
    setReauthPrompt(
      () =>
        new Promise<string | null>((resolve) => {
          // A prompt already on screen belongs to an earlier request; the person only
          // needs one box, and its answer serves both.
          settle.current?.(null);
          settle.current = resolve;
          setOpen(true);
        }),
    );
    return () => setReauthPrompt(null);
  }, []);

  // Signing out must not leave a confirmation behind for whoever signs in next.
  useEffect(() => {
    if (!user) clearReauthToken();
  }, [user]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.auth.reauth({ password, totp_code: code.trim() || null });
      setReauthToken(result.reauth_token, result.expires_in);
      close(result.reauth_token);
    } catch (failure) {
      setError(errorMessage(failure, t, 'reauth.failed'));
      setBusy(false);
    }
  };

  return (
    <>
      {children}
      <Modal open={open} title={t('reauth.title')} onClose={() => close(null)}>
        <form onSubmit={submit} className="space-y-4">
          <p className="text-sm text-muted">{t('reauth.body')}</p>
          <Input
            label={t('reauth.password')}
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            error={error ?? undefined}
            autoFocus
            required
          />
          {user?.two_factor_enabled ? (
            <Input
              label={t('reauth.code')}
              hint={t('reauth.codeHint')}
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
          ) : null}
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={() => close(null)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={busy} disabled={!password}>
              {busy ? t('reauth.confirming') : t('reauth.confirm')}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
