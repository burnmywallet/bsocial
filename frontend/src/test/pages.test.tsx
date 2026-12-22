import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { I18nProvider } from '@/i18n';
import { ToastProvider } from '@/components/ui/Toast';
import { PageDetailPage, PagesPage } from '@/features/pages/PagesPage';
import type { SocialPage } from '@/lib/types';

const listMock = vi.fn();
const bySlugMock = vi.fn();
const postsMock = vi.fn();
const followMock = vi.fn();
const analyticsMock = vi.fn();
const teamMock = vi.fn();
const createPostMock = vi.fn();
const updateMock = vi.fn();
const reelsMock = vi.fn();
const storiesMock = vi.fn();
const createReelMock = vi.fn();
const createStoryMock = vi.fn();
const uploadMock = vi.fn();

vi.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({ user: { id: 'me', username: 'me' }, status: 'authenticated' }),
}));

vi.mock('@/lib/api', () => ({
  ApiError: class ApiError extends Error {},
  api: {
    pages: {
      list: () => listMock(),
      bySlug: () => bySlugMock(),
      posts: () => postsMock(),
      follow: (...args: unknown[]) => followMock(...args),
      unfollow: (...args: unknown[]) => followMock(...args),
      analytics: () => analyticsMock(),
      team: () => teamMock(),
      createPost: (...args: unknown[]) => createPostMock(...args),
      update: (...args: unknown[]) => updateMock(...args),
      reels: () => reelsMock(),
      stories: () => storiesMock(),
      createReel: (...args: unknown[]) => createReelMock(...args),
      createStory: (...args: unknown[]) => createStoryMock(...args),
      create: () => Promise.resolve({}),
    },
    content: {
      comments: () => Promise.resolve({ items: [], next_cursor: null }),
      uploadAttachment: (...args: unknown[]) => uploadMock(...args),
    },
    savePost: () => Promise.resolve({ saved: true }),
  },
}));

const basePage: SocialPage = {
  id: 'pg1',
  slug: 'nile-roast',
  name: 'Nile Coffee Roasters',
  category: 'business',
  privacy: 'public',
  about: 'Small roastery in Alexandria.',
  website: null,
  location: 'Alexandria',
  accent: '#8b5cf6',
  created_at: new Date('2026-12-18T09:00:00Z').toISOString(),
  follower_count: 12,
  post_count: 1,
  my_role: null,
  is_following: false,
  can_manage: false,
  can_post: false,
  avatar: null,
  cover: null,
};

function wrap(path = '/pages/nile-roast') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/pages" element={<PagesPage />} />
              <Route path="/pages/:slug" element={<PageDetailPage />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
}

describe('pages', () => {
  beforeEach(() => {
    listMock.mockReset().mockResolvedValue({ items: [basePage], total: 1, limit: 20, offset: 0 });
    bySlugMock.mockReset().mockResolvedValue(basePage);
    postsMock.mockReset().mockResolvedValue({ items: [], next_cursor: null });
    followMock.mockReset().mockResolvedValue({ ...basePage, is_following: true, follower_count: 13 });
    analyticsMock.mockReset().mockResolvedValue({
      followers: 12,
      new_followers_7d: 3,
      posts: 1,
      reactions: 4,
      comments: 2,
      top_posts: [],
    });
    teamMock.mockReset().mockResolvedValue({ items: [], total: 0 });
    createPostMock.mockReset().mockResolvedValue({ items: [], next_cursor: null });
    updateMock.mockReset().mockResolvedValue({ ...basePage, privacy: 'followers' });
    reelsMock.mockReset().mockResolvedValue({ items: [], total: 0 });
    storiesMock.mockReset().mockResolvedValue({ items: [], total: 0 });
    createReelMock.mockReset().mockResolvedValue({ id: 'rl1' });
    createStoryMock.mockReset().mockResolvedValue({ id: 'st1' });
    uploadMock.mockReset().mockResolvedValue({
      id: 'm1',
      kind: 'attachment',
      mime_type: 'video/mp4',
      width: null,
      height: null,
      url: '/api/v1/media/m1',
      thumbnail_url: null,
    });
  });

  it('lists pages with their category and follower count', async () => {
    wrap('/pages');
    expect(await screen.findByText('Nile Coffee Roasters')).toBeInTheDocument();
    expect(screen.getByText(/12 followers/)).toBeInTheDocument();
  });

  it('offers follow to a visitor and never shows the team tools', async () => {
    wrap();
    const follow = await screen.findByRole('button', { name: /follow/i });
    fireEvent.click(follow);
    await waitFor(() => expect(followMock).toHaveBeenCalledWith('pg1'));
    expect(screen.queryByText(/analytics/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/page team/i)).not.toBeInTheDocument();
  });

  it('shows the analytics and the team to the page owner', async () => {
    bySlugMock.mockResolvedValue({ ...basePage, my_role: 'owner', can_manage: true, can_post: true });
    wrap();
    expect(await screen.findByText(/analytics/i)).toBeInTheDocument();
    expect(screen.getByText(/page team/i)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/write something as the page/i)).toBeInTheDocument();
    expect(await screen.findByText('New this week')).toBeInTheDocument();
  });

  it('offers the page the same three kinds, and publishes each as the page', async () => {
    bySlugMock.mockResolvedValue({ ...basePage, my_role: 'owner', can_manage: true, can_post: true });
    const user = userEvent.setup();
    wrap();

    const tabs = await screen.findAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Post', 'Story', 'Reel']);

    // A post goes to the page's own endpoint, with the page's audience.
    await user.type(screen.getByPlaceholderText(/write something as the page/i), 'Fresh beans');
    await user.click(screen.getByRole('button', { name: /^post$/i }));
    await waitFor(() =>
      expect(createPostMock).toHaveBeenCalledWith('pg1', {
        body: 'Fresh beans',
        media_ids: [],
        sticker_id: null,
      }),
    );

    // A story goes to the page too.
    await user.click(screen.getByRole('tab', { name: 'Story' }));
    await user.type(screen.getByPlaceholderText(/say something/i), 'We open at seven');
    await user.click(screen.getByRole('button', { name: /share story/i }));
    await waitFor(() =>
      expect(createStoryMock).toHaveBeenCalledWith('pg1', { body: 'We open at seven', media_id: null }),
    );

    // And a reel, once a video is chosen.
    await user.click(screen.getByRole('tab', { name: 'Reel' }));
    const file = new File(['video'], 'clip.mp4', { type: 'video/mp4' });
    fireEvent.change(screen.getByLabelText(/video/i), { target: { files: [file] } });
    await user.click(screen.getByRole('button', { name: /publish reel/i }));
    await waitFor(() => expect(createReelMock).toHaveBeenCalledWith('pg1', { media_id: 'm1', caption: null }));
  });

  it('lets the team choose the page audience and follows the server afterwards', async () => {
    bySlugMock.mockResolvedValue({ ...basePage, my_role: 'owner', can_manage: true, can_post: true });
    updateMock.mockResolvedValue({ ...basePage, privacy: 'followers' });
    const user = userEvent.setup();
    wrap();

    const control = await screen.findByLabelText(/who can see the page/i);
    await user.selectOptions(control, 'followers');
    await waitFor(() => expect(updateMock).toHaveBeenCalledWith('pg1', { privacy: 'followers' }));
  });

  it('shows the author the audience the server will actually use', async () => {
    bySlugMock.mockResolvedValue({ ...basePage, privacy: 'followers', my_role: 'owner', can_manage: true, can_post: true });
    wrap();

    // The composer chip and the owner's help text both say followers, not "Everyone".
    const chip = await screen.findByTitle(/only the page’s followers and team/i);
    expect(chip).toHaveTextContent('Followers');
    expect(screen.queryByTitle(/pages publish publicly/i)).not.toBeInTheDocument();
  });

  it('tells a stranger that a followers page shares with its followers', async () => {
    bySlugMock.mockResolvedValue({ ...basePage, privacy: 'followers' });
    wrap();
    expect(await screen.findByText(/shares with its followers/i)).toBeInTheDocument();
  });

  it('shows the page team its own stories and reels', async () => {
    bySlugMock.mockResolvedValue({ ...basePage, my_role: 'owner', can_manage: true, can_post: true });
    storiesMock.mockResolvedValue({
      items: [
        {
          id: 's1',
          body: 'We open at seven',
          background: null,
          media: null,
          created_at: new Date().toISOString(),
          expires_at: new Date().toISOString(),
          seen: false,
          view_count: 2,
          is_mine: true,
          source: { kind: 'page', name: 'Nile Coffee Roasters', slug: 'nile-roast' },
        },
      ],
      total: 1,
    });
    reelsMock.mockResolvedValue({
      items: [
        {
          id: 'r1',
          content_id: 'c1',
          caption: 'Beans at dawn',
          hashtags: [],
          media: null,
          visibility: 'public',
          created_at: new Date().toISOString(),
          source: { kind: 'page', name: 'Nile Coffee Roasters', slug: 'nile-roast' },
          author: { id: 'me', username: 'me', display_name: 'Me', avatar_url: null, is_following: false, follows_you: false, is_private: false },
          reaction_count: 3,
          comment_count: 1,
          share_count: 0,
          my_reaction: null,
          is_mine: true,
          can_edit: true,
          can_delete: true,
          repost_count: 0,
          reposted: false,
          deleted: false,
        },
      ],
      total: 1,
    });
    wrap();

    expect(await screen.findByText('Stories')).toBeInTheDocument();
    expect(await screen.findByText('Reels')).toBeInTheDocument();
    expect(screen.getByText('Beans at dawn')).toBeInTheDocument();
  });
});
