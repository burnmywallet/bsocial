import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '@/i18n';
import { ToastProvider } from '@/components/ui/Toast';
import { ReportDialog } from '@/features/moderation/ReportDialog';
import { ModerationPage } from '@/features/moderation/ModerationPage';

const createMock = vi.fn();
const queueMock = vi.fn();
const summaryMock = vi.fn();
const resolveMock = vi.fn();
const reviewMock = vi.fn();

vi.mock('@/lib/api', () => ({
  ApiError: class ApiError extends Error {},
  api: {
    reports: { create: (...args: unknown[]) => createMock(...args) },
    moderation: {
      queue: () => queueMock(),
      summary: () => summaryMock(),
      review: (...args: unknown[]) => reviewMock(...args),
      resolve: (...args: unknown[]) => resolveMock(...args),
    },
  },
}));

function wrap(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider>
        <MemoryRouter>
          <ToastProvider>{node}</ToastProvider>
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>,
  );
}

const report = {
  id: 'r1',
  target_type: 'post' as const,
  target_id: 'p1',
  reason: 'spam' as const,
  details: 'It is an advert',
  excerpt: 'buy followers cheap',
  status: 'open' as const,
  created_at: new Date('2026-12-19T09:00:00Z').toISOString(),
  reviewed_at: null,
  resolution_note: null,
  reporter: {
    id: 'u1',
    username: 'karim',
    display_name: 'Karim Sabry',
    avatar_url: null,
    is_following: false,
    follows_you: false,
    is_private: false,
  },
  target_state: 'visible' as const,
  target_text: 'buy followers cheap',
};

describe('reporting', () => {
  beforeEach(() => {
    createMock.mockReset().mockResolvedValue(report);
    queueMock.mockReset().mockResolvedValue({ items: [report], total: 1, limit: 20, offset: 0 });
    summaryMock.mockReset().mockResolvedValue({ by_status: { open: 1 }, open_total: 1 });
    resolveMock.mockReset().mockResolvedValue({ ...report, status: 'resolved' });
    reviewMock.mockReset().mockResolvedValue({ ...report, status: 'reviewing' });
  });

  it('files a report with the chosen reason', async () => {
    wrap(<ReportDialog targetType="post" targetId="p1" label="Karim" />);
    fireEvent.click(screen.getByRole('button', { name: /report karim/i }));
    fireEvent.change(screen.getByLabelText(/reason/i), { target: { value: 'harassment' } });
    fireEvent.change(screen.getByLabelText(/anything else/i), { target: { value: 'keeps replying' } });
    fireEvent.click(screen.getByRole('button', { name: /send report/i }));
    await waitFor(() =>
      expect(createMock).toHaveBeenCalledWith({
        target_type: 'post',
        target_id: 'p1',
        reason: 'harassment',
        details: 'keeps replying',
      }),
    );
  });

  it('shows the queue and removes the content on a moderator decision', async () => {
    wrap(<ModerationPage />);
    expect(await screen.findByText(/buy followers cheap/)).toBeInTheDocument();
    expect(screen.getByText(/Karim Sabry/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /remove content/i }));
    await waitFor(() => expect(resolveMock).toHaveBeenCalledWith('r1', { action: 'remove_content', note: null }));
  });
});
