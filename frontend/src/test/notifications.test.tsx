import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom';
import { I18nProvider } from '@/i18n';
import { ToastProvider } from '@/components/ui/Toast';
import { NotificationsPage } from '@/features/notifications/NotificationsPage';
import { NotificationPreferences } from '@/features/notifications/NotificationPreferences';

const listMock = vi.fn();
const readAllMock = vi.fn();
const readMock = vi.fn();
const prefsMock = vi.fn();
const updatePrefMock = vi.fn();

let emailMasterOn = true;
vi.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({
    user: { id: 'me', username: 'me', settings: { email_notifications: emailMasterOn } },
    status: 'authenticated',
  }),
}));

vi.mock('@/lib/api', () => ({
  api: {
    notifications: {
      list: () => listMock(),
      readAll: () => readAllMock(),
      read: (...args: unknown[]) => readMock(...args),
      preferences: () => prefsMock(),
      updatePreference: (...args: unknown[]) => updatePrefMock(...args),
    },
  },
}));

const actor = {
  id: 'u2',
  username: 'omar',
  display_name: 'Omar Fathy',
  avatar_url: null,
  is_following: false,
  follows_you: false,
  is_private: false,
};

/** The preferences moved to Settings: reading notifications and choosing which
 *  ones arrive are separate screens now, so the switches render there. */
function wrapPreferences() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider>
        <ToastProvider>
          <MemoryRouter>
            <NotificationPreferences />
          </MemoryRouter>
        </ToastProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
}

function wrap() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider>
        <ToastProvider>
          <MemoryRouter>
            <NotificationsPage />
          </MemoryRouter>
        </ToastProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
}

function PostProbe() {
  const { id } = useParams();
  return <p>post {id}</p>;
}

function wrapWithRoutes() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={['/notifications']}>
            <Routes>
              <Route path="/notifications" element={<NotificationsPage />} />
              <Route path="/p/:id" element={<PostProbe />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
}

describe('notifications page', () => {
  beforeEach(() => {
    listMock.mockReset().mockResolvedValue({
      items: [
        {
          id: 'n1',
          type: 'comment',
          actor,
          target_type: 'post',
          target_id: 'p1',
          payload: { excerpt: 'nice one' },
          read_at: null,
          created_at: new Date().toISOString(),
        },
      ],
      total: 1,
      unread: 1,
      limit: 30,
      offset: 0,
      has_more: false,
    });
    readAllMock.mockReset().mockResolvedValue({ message: '1 notifications marked as read' });
    readMock.mockReset().mockResolvedValue({});
    prefsMock.mockReset().mockResolvedValue([
      { type: 'reaction', in_app: true, email: false },
      { type: 'comment', in_app: true, email: false },
    ]);
    updatePrefMock.mockReset().mockResolvedValue({ type: 'reaction', in_app: false, email: false });
  });

  it('shows a notification with its actor and excerpt', async () => {
    wrap();
    await screen.findByText('Omar Fathy');
    expect(screen.getAllByText(/commented on your post/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/nice one/)).toBeInTheDocument();
  });

  it('marks everything read from the header action', async () => {
    const user = userEvent.setup();
    wrap();
    await screen.findByText('Omar Fathy');
    await user.click(screen.getByRole('button', { name: /mark all as read/i }));
    await waitFor(() => expect(readAllMock).toHaveBeenCalled());
  });

  it('renders a message notification instead of dropping it', async () => {
    listMock.mockResolvedValue({
      items: [
        {
          id: 'n5',
          type: 'message',
          actor,
          target_type: 'conversation',
          target_id: 'c1',
          payload: { excerpt: 'are you around?' },
          read_at: null,
          created_at: new Date().toISOString(),
        },
      ],
      total: 1,
      unread: 1,
      limit: 30,
      offset: 0,
      has_more: false,
    });
    wrap();
    expect(await screen.findByText(/are you around/)).toBeInTheDocument();
    // The chip and the row both name the type; the row is the one carrying the excerpt.
    expect(screen.getAllByText(/sent you a message/i).length).toBeGreaterThan(1);
  });

  it('splits new from earlier and opens the post a comment belongs to', async () => {
    const user = userEvent.setup();
    listMock.mockResolvedValue({
      items: [
        {
          id: 'n1',
          type: 'comment',
          actor,
          target_type: 'post',
          target_id: 'p9',
          payload: { excerpt: 'nice one', post_id: 'p9' },
          read_at: null,
          created_at: new Date().toISOString(),
        },
        {
          id: 'n2',
          type: 'follow',
          actor,
          target_type: 'user',
          target_id: 'u2',
          payload: null,
          read_at: new Date().toISOString(),
          created_at: new Date(Date.now() - 86_400_000).toISOString(),
        },
      ],
      total: 2,
      unread: 1,
      limit: 30,
      offset: 0,
      has_more: false,
    });
    wrapWithRoutes();
    expect(await screen.findByText('New')).toBeInTheDocument();
    expect(screen.getByText('Earlier')).toBeInTheDocument();
    const row = (await screen.findByText(/nice one/)).closest('button');
    expect(row).not.toBeNull();
    await user.click(row!);
    expect(await screen.findByText('post p9')).toBeInTheDocument();
  });

  it('filters the list by type', async () => {
    const user = userEvent.setup();
    listMock.mockResolvedValue({
      items: [
        {
          id: 'n1',
          type: 'comment',
          actor,
          target_type: 'post',
          target_id: 'p1',
          payload: { excerpt: 'nice one' },
          read_at: null,
          created_at: new Date().toISOString(),
        },
        {
          id: 'n2',
          type: 'follow',
          actor,
          target_type: 'user',
          target_id: 'u2',
          payload: null,
          read_at: null,
          created_at: new Date().toISOString(),
        },
      ],
      total: 2,
      unread: 2,
      limit: 30,
      offset: 0,
      has_more: false,
    });
    wrap();
    await screen.findByText(/nice one/);
    await user.click(screen.getAllByRole('button', { name: /started following you/i })[0]);
    await waitFor(() => expect(screen.queryByText(/nice one/)).toBeNull());
  });

  it('turns a notification type off from the settings list', async () => {
    const user = userEvent.setup();
    wrapPreferences();
    await screen.findAllByRole('switch');
    const switches = screen.getAllByRole('switch');
    await user.click(switches[0]);
    await waitFor(() => expect(updatePrefMock).toHaveBeenCalledWith('reaction', { in_app: false }));
  });

  it('sends a type by email only when the account email switch is on', async () => {
    const user = userEvent.setup();
    emailMasterOn = true;
    wrapPreferences();
    await screen.findAllByRole('switch');
    const emailSwitches = screen.getAllByRole('switch').filter((node) => node.getAttribute('aria-checked') !== null);
    // Every type has an email switch of its own; the first row's is the second switch.
    const firstEmail = emailSwitches[1];
    await user.click(firstEmail);
    await waitFor(() => expect(updatePrefMock).toHaveBeenCalledWith('reaction', { email: true }));
  });

  it('blocks the email switches while the account-wide email setting is off', async () => {
    emailMasterOn = false;
    wrapPreferences();
    await screen.findAllByRole('switch');
    const emailSwitches = screen.getAllByRole('switch').filter((node) => (node as HTMLButtonElement).disabled);
    expect(emailSwitches.length).toBeGreaterThan(0);
    emailMasterOn = true;
  });
});
