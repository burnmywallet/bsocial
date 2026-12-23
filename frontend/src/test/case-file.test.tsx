import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { I18nProvider } from '@/i18n';
import { CaseFilePage } from '@/features/moderation/CaseFilePage';

const caseFileMock = vi.fn();

vi.mock('@/lib/api', () => ({
  api: { moderation: { caseFile: (...args: unknown[]) => caseFileMock(...args) } },
}));

const file = {
  reference: 'BS-0A1B2C3D',
  generated_at: '2026-12-23T18:00:00+02:00',
  report: {
    id: 'r1',
    reason: 'spam' as const,
    details: 'It is an advert',
    excerpt: 'buy followers cheap',
    status: 'resolved' as const,
    created_at: '2026-12-23T17:00:00+02:00',
    reviewed_at: '2026-12-23T17:30:00+02:00',
    resolution_note: 'spam network',
  },
  target: { type: 'post' as const, id: 'p1', state: 'removed', text: 'buy followers cheap' },
  reporter: {
    username: 'amina_darwish',
    display_name: 'Amina Darwish',
    status: 'active' as const,
    created_at: '2026-01-02T10:00:00+02:00',
    suspended_until: null,
  },
  author: {
    username: 'hend_eldin',
    display_name: 'Hend Eldin',
    status: 'suspended' as const,
    created_at: '2026-02-02T10:00:00+02:00',
    suspended_until: '2026-12-28T10:00:00+02:00',
  },
  decisions: [{ action: 'remove_content', note: 'spam network', at: '2026-12-23T17:30:00+02:00', moderator: 'hend_eldin' }],
  history: [{ action: 'admin.user_suspended', note: 'third warning', at: '2026-12-20T09:00:00+02:00', moderator: 'hend_eldin' }],
  timeline: [
    { step: 'filed', at: '2026-12-23T17:00:00+02:00', by: 'amina_darwish' },
    { step: 'decided', at: '2026-12-23T17:30:00+02:00', by: 'hend_eldin' },
  ],
};

function wrap(lang: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider initialLanguage={lang}>
        <MemoryRouter initialEntries={['/moderation/r1/case-file']}>
          <Routes>
            <Route path="/moderation/:id/case-file" element={<CaseFilePage />} />
          </Routes>
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>,
  );
}

describe('the printed case file', () => {
  beforeEach(() => caseFileMock.mockReset().mockResolvedValue(file));

  it('lays out the report, both people and the trail behind it', async () => {
    wrap();
    expect(await screen.findByText('BS-0A1B2C3D')).toBeInTheDocument();
    expect(screen.getByText(/buy followers cheap/)).toBeInTheDocument();
    expect(screen.getByText('Amina Darwish')).toBeInTheDocument();
    expect(screen.getByText('Hend Eldin')).toBeInTheDocument();
    expect(screen.getByText('Report filed')).toBeInTheDocument();
    expect(screen.getByText('Decision made')).toBeInTheDocument();
    expect(screen.getByText('Content removed')).toBeInTheDocument();
    expect(screen.getByText('third warning')).toBeInTheDocument();
    // the file is built from the report it was asked for
    expect(caseFileMock).toHaveBeenCalledWith('r1');
  });

  it('carries the reference in the footer so a printed sheet can be traced back', async () => {
    wrap();
    expect(await screen.findByText(/Bsocial · BS-0A1B2C3D · moderation case file/)).toBeInTheDocument();
  });

  it('reads right to left in Arabic', async () => {
    wrap('ar');
    const sheet = await screen.findByRole('article');
    expect(sheet).toHaveAttribute('dir', 'rtl');
    expect(screen.getByText('ملف حالة في المراجعة')).toBeInTheDocument();
    expect(screen.getByText('الحساب اتوقف')).toBeInTheDocument();
  });
});
