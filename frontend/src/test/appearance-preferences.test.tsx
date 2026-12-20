import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '@/i18n';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { ToastProvider } from '@/components/ui/Toast';
import { AppearanceSettingsPage } from '@/features/settings/AppearanceSettingsPage';

const updatePreferencesMock = vi.fn();
const setUserMock = vi.fn();

const settings = {
  language: 'en' as const,
  theme: 'bsocial-dark' as const,
  platform_theme: 'auto' as const,
  density: 'comfortable' as const,
  reduced_motion: false,
  email_notifications: true,
  who_can_follow: 'everyone' as const,
  who_can_message: 'everyone' as const,
  who_can_comment: 'everyone' as const,
  who_can_see_friends: 'everyone' as const,
  discoverable: true,
  show_activity_status: true,
};

vi.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({
    user: { id: 'me', username: 'me', display_name: 'Me', settings },
    status: 'authenticated',
    setUser: setUserMock,
  }),
}));

vi.mock('@/lib/api', () => ({
  ApiError: class ApiError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  },
  api: {
    me: {
      updatePreferences: (...args: unknown[]) => updatePreferencesMock(...args),
      updateSettings: vi.fn(),
    },
  },
}));

function wrap() {
  return render(
    <I18nProvider>
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter>
            <AppearanceSettingsPage />
          </MemoryRouter>
        </ToastProvider>
      </ThemeProvider>
    </I18nProvider>,
  );
}

describe('appearance preferences', () => {
  beforeEach(() => {
    updatePreferencesMock.mockReset();
    setUserMock.mockReset();
  });

  it('saves the platform choice on the account and paints it straight away', async () => {
    const user = userEvent.setup();
    updatePreferencesMock.mockResolvedValue({
      platform_theme: 'ios',
      color_theme: 'bsocial-dark',
      language: 'en',
      density: 'comfortable',
    });
    wrap();

    await user.click(screen.getByRole('button', { name: /^iOS$/i }));

    // The skin changes before the request comes back.
    expect(document.documentElement.dataset.platform).toBe('ios');
    await waitFor(() => expect(updatePreferencesMock).toHaveBeenCalledWith({ platform_theme: 'ios' }));
    await waitFor(() => expect(setUserMock).toHaveBeenCalled());
    expect(setUserMock.mock.calls[0][0].settings.platform_theme).toBe('ios');
  });

  it('rolls the skin back when the server refuses the change', async () => {
    const user = userEvent.setup();
    const { ApiError } = await import('@/lib/api');
    updatePreferencesMock.mockRejectedValue(new ApiError(400, 'invalid_preference', 'invalid preference'));
    wrap();

    await user.click(screen.getByRole('button', { name: /^iOS$/i }));

    await waitFor(() => expect(updatePreferencesMock).toHaveBeenCalled());
    // Back to what the account had, and the session is left untouched.
    await waitFor(() => expect(document.documentElement.dataset.platform).not.toBe('ios'));
    // The session is put back to the settings the account actually has.
    expect(setUserMock).toHaveBeenCalledWith(expect.objectContaining({ settings }));
    expect(setUserMock.mock.calls[0][0].settings.platform_theme).toBe('auto');
  });
});
