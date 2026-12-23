import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '@/i18n';
import { ToastProvider } from '@/components/ui/Toast';
import {
  AdminOverview,
  EmailSettings,
  ModerationHistory,
  PlatformSettings,
  SystemPanel,
  TrendPanel,
  ContentPanel,
  ReportsPanel,
} from '@/features/admin/AdminDashboard';

const overviewMock = vi.fn();
const analyticsMock = vi.fn();
const historyMock = vi.fn();
const settingsMock = vi.fn();
const saveSettingsMock = vi.fn();
const healthMock = vi.fn();
const jobsMock = vi.fn();
const emailSettingsMock = vi.fn();
const saveEmailSettingsMock = vi.fn();
const testEmailMock = vi.fn();
const queueMock = vi.fn();
const summaryMock = vi.fn();
const resolveMock = vi.fn();
const contentMock = vi.fn();
const removeContentMock = vi.fn();
const restoreContentMock = vi.fn();
const trendMock = vi.fn();
const setTrendMock = vi.fn();
const clearTrendMock = vi.fn();

vi.mock('@/lib/api', () => ({
  ApiError: class ApiError extends Error {},
  api: {
    moderation: {
      queue: (...args: unknown[]) => queueMock(...args),
      summary: () => summaryMock(),
      review: vi.fn(),
      resolve: (...args: unknown[]) => resolveMock(...args),
    },
    admin: {
      overview: () => overviewMock(),
      analytics: () => analyticsMock(),
      moderationHistory: () => historyMock(),
      settings: () => settingsMock(),
      saveSettings: (...args: unknown[]) => saveSettingsMock(...args),
      health: () => healthMock(),
      jobs: () => jobsMock(),
      emailSettings: () => emailSettingsMock(),
      saveEmailSettings: (...args: unknown[]) => saveEmailSettingsMock(...args),
      testEmail: (...args: unknown[]) => testEmailMock(...args),
      content: (...args: unknown[]) => contentMock(...args),
      removeContent: (...args: unknown[]) => removeContentMock(...args),
      restoreContent: (...args: unknown[]) => restoreContentMock(...args),
      trend: () => trendMock(),
      setTrend: (...args: unknown[]) => setTrendMock(...args),
      clearTrend: (...args: unknown[]) => clearTrendMock(...args),
    },
  },
}));

function wrap(node: React.ReactNode, lang: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider initialLanguage={lang}>
        <ToastProvider>
          <MemoryRouter>{node}</MemoryRouter>
        </ToastProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
}

const overview = {
  total_users: 42,
  active_users_30d: 12,
  active_users_24h: 3,
  new_users_24h: 1,
  new_users_7d: 5,
  verified_users: 30,
  suspended_users: 2,
  banned_users: 1,
  total_posts: 128,
  total_comments: 64,
  total_groups: 4,
  total_pages: 2,
  total_messages: 512,
  total_reels: 6,
  total_stories: 9,
  reports_open: 3,
  reports_total: 10,
  media_storage_bytes: 5 * 1024 * 1024,
  media_files: 21,
  total_reactions: 977,
  trend_active: 1,
  trend_top: [
    {
      target_type: 'hashtag',
      label: '#ramadan',
      weight: 40,
      expires_at: new Date('2026-12-25T09:00:00Z').toISOString(),
    },
  ],
};

describe('admin dashboard', () => {
  beforeEach(() => {
    overviewMock.mockReset().mockResolvedValue(overview);
    analyticsMock.mockReset().mockResolvedValue({
      days: 3,
      points: [
        { day: '2026-12-17', users: 1, posts: 2, comments: 0, messages: 4, reactions: 5, reports: 0 },
        { day: '2026-12-18', users: 0, posts: 0, comments: 0, messages: 0, reactions: 0, reports: 1 },
        { day: '2026-12-19', users: 2, posts: 3, comments: 1, messages: 6, reactions: 9, reports: 0 },
      ],
    });
    historyMock.mockReset().mockResolvedValue({
      items: [
        {
          id: 'a1',
          moderator_id: 'm1',
          moderator_username: 'hana',
          report_id: 'r1',
          target_type: 'post',
          target_id: 'p1',
          action: 'remove_content',
          note: 'spam',
          created_at: new Date('2026-12-19T09:00:00Z').toISOString(),
        },
      ],
      total: 1,
      limit: 30,
      offset: 0,
      has_more: false,
    });
    settingsMock.mockReset().mockResolvedValue({
      items: [
        {
          key: 'registration_open',
          kind: 'bool',
          label: 'Registration open',
          help: 'When off, new accounts cannot be created.',
          value: true,
          min: null,
          max: null,
        },
      ],
    });
    saveSettingsMock.mockReset().mockResolvedValue({ items: [] });
    healthMock.mockReset().mockResolvedValue({
      status: 'ok',
      database: 'ok',
      version: '1.0.0',
      uptime_seconds: 600,
      environment: 'test',
      migrations: 'abc123',
    });
    jobsMock.mockReset().mockResolvedValue({
      email_pending: 2,
      email_sent: 40,
      email_failed: 0,
      recent: [],
    });
    emailSettingsMock.mockReset().mockResolvedValue({
      host: 'smtp.example.com',
      port: 587,
      username: 'mailer',
      password_set: true,
      encryption: 'starttls',
      from_name: 'Bsocial',
      from_address: 'no-reply@example.com',
      source: 'dashboard',
      configured: true,
      env_available: false,
    });
    saveEmailSettingsMock.mockReset().mockResolvedValue({});
    queueMock.mockReset().mockResolvedValue({
      items: [
        {
          id: 'r1',
          target_type: 'post',
          target_id: 'p1',
          reason: 'spam',
          details: 'looks like an advert',
          excerpt: 'buy this now',
          status: 'open',
          created_at: new Date('2026-12-20T09:00:00Z').toISOString(),
          reviewed_at: null,
          resolution_note: null,
          reporter: { id: 'u9', username: 'mona', display_name: 'Mona', avatar_url: null },
          target_state: 'visible',
          target_text: 'buy this now',
        },
      ],
      total: 1,
      limit: 25,
      offset: 0,
    });
    summaryMock.mockReset().mockResolvedValue({ by_status: { open: 1 }, open_total: 1 });
    resolveMock.mockReset().mockResolvedValue({});
    contentMock.mockReset().mockResolvedValue({
      items: [
        {
          id: 'p1',
          kind: 'post',
          excerpt: 'a post that was removed',
          author_id: 'u1',
          author_username: 'nour',
          created_at: new Date('2026-12-20T09:00:00Z').toISOString(),
          removed: true,
          removed_at: new Date('2026-12-21T09:00:00Z').toISOString(),
          report_count: 2,
        },
        {
          id: 'c1',
          kind: 'comment',
          excerpt: 'a comment that is still here',
          author_id: 'u2',
          author_username: 'mona',
          created_at: new Date('2026-12-20T10:00:00Z').toISOString(),
          removed: false,
          removed_at: null,
          report_count: 0,
        },
      ],
      total: 2,
      limit: 25,
      offset: 0,
      has_more: false,
    });
    removeContentMock.mockReset().mockResolvedValue({ message: 'ok' });
    restoreContentMock.mockReset().mockResolvedValue({ message: 'ok' });
    trendMock.mockReset().mockResolvedValue([
      {
        id: 't1',
        target_type: 'hashtag',
        target_id: null,
        target_key: 'ramadan',
        weight: 40,
        reason: 'season',
        expires_at: new Date('2026-12-25T09:00:00Z').toISOString(),
        created_by: 'a1',
      },
    ]);
    setTrendMock.mockReset().mockResolvedValue({});
    clearTrendMock.mockReset().mockResolvedValue({ message: 'ok' });
    testEmailMock.mockReset().mockResolvedValue({
      ok: false,
      detail: '127.0.0.1:1 did not accept the message',
      error: 'ConnectionRefusedError: [Errno 111] Connection refused',
      source: 'dashboard',
    });
  });

  it('shows the real counts and the chart', async () => {
    wrap(<AdminOverview />);
    expect(await screen.findByText('128')).toBeInTheDocument(); // posts
    expect(screen.getByText('512')).toBeInTheDocument(); // messages
    expect(screen.getByText('977')).toBeInTheDocument(); // reactions
    expect(screen.getByText('3 / 10')).toBeInTheDocument(); // open reports / total
    expect(screen.getByRole('img', { name: /one series per day/i })).toBeInTheDocument();
  });

  it('switches the chart to the series the owner asks for', async () => {
    wrap(<AdminOverview />);
    const reactions = await screen.findByRole('button', { name: /reactions/i });
    fireEvent.click(reactions);
    expect(reactions).toHaveAttribute('aria-pressed', 'true');
    // The busiest reaction day in the fixture is 9, and the peak label follows the series.
    expect(screen.getByText(/busiest day/i)).toHaveTextContent('9');
  });

  it('shows the weights in force on the overview, and opens the trend tab', async () => {
    const openTrend = vi.fn();
    wrap(<AdminOverview onOpenTrend={openTrend} />);
    expect(await screen.findByText('#ramadan')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /manage trend/i }));
    expect(openTrend).toHaveBeenCalled();
  });

  it('sets a hashtag weight from the trend screen', async () => {
    wrap(<TrendPanel />);
    fireEvent.change(await screen.findByLabelText(/hashtag name/i), { target: { value: '#Eid' } });
    fireEvent.change(screen.getByLabelText(/why/i), { target: { value: 'holiday' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    await waitFor(() =>
      expect(setTrendMock).toHaveBeenCalledWith({
        target_type: 'hashtag',
        target_key: 'eid',
        target_id: null,
        weight: 30,
        reason: 'holiday',
        hours: 72,
      }),
    );
  });

  it('keeps a removed post on the list and says when it was removed', async () => {
    wrap(<ContentPanel />);
    expect(await screen.findByText('a post that was removed')).toBeInTheDocument();
    expect(screen.getByText(/removed from the product/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /put back/i })).toBeInTheDocument();
  });

  it('removes live content and puts removed content back', async () => {
    wrap(<ContentPanel />);
    await screen.findByText('a comment that is still here');
    fireEvent.click(screen.getByRole('button', { name: /^remove$/i }));
    await waitFor(() => expect(removeContentMock).toHaveBeenCalledWith('comment', 'c1'));
    fireEvent.click(screen.getByRole('button', { name: /put back/i }));
    await waitFor(() => expect(restoreContentMock).toHaveBeenCalledWith('post', 'p1'));
  });

  it('shows the queue and records the decision the owner makes', async () => {
    wrap(<ReportsPanel />);
    expect(await screen.findByText('spam')).toBeInTheDocument();
    expect(screen.getByText('looks like an advert')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /remove the content/i }));
    await waitFor(() => expect(resolveMock).toHaveBeenCalledWith('r1', { action: 'remove_content', note: null }));
  });

  it('dismisses a report as nothing worth acting on', async () => {
    wrap(<ReportsPanel />);
    await screen.findByText('spam');
    fireEvent.click(screen.getByRole('button', { name: /^dismiss$/i }));
    await waitFor(() => expect(resolveMock).toHaveBeenCalledWith('r1', { action: 'none', note: null }));
  });

  it('removes a weight before it expires', async () => {
    wrap(<TrendPanel />);
    fireEvent.click(await screen.findByRole('button', { name: /remove/i }));
    await waitFor(() => expect(clearTrendMock).toHaveBeenCalledWith('t1'));
  });

  it('lists moderation decisions with the moderator and the note', async () => {
    wrap(<ModerationHistory />);
    expect(await screen.findByText('remove_content')).toBeInTheDocument();
    expect(screen.getByText('hana')).toBeInTheDocument();
    expect(screen.getByText('spam')).toBeInTheDocument();
  });

  it('saves a changed setting', async () => {
    wrap(<PlatformSettings />);
    const toggle = await screen.findByRole('checkbox', { name: /registration open/i });
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() => expect(saveSettingsMock).toHaveBeenCalledWith({ registration_open: false }));
  });

  it('names the known platform settings in the interface language and leaves the rest to the server', async () => {
    settingsMock.mockResolvedValue({
      items: [
        {
          key: 'registration_open',
          kind: 'bool',
          label: 'Registration open',
          help: 'When off, new accounts cannot be created; existing accounts sign in normally.',
          value: true,
          min: null,
          max: null,
        },
        {
          key: 'a_setting_from_a_newer_server',
          kind: 'bool',
          label: 'Brand new switch',
          help: 'A setting this build has no translation for.',
          value: false,
          min: null,
          max: null,
        },
      ],
    });
    wrap(<PlatformSettings />, 'ar');
    expect(await screen.findByText('التسجيل مفتوح')).toBeInTheDocument();
    expect(screen.getByText('Brand new switch')).toBeInTheDocument();
    expect(screen.getByText('A setting this build has no translation for.')).toBeInTheDocument();
  });

  it('keeps a stored mail password out of the form and out of the save', async () => {
    wrap(<EmailSettings />);
    const password = (await screen.findByLabelText(/^password$/i)) as HTMLInputElement;
    expect(password.value).toBe('');
    expect(password.placeholder).toMatch(/stored/i);
    expect(screen.getByText(/sending through the settings on this page/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/sender name/i), { target: { value: 'Bsocial Team' } });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));

    await waitFor(() => expect(saveEmailSettingsMock).toHaveBeenCalledWith({ from_name: 'Bsocial Team' }));
  });

  it('shows why a test email failed', async () => {
    wrap(<EmailSettings />);
    fireEvent.click(await screen.findByRole('button', { name: /send test email/i }));
    await waitFor(() => expect(testEmailMock).toHaveBeenCalled());
    expect(await screen.findByText(/test email failed/i)).toBeInTheDocument();
    expect(screen.getByText(/connection refused/i)).toBeInTheDocument();
  });

  it('reports health and the email queue', async () => {
    wrap(<SystemPanel />);
    expect(await screen.findByText('abc123')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument(); // pending
    expect(screen.getByText('40')).toBeInTheDocument(); // sent
  });
});
