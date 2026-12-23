import { describe, expect, it } from 'vitest';
import {
  aspectRatio,
  canDeleteComment,
  canDeletePost,
  canEditPost,
  canModerate,
  followState,
  isEdited,
  isStickerOnly,
  isUndo,
  isVideo,
  notificationHref,
  parseComment,
  parseFeedPage,
  parseNotification,
  parsePost,
  totalReactions,
  usedReactions,
} from '@/models';

const author = { id: 'u1', username: 'nour', display_name: 'Nour', avatar_url: null };
const rawPost = {
  id: 'p1',
  body: 'Hello',
  created_at: '2026-01-01T10:00:00Z',
  author,
  media: [],
  can_edit: true,
  can_delete: false,
};

describe('post', () => {
  it('fills the parts a post may leave out', () => {
    const post = parsePost(rawPost);
    expect(post.visibility).toBe('public');
    expect(post.edited_at).toBeNull();
    expect(post.reaction_counts).toEqual({});
    expect(post.comment_count).toBe(0);
    expect(post.saved).toBe(false);
    // The repost fields came in with a later branch: a post read without them is a post
    // nobody carried, which is the ordinary case.
    expect(post.repost_count).toBe(0);
    expect(post.reposted).toBe(false);
    expect(post.reposted_by).toBeNull();
    expect(post.deleted).toBe(false);
  });

  it('keeps the repost fields a carried post arrives with', () => {
    const carried = parsePost({
      ...rawPost,
      repost_count: 3,
      reposted: true,
      reposted_by: author,
      reposted_at: '2026-01-03T10:00:00Z',
    });
    expect(carried.repost_count).toBe(3);
    expect(carried.reposted).toBe(true);
    expect(carried.reposted_by?.username).toBe('nour');
    expect(carried.reposted_at).toBe('2026-01-03T10:00:00Z');
  });

  it('refuses a post with no id, because nothing can address it', () => {
    expect(() => parsePost({ ...rawPost, id: '' })).toThrowError(/id is missing/);
  });

  it('reads a whole feed page, and defaults the scope', () => {
    const page = parseFeedPage({ items: [rawPost, { ...rawPost, id: 'p2' }], next_cursor: null });
    expect(page.items.map((post) => post.id)).toEqual(['p1', 'p2']);
    expect(page.scope).toBe('all');
  });

  it('knows an edited post and a sticker-only post', () => {
    expect(isEdited({ edited_at: '2026-01-02T00:00:00Z' })).toBe(true);
    expect(isEdited({ edited_at: null })).toBe(false);
    expect(isStickerOnly({ body: '   ', sticker: { id: '1' } as never })).toBe(true);
    expect(isStickerOnly({ body: 'hi', sticker: null })).toBe(false);
  });
});

describe('permissions', () => {
  it('repeats what the server decided instead of deciding again', () => {
    const post = parsePost(rawPost);
    expect(canEditPost(post)).toBe(true);
    expect(canDeletePost(post)).toBe(false);
  });

  it('keeps moderation to the roles the API accepts', () => {
    expect(canModerate({ id: 'u1', role: 'admin' })).toBe(true);
    expect(canModerate({ id: 'u1', role: 'super_admin' })).toBe(true);
    expect(canModerate({ id: 'u1', role: 'moderator' })).toBe(true);
    expect(canModerate({ id: 'u1', role: 'user' })).toBe(false);
    expect(canModerate(null)).toBe(false);
  });
});

describe('comment', () => {
  it('reads a comment and its permissions', () => {
    const comment = parseComment({
      id: 'c1',
      content_id: 'p1',
      body: 'Nice',
      created_at: '2026-01-01T10:00:00Z',
      author,
      can_delete: true,
    });
    expect(comment.parent_id).toBeNull();
    expect(canDeleteComment(comment)).toBe(true);
  });
});

describe('reaction', () => {
  it('counts and orders the kinds people picked', () => {
    const counts = { like: 2, love: 5, haha: 0 };
    expect(totalReactions(counts)).toBe(7);
    expect(usedReactions(counts)).toEqual([
      { kind: 'love', count: 5 },
      { kind: 'like', count: 2 },
    ]);
  });

  it('treats the same kind again as an undo', () => {
    expect(isUndo('love', 'love')).toBe(true);
    expect(isUndo('love', 'like')).toBe(false);
  });
});

describe('media', () => {
  it('tells a video from a picture by its type', () => {
    expect(isVideo({ mime_type: 'video/mp4' })).toBe(true);
    expect(isVideo({ mime_type: 'image/png' })).toBe(false);
    expect(aspectRatio({ width: 800, height: 600 })).toBe('800 / 600');
    expect(aspectRatio({ width: null, height: null })).toBeUndefined();
  });
});

describe('follow and notifications', () => {
  it('names the follow state the button should show', () => {
    expect(followState({ id: 'u1', is_following: false, follows_you: false }, 'u1')).toBe('self');
    expect(followState({ id: 'u2', is_following: true, follows_you: false }, 'u1')).toBe('following');
    expect(followState({ id: 'u2', is_following: false, follows_you: true }, 'u1')).toBe('follows_you');
    expect(followState({ id: 'u2', is_following: false, follows_you: false }, 'u1')).toBe('none');
  });

  it('sends a notification to the thing it is about', () => {
    const notification = parseNotification({
      id: 'n1',
      type: 'reaction',
      target_type: 'post',
      target_id: 'p1',
      created_at: '2026-01-01T10:00:00Z',
    });
    expect(notification.actor).toBeNull();
    expect(notificationHref(notification)).toBe('/p/p1');
    expect(notificationHref({ ...notification, target_type: 'sticker' })).toBeNull();
  });
});
