import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '@/i18n';
import { ToastProvider } from '@/components/ui/Toast';
import { PostCard } from '@/features/feed/PostCard';
import { Composer } from '@/features/feed/Composer';
import type { Post } from '@/lib/types';

const reactMock = vi.fn();
const unreactMock = vi.fn();
const createMock = vi.fn();

vi.mock('@/lib/api', () => ({
  api: {
    content: {
      react: (...args: unknown[]) => reactMock(...args),
      unreact: (...args: unknown[]) => unreactMock(...args),
      create: (...args: unknown[]) => createMock(...args),
      comments: () => Promise.resolve({ items: [], next_cursor: null }),
    },
  },
}));

const post: Post = {
  id: 'p1',
  body: 'First post from the test suite',
  background: null,
  link_url: null,
  location: null,
  visibility: 'public',
  created_at: new Date('2026-12-18T10:00:00Z').toISOString(),
  edited_at: null,
  source: null,
  author: {
    id: 'u1',
    username: 'nadia',
    display_name: 'Nadia Hassan',
    avatar_url: null,
    is_following: false,
    follows_you: false,
    is_private: false,
  },
  media: [],
  sticker: null,
  reaction_count: 0,
  reaction_counts: {},
  comment_count: 0,
  my_reaction: null,
  saved: false,
  can_edit: true,
  can_delete: true,
};

function wrap(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider>
        <ToastProvider>
          <MemoryRouter>{node}</MemoryRouter>
        </ToastProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
}

describe('post card', () => {
  beforeEach(() => {
    reactMock.mockReset();
    unreactMock.mockReset();
    createMock.mockReset();
  });

  it('shows the body, author and visibility', () => {
    wrap(<PostCard post={post} avatarUrl={null} displayName="Test Person" onRemoved={() => undefined} />);
    expect(screen.getByText('First post from the test suite')).toBeInTheDocument();
    expect(screen.getByText('Nadia Hassan')).toBeInTheDocument();
    expect(screen.getByText('Everyone')).toBeInTheDocument();
  });

  it('picks a reaction kind and shows the per-kind tally', async () => {
    reactMock.mockResolvedValue({ reaction_count: 1, my_reaction: 'love', reaction_counts: { love: 1 } });
    const user = userEvent.setup();
    wrap(<PostCard post={post} avatarUrl={null} displayName="Test Person" onRemoved={() => undefined} />);
    await user.click(screen.getByRole('button', { name: /^react$/i }));
    const picker = screen.getByRole('group', { name: /choose a reaction/i });
    await user.click(within(picker).getByRole('button', { name: /love/i }));
    await waitFor(() => expect(reactMock).toHaveBeenCalledWith('p1', 'love'));
    await waitFor(() => expect(screen.getByRole('button', { name: /^love$/i })).toBeInTheDocument());
  });

  it('moves focus into the picker and closes it on Escape', async () => {
    const user = userEvent.setup();
    wrap(<PostCard post={post} avatarUrl={null} displayName="Test Person" onRemoved={() => undefined} />);
    const trigger = screen.getByRole('button', { name: /^react$/i });
    await user.click(trigger);
    const picker = screen.getByRole('group', { name: /choose a reaction/i });
    expect(within(picker).getByRole('button', { name: /^like$/i })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('group', { name: /choose a reaction/i })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('closes the picker on a click outside it', async () => {
    const user = userEvent.setup();
    wrap(<PostCard post={post} avatarUrl={null} displayName="Test Person" onRemoved={() => undefined} />);
    await user.click(screen.getByRole('button', { name: /^react$/i }));
    expect(screen.getByRole('group', { name: /choose a reaction/i })).toBeInTheDocument();
    await user.click(screen.getByText('First post from the test suite'));
    expect(screen.queryByRole('group', { name: /choose a reaction/i })).not.toBeInTheDocument();
  });

  it('gives every picker option a 44px touch target', async () => {
    const user = userEvent.setup();
    wrap(<PostCard post={post} avatarUrl={null} displayName="Test Person" onRemoved={() => undefined} />);
    await user.click(screen.getByRole('button', { name: /^react$/i }));
    const options = within(screen.getByRole('group', { name: /choose a reaction/i })).getAllByRole('button');
    expect(options).toHaveLength(6);
    for (const option of options) {
      expect(option.className).toContain('h-11');
      expect(option.className).toContain('w-11');
    }
  });

  it('takes the reaction back when the same kind is picked again', async () => {
    const reacted: Post = { ...post, my_reaction: 'like', reaction_count: 1, reaction_counts: { like: 1 } };
    unreactMock.mockResolvedValue({ reaction_count: 0, my_reaction: null, reaction_counts: {} });
    const user = userEvent.setup();
    wrap(<PostCard post={reacted} avatarUrl={null} displayName="Test Person" onRemoved={() => undefined} />);
    expect(screen.getAllByText('1').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: /^like$/i }));
    const picker = screen.getByRole('group', { name: /choose a reaction/i });
    await user.click(within(picker).getByRole('button', { name: /^like$/i }));
    await waitFor(() => expect(unreactMock).toHaveBeenCalledWith('p1'));
  });

  it('keeps the composer submit disabled until there is text', async () => {
    const user = userEvent.setup();
    wrap(<Composer avatarUrl={null} displayName="Test Person" onCreated={() => undefined} />);
    const submit = screen.getByRole('button', { name: /^post$/i });
    expect(submit).toBeDisabled();
    await user.type(screen.getByLabelText(/what's on your mind/i), 'Hello feed');
    expect(submit).toBeEnabled();
    await user.click(submit);
    await waitFor(() => expect(createMock).toHaveBeenCalledWith({ body: 'Hello feed', visibility: 'public', media_ids: [], sticker_id: null }));
  });
});
