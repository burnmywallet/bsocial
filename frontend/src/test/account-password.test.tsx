import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nProvider } from '@/i18n';
import { ToastProvider } from '@/components/ui/Toast';
import { AccountSettingsPage } from '@/features/settings/AccountSettingsPage';

const setPasswordMock = vi.fn();
const changePasswordMock = vi.fn();
const setUserMock = vi.fn();

const baseMe = {
  id: 'me',
  username: 'me',
  email: 'me@example.com',
  display_name: 'Me',
  role: 'user',
  status: 'active',
  email_verified: true,
  two_factor_enabled: false,
  has_password: true,
  avatar_url: null,
  created_at: '2026-01-01T00:00:00Z',
  settings: {
    language: 'en',
    theme: 'bsocial-dark',
    platform_theme: 'dark',
    density: 'comfortable',
    reduced_motion: false,
    email_notifications: true,
    who_can_follow: 'everyone',
    who_can_message: 'everyone',
    who_can_comment: 'everyone',
    who_can_see_friends: 'everyone',
    discoverable: true,
    show_activity_status: true,
  },
  profile: { display_name: 'Me', visibility: 'public' },
};

const me = { ...baseMe };

vi.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({ user: me, setUser: setUserMock, status: 'authenticated', logout: vi.fn() }),
}));

vi.mock('@/lib/api', () => ({
  ApiError: class ApiError extends Error {},
  api: {
    auth: {
      setPassword: (...args: unknown[]) => setPasswordMock(...args),
      changePassword: (...args: unknown[]) => changePasswordMock(...args),
      sessions: () => Promise.resolve([]),
      loginHistory: () => Promise.resolve([]),
      revokeSession: vi.fn(),
      logoutAll: vi.fn(),
    },
    me: { exportData: vi.fn() },
  },
}));

function wrap() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider>
        <ToastProvider>
          <AccountSettingsPage />
        </ToastProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
}

describe('account settings, password section', () => {
  beforeEach(() => {
    setPasswordMock.mockReset();
    changePasswordMock.mockReset();
    setUserMock.mockReset();
    me.has_password = true;
  });

  it('asks for a first password when the account signs in with Facebook', async () => {
    me.has_password = false;
    wrap();

    expect(await screen.findByText('Set a password')).toBeInTheDocument();
    expect(screen.queryByLabelText('Current password')).not.toBeInTheDocument();
    expect(screen.getByText(/You sign in with Facebook today/)).toBeInTheDocument();
  });

  it('sends the first password and tells the app the account has one now', async () => {
    me.has_password = false;
    setPasswordMock.mockResolvedValue({ message: 'ok' });
    wrap();

    await userEvent.type(await screen.findByLabelText('New password'), 'BrandNewPass!2026');
    await userEvent.click(screen.getByRole('button', { name: 'Set password' }));

    await waitFor(() => expect(setPasswordMock).toHaveBeenCalledWith('BrandNewPass!2026'));
    expect(setUserMock).toHaveBeenCalledWith(expect.objectContaining({ has_password: true }));
    expect(changePasswordMock).not.toHaveBeenCalled();
  });

  it('keeps the change-password form for an account that already has one', async () => {
    wrap();

    expect(await screen.findByLabelText('Current password')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Set password' })).not.toBeInTheDocument();
  });

  it('will not offer deactivation until a password exists', async () => {
    me.has_password = false;
    wrap();

    expect(await screen.findByRole('button', { name: 'Deactivate account' })).toBeDisabled();
    expect(screen.getByText(/Set a password first/)).toBeInTheDocument();
  });
});
