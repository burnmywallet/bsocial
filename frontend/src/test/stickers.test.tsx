import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '@/i18n';
import { ToastProvider } from '@/components/ui/Toast';
import { PostCard } from '@/features/feed/PostCard';
import { Composer } from '@/features/feed/Composer';
import type { Post, Sticker } from '@/lib/types';

const listMock = vi.fn();
const createMock = vi.fn();
const uploadMock = vi.fn();

const sticker: Sticker = {
  id: '1f44d',
  name: 'thumbs up',
  group: 'People & Body',
  url: '/stickers/fluent-color/v1/1f44d.svg',
};

vi.mock('@/lib/api', () => ({
  api: {
    stickers: { list: () => listMock() },
    content: {
      create: (...args: unknown[]) => createMock(...args),
      uploadAttachment: (...args: unknown[]) => uploadMock(...args),
      comments: () => Promise.resolve({ items: [], next_cursor: null }),
      react: () => Promise.resolve({ reaction_count: 0, my_reaction: null, reaction_counts: {} }),
      unreact: () => Promise.resolve({ reaction_count: 0, my_reaction: null, reaction_counts: {} }),
    },
  },
}));

const post: Post = {
  id: 'p1',
  body: '',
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
  sticker,
  reaction_count: 0,
  reaction_counts: {},
  comment_count: 0,
  my_reaction: null,
  saved: false,
  can_edit: true,
  can_delete: true,
  repost_count: 0,
  reposted: false,
  deleted: false,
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

// The real catalogue, so the picker is tested against what actually ships.
const catalogue = JSON.parse(
  readFileSync(path.resolve(__dirname, '../../../backend/app/data/stickers.json'), 'utf8'),
) as { set: string; licence: string; source: string; items: Sticker[] };

describe('stickers', () => {
  beforeEach(() => {
    listMock.mockReset();
    createMock.mockReset();
    uploadMock.mockReset();
    listMock.mockResolvedValue({
      set: 'fluent-color/v1',
      licence: 'MIT',
      source: 'Microsoft Fluent Emoji',
      items: [sticker],
    });
  });

  it('renders a sticker at a fixed size, outside the media grid', () => {
    wrap(<PostCard post={post} avatarUrl={null} displayName="Nadia Hassan" onRemoved={() => undefined} />);
    const image = screen.getByRole('img', { name: 'thumbs up' });
    expect(image).toHaveAttribute('src', sticker.url);
    expect(image.className).toContain('h-24');
    expect(image.className).toContain('w-24');
    expect(image.className).toContain('object-contain');
    expect(image.className).not.toContain('object-cover');
  });

  it('sends a sticker and no attachments from the composer', async () => {
    createMock.mockResolvedValue({ ...post, id: 'p2' });
    const user = userEvent.setup();
    wrap(<Composer avatarUrl={null} displayName="Nadia Hassan" onCreated={() => undefined} />);

    await user.click(screen.getByRole('button', { name: /stickers/i }));
    const picker = await screen.findByRole('group', { name: /choose a sticker/i });
    await user.click(within(picker).getByRole('button', { name: 'thumbs up' }));
    await user.click(screen.getByRole('button', { name: /^post$/i }));

    await waitFor(() =>
      expect(createMock).toHaveBeenCalledWith({ body: '', visibility: 'public', media_ids: [], sticker_id: '1f44d' }),
    );
  });

  it('renders every sticker in the real catalogue', async () => {
    listMock.mockResolvedValue(catalogue);
    const user = userEvent.setup();
    wrap(<Composer avatarUrl={null} displayName="Nadia Hassan" onCreated={() => undefined} />);
    await user.click(screen.getByRole('button', { name: /stickers/i }));
    const picker = await screen.findByRole('group', { name: /choose a sticker/i });
    const groups = new Set(catalogue.items.map((item) => item.group));
    expect(catalogue.items).toHaveLength(120);
    await waitFor(() => expect(within(picker).getAllByRole('button')).toHaveLength(120));
    expect(within(picker).getAllByRole('heading')).toHaveLength(groups.size);
  });

  it('closes the picker on Escape and returns focus to the trigger', async () => {
    const user = userEvent.setup();
    wrap(<Composer avatarUrl={null} displayName="Nadia Hassan" onCreated={() => undefined} />);
    const trigger = screen.getByRole('button', { name: /stickers/i });
    await user.click(trigger);
    const picker = await screen.findByRole('group', { name: /choose a sticker/i });
    expect(within(picker).getByRole('button', { name: 'thumbs up' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('group', { name: /choose a sticker/i })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});
