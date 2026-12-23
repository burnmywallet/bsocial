import type {
  Preferences,
  Activity,
  AdminAnalytics,
  AdminEmailSettings,
  AdminHealth,
  AdminJobs,
  AdminOverview,
  AdminStats,
  ModerationAction,
  PlatformSettingItem,
  AdminUser,
  AdminUserDetail,
  AdminContainerPage,
  AdminTitles,
  AdminContentPage,
  AuditLog,
  TrendSignal,
  TrendSignalInput,
  AuthResponse,
  EmailSettingsInput,
  EmailTestResult,
  CaseFile,
  Comment,
  CommentPage,
  ConversationOut,
  ConversationPage,
  FeedPage,
  FollowRequest,
  Group,
  GroupInvite,
  GroupJoinRequest,
  InviteCard,
  GroupMemberPage,
  GroupPage,
  FriendRequest,
  FriendRequests,
  LoginEvent,
  AppNotification,
  Me,
  Media,
  MessageOut,
  MessagePage,
  NotificationPage,
  NotificationPreference,
  NotificationType,
  Page,
  PageAnalytics,
  PageCategory,
  PageListPage,
  PageMember,
  Report,
  ReportPage,
  ReportReason,
  ReportStatus,
  ReportTarget,
  SocialPage,
  Post,
  ReactionKind,
  ReactionSummary,
  StickerCatalogue,
  GroupRole,
  GroupPrivacy,
  Reel,
  ReelPage,
  SearchResults,
  SearchSection,
  PublicUser,
  Session,
  Story,
  StoryTrayItem,
  StoryViewer,
  Settings,
  UserCard,
  Visibility,
} from './types';

import { ApiError, apiRoot, getAccessToken, request, setAccessToken, setRefreshHandler } from '@/core';
import { parseCommentPage, parseFeedPage, parsePost } from '@/models';

// The client itself - the base URL, the token, one renewal on a 401, the deadline, and the
// error shape - lives in `@/core`. This module is only the list of endpoints, so a screen
// says what it wants and never how to talk to the server. These four exports stay here
// because they are part of this module's surface for the session provider.
export { ApiError, getAccessToken, setAccessToken, setRefreshHandler };

// Refresh tokens rotate and are single-use: two concurrent refreshes would make the
// second one look like a replayed token and revoke the session. Deduplicate them.
let refreshInFlight: Promise<{ access_token: string; expires_in: number }> | null = null;

const rawRequest = request;

export const api = {
  config: () => rawRequest<{ post_media_limit: number }>('/config', { auth: false }),
  stickers: {
    list: () => rawRequest<StickerCatalogue>('/stickers'),
  },

  legal: {
    index: (language: string) => rawRequest<{ kind: string; version: string; title: string; requires_acceptance: boolean }[]>(
      `/legal?language=${language}`,
    ),
    read: (kind: string, language: string) =>
      rawRequest<{
        kind: string;
        version: string;
        title: string;
        body: string;
        published_at: string;
        requires_acceptance: boolean;
      }>(`/legal/${kind}?language=${language}`),
    mine: () =>
      rawRequest<{
        accepted: Record<string, string>;
        pending: { kind: string; version: string; title: string; requires_acceptance: boolean }[];
      }>('/me/legal'),
    accept: (kind: string, version: string) =>
      rawRequest<{ kind: string; version: string; accepted_at: string }>(`/legal/${kind}/accept`, {
        method: 'POST',
        body: { version },
      }),
    acceptAll: () => rawRequest<{ message: string }>('/legal/accept-all', { method: 'POST' }),
  },
  facebook: {
    status: () => rawRequest<{ configured: boolean }>('/auth/facebook/status'),
    start: (redirectTo?: string) =>
      rawRequest<{ authorize_url: string; state: string }>(
        `/auth/facebook/start${redirectTo ? `?redirect_to=${encodeURIComponent(redirectTo)}` : ''}`,
      ),
    callback: (input: { code: string; state: string }) =>
      rawRequest<{ access_token: string; expires_in: number; user: Me }>('/auth/facebook/callback', {
        method: 'POST',
        body: input,
      }),
    linked: () => rawRequest<{ provider: string; email: string | null; linked_at: string }[]>('/me/linked-accounts'),
    unlink: () =>
      rawRequest<{ message: string }>('/me/linked-accounts/facebook', { method: 'DELETE' }),
  },
  auth: {
    register: (input: { email: string; username: string; display_name: string; password: string }) =>
      rawRequest<AuthResponse>('/auth/register', { method: 'POST', body: input, auth: false }),
    login: (input: { email: string; password: string; totp_code?: string }) =>
      rawRequest<AuthResponse>('/auth/login', { method: 'POST', body: input, auth: false }),
    refresh: () => {
      if (!refreshInFlight) {
        refreshInFlight = rawRequest<{ access_token: string; expires_in: number }>('/auth/refresh', {
          method: 'POST',
          body: {},
          auth: false,
          retry: false,
          // The refresh token travels in an httpOnly cookie; the server requires this
          // header so a cross-site form post cannot rotate a session.
          headers: { 'x-csrf': '1' },
        }).finally(() => {
          refreshInFlight = null;
        });
      }
      return refreshInFlight;
    },
    // Prove the password again before an action staff cannot take back. The client sends
    // the token that comes back in the `x-reauth-token` header by itself.
    reauth: (input: { password: string; totp_code?: string | null }) =>
      rawRequest<{ reauth_token: string; expires_in: number }>('/auth/reauth', {
        method: 'POST',
        body: input,
        retry: false,
      }),
    logout: () => rawRequest<{ message: string }>('/auth/logout', { method: 'POST' }),
    logoutAll: () => rawRequest<{ message: string }>('/auth/logout-all', { method: 'POST' }),
    sessions: () => rawRequest<Session[]>('/auth/sessions'),
    revokeSession: (id: string) => rawRequest<{ message: string }>(`/auth/sessions/${id}`, { method: 'DELETE' }),
    loginHistory: () => rawRequest<LoginEvent[]>('/auth/login-history'),
    verifyEmail: (token: string) =>
      rawRequest<{ message: string }>('/auth/email/verify', { method: 'POST', body: { token }, auth: false }),
    requestVerification: () => rawRequest<{ message: string }>('/auth/email/verify-request', { method: 'POST' }),
    forgotPassword: (email: string) =>
      rawRequest<{ message: string }>('/auth/password/forgot', { method: 'POST', body: { email }, auth: false }),
    resetPassword: (token: string, new_password: string) =>
      rawRequest<{ message: string }>('/auth/password/reset', {
        method: 'POST',
        body: { token, new_password },
        auth: false,
      }),
    setPassword: (new_password: string) =>
      rawRequest<{ message: string }>('/auth/password/set', { method: 'POST', body: { new_password } }),
    changePassword: (current_password: string, new_password: string) =>
      rawRequest<{ message: string }>('/auth/password/change', {
        method: 'POST',
        body: { current_password, new_password },
      }),
    setupTwoFactor: () => rawRequest<{ secret: string; otpauth_url: string }>('/auth/2fa/setup', { method: 'POST' }),
    enableTwoFactor: (code: string) =>
      rawRequest<{ codes: string[] }>('/auth/2fa/enable', { method: 'POST', body: { code } }),
    disableTwoFactor: (password: string, code?: string) =>
      rawRequest<{ message: string }>('/auth/2fa/disable', { method: 'POST', body: { password, code } }),
    backupCodes: () => rawRequest<{ codes: string[] }>('/auth/2fa/backup-codes', { method: 'POST' }),
  },
  me: {
    get: () => rawRequest<Me>('/me'),
    updateProfile: (input: Record<string, unknown>) => rawRequest<Me>('/me/profile', { method: 'PATCH', body: input }),
    updateSettings: (input: Record<string, unknown>) =>
      rawRequest<Settings>('/me/settings', { method: 'PATCH', body: input }),
    /**
     * Appearance preferences. They live on the account, so one device's choice
     * follows the person to the next one. The endpoint returns the same settings
     * shape as `/me/settings`, which keeps the two in step while the backend moves
     * appearance fields onto their own route.
     */
    preferences: () => rawRequest<Preferences>('/me/preferences'),
    updatePreferences: (input: Partial<Preferences>) =>
      rawRequest<Preferences>('/me/preferences', { method: 'PATCH', body: input }),
    uploadAvatar: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return rawRequest<Me>('/me/avatar', { method: 'POST', formData: form });
    },
    deleteAvatar: () => rawRequest<Me>('/me/avatar', { method: 'DELETE' }),
    uploadCover: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return rawRequest<Me>('/me/cover', { method: 'POST', formData: form });
    },
    deleteCover: () => rawRequest<Me>('/me/cover', { method: 'DELETE' }),
    followRequests: () => rawRequest<FollowRequest[]>('/me/follow-requests'),
    acceptRequest: (id: string) =>
      rawRequest<{ message: string }>(`/me/follow-requests/${id}/accept`, { method: 'POST' }),
    declineRequest: (id: string) =>
      rawRequest<{ message: string }>(`/me/follow-requests/${id}/decline`, { method: 'POST' }),
    blocks: () => rawRequest<UserCard[]>('/me/blocks'),
    deactivate: (password: string) =>
      rawRequest<{ message: string }>('/me/deactivate', { method: 'POST', body: { password } }),
    deleteAccount: (password: string, confirm: string) =>
      rawRequest<{ message: string }>('/me', { method: 'DELETE', body: { password, confirm } }),
    exportUrl: () => `${apiRoot}/me/export`,
    exportData: () => rawRequest<Record<string, unknown>>('/me/export'),
  },
  users: {
    list: (params: { q?: string; limit?: number; offset?: number } = {}) => {
      const search = new URLSearchParams();
      if (params.q) search.set('q', params.q);
      if (params.limit) search.set('limit', String(params.limit));
      if (params.offset) search.set('offset', String(params.offset));
      const query = search.toString();
      return rawRequest<Page<UserCard>>(`/users${query ? `?${query}` : ''}`);
    },
    get: (username: string) => rawRequest<PublicUser>(`/users/${username}`),
    activity: (username: string) => rawRequest<Activity>(`/users/${username}/activity`),
    followers: (username: string, limit = 20, offset = 0) =>
      rawRequest<Page<UserCard>>(`/users/${username}/followers?limit=${limit}&offset=${offset}`),
    following: (username: string, limit = 20, offset = 0) =>
      rawRequest<Page<UserCard>>(`/users/${username}/following?limit=${limit}&offset=${offset}`),
    follow: (username: string) => rawRequest<{ message: string }>(`/users/${username}/follow`, { method: 'POST' }),
    unfollow: (username: string) => rawRequest<{ message: string }>(`/users/${username}/follow`, { method: 'DELETE' }),
    block: (username: string) => rawRequest<{ message: string }>(`/users/${username}/block`, { method: 'POST' }),
    unblock: (username: string) => rawRequest<{ message: string }>(`/users/${username}/block`, { method: 'DELETE' }),
  },
  content: {
    feed: (params: { scope?: 'following' | 'discover'; cursor?: string | null; limit?: number } = {}) => {
      const search = new URLSearchParams();
      if (params.scope) search.set('scope', params.scope);
      if (params.cursor) search.set('cursor', params.cursor);
      if (params.limit) search.set('limit', String(params.limit));
      return rawRequest<unknown>(`/feed?${search.toString()}`).then(parseFeedPage);
    },
    saved: (limit = 20) => rawRequest<unknown>(`/feed/saved?limit=${limit}`).then(parseFeedPage),
    post: (id: string) => rawRequest<unknown>(`/posts/${id}`).then(parsePost),
    create: (input: {
      body: string;
      visibility?: Visibility;
      background?: string | null;
      link_url?: string | null;
      location?: string | null;
      media_ids?: string[];
      sticker_id?: string | null;
    }) => rawRequest<Post>('/posts', { method: 'POST', body: input }),
    get: (id: string) => rawRequest<unknown>(`/posts/${id}`).then(parsePost),
    update: (id: string, input: { body?: string; visibility?: Visibility }) =>
      rawRequest<Post>(`/posts/${id}`, { method: 'PATCH', body: input }),
    remove: (id: string) => rawRequest<{ message: string }>(`/posts/${id}`, { method: 'DELETE' }),
    byAuthor: (username: string, limit = 20) =>
      rawRequest<FeedPage>(`/users/${username}/posts?limit=${limit}`),
    react: (id: string, kind: ReactionKind) =>
      rawRequest<ReactionSummary>(`/posts/${id}/reaction`, { method: 'PUT', body: { kind } }),
    unreact: (id: string) => rawRequest<ReactionSummary>(`/posts/${id}/reaction`, { method: 'DELETE' }),
    comments: (id: string, params: { cursor?: string | null; limit?: number } = {}) => {
      const search = new URLSearchParams();
      if (params.cursor) search.set('cursor', params.cursor);
      if (params.limit) search.set('limit', String(params.limit));
      return rawRequest<unknown>(`/posts/${id}/comments?${search.toString()}`).then(parseCommentPage);
    },
    addComment: (id: string, body: string, parentId?: string | null) =>
      rawRequest<Comment>(`/posts/${id}/comments`, {
        method: 'POST',
        body: { body, parent_id: parentId ?? null },
      }),
    updateComment: (commentId: string, body: string) =>
      rawRequest<Comment>(`/comments/${commentId}`, { method: 'PATCH', body: { body } }),
    removeComment: (commentId: string) =>
      rawRequest<{ message: string }>(`/comments/${commentId}`, { method: 'DELETE' }),
    reactToComment: (commentId: string, kind: ReactionKind) =>
      rawRequest<ReactionSummary>(`/comments/${commentId}/reaction`, { method: 'PUT', body: { kind } }),
    unreactToComment: (commentId: string) =>
      rawRequest<ReactionSummary>(`/comments/${commentId}/reaction`, { method: 'DELETE' }),
    uploadAttachment: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return rawRequest<Media>('/media/attachments', { method: 'POST', formData: form });
    },
    deleteAttachment: (id: string) =>
      rawRequest<{ message: string }>(`/media/attachments/${id}`, { method: 'DELETE' }),
    repost: (id: string) => rawRequest<Post>(`/posts/${id}/repost`, { method: 'POST' }),
    unrepost: (id: string) => rawRequest<Post>(`/posts/${id}/repost`, { method: 'DELETE' }),
    save: (id: string) => rawRequest<{ message: string }>(`/posts/${id}/save`, { method: 'POST' }),
    unsave: (id: string) => rawRequest<{ message: string }>(`/posts/${id}/save`, { method: 'DELETE' }),
    hide: (id: string) => rawRequest<{ message: string }>(`/posts/${id}/hide`, { method: 'POST' }),
  },
  search: {
    query: (params: { q: string; type?: SearchSection; sort?: 'recent' | 'relevant'; limit?: number; offset?: number }) => {
      const search = new URLSearchParams({ q: params.q });
      if (params.type) search.set('type', params.type);
      if (params.sort) search.set('sort', params.sort);
      if (params.limit) search.set('limit', String(params.limit));
      if (params.offset) search.set('offset', String(params.offset));
      return rawRequest<SearchResults>(`/search?${search.toString()}`);
    },
  },
  groups: {
    list: (params: { q?: string; limit?: number; offset?: number } = {}) => {
      const search = new URLSearchParams();
      if (params.q) search.set('q', params.q);
      if (params.limit) search.set('limit', String(params.limit));
      if (params.offset) search.set('offset', String(params.offset));
      return rawRequest<GroupPage>(`/groups?${search.toString()}`);
    },
    create: (input: {
      name: string;
      slug?: string | null;
      description?: string | null;
      rules?: string | null;
      privacy?: GroupPrivacy;
    }) => rawRequest<Group>('/groups', { method: 'POST', body: input }),
    get: (id: string) => rawRequest<Group>(`/groups/${id}`),
    bySlug: (slug: string) => rawRequest<Group>(`/groups/by-slug/${slug}`),
    update: (
      id: string,
      input: {
        name?: string;
        description?: string | null;
        rules?: string | null;
        privacy?: GroupPrivacy;
        avatar_id?: string | null;
        cover_id?: string | null;
      },
    ) =>
      rawRequest<Group>(`/groups/${id}`, { method: 'PATCH', body: input }),
    remove: (id: string) => rawRequest<{ message: string }>(`/groups/${id}`, { method: 'DELETE' }),
    join: (id: string, message?: string | null) =>
      rawRequest<{ status: string; group: Group; request_id: string | null }>(`/groups/${id}/join`, {
        method: 'POST',
        body: { message: message ?? null },
      }),
    leave: (id: string) => rawRequest<{ message: string }>(`/groups/${id}/join`, { method: 'DELETE' }),
    requests: (id: string) => rawRequest<GroupJoinRequest[]>(`/groups/${id}/requests`),
    approve: (id: string, requestId: string) =>
      rawRequest<{ message: string }>(`/groups/${id}/requests/${requestId}/approve`, { method: 'POST' }),
    decline: (id: string, requestId: string) =>
      rawRequest<{ message: string }>(`/groups/${id}/requests/${requestId}/decline`, { method: 'POST' }),
    members: (id: string) => rawRequest<GroupMemberPage>(`/groups/${id}/members`),
    setRole: (id: string, userId: string, role: GroupRole) =>
      rawRequest<{ message: string }>(`/groups/${id}/members/${userId}`, { method: 'PATCH', body: { role } }),
    kick: (id: string, userId: string) =>
      rawRequest<{ message: string }>(`/groups/${id}/members/${userId}`, { method: 'DELETE' }),
    createInvite: (id: string) => rawRequest<GroupInvite>(`/groups/${id}/invites`, { method: 'POST', body: {} }),
    revokeInvite: (id: string, inviteId: string) =>
      rawRequest<{ message: string }>(`/groups/${id}/invites/${inviteId}`, { method: 'DELETE' }),
    readInvite: (token: string) => rawRequest<InviteCard>(`/groups/invite/${token}`),
    joinViaInvite: (token: string, message?: string | null) =>
      rawRequest<{ status: string; group: Group; request_id: string | null }>(`/groups/invite/${token}/join`, {
        method: 'POST',
        body: { message: message ?? null },
      }),
    posts: (id: string) => rawRequest<FeedPage>(`/groups/${id}/posts`),
    createPost: (id: string, input: { body: string; media_ids?: string[] }) =>
      rawRequest<FeedPage>(`/groups/${id}/posts`, { method: 'POST', body: input }),
  },
  friends: {
    list: (limit = 20, offset = 0) => rawRequest<Page<UserCard>>(`/friends?limit=${limit}&offset=${offset}`),
    ofUser: (username: string, limit = 20, offset = 0) =>
      rawRequest<Page<UserCard>>(`/friends/${username}?limit=${limit}&offset=${offset}`),
    requests: () => rawRequest<FriendRequests>('/friends/requests'),
    send: (username: string) =>
      rawRequest<FriendRequest>('/friends/requests', { method: 'POST', body: { username } }),
    accept: (id: string) => rawRequest<{ message: string }>(`/friends/requests/${id}/accept`, { method: 'POST' }),
    decline: (id: string) => rawRequest<{ message: string }>(`/friends/requests/${id}/decline`, { method: 'POST' }),
    remove: (username: string) => rawRequest<{ message: string }>(`/friends/${username}`, { method: 'DELETE' }),
  },
  links: {
    preview: (url: string) =>
      rawRequest<{ url: string; title: string; description: string; image_url: string | null; site_name: string | null }>(
        '/links/preview',
        { method: 'POST', body: { url } },
      ),
  },
  conversations: {
    list: (limit = 20, offset = 0) =>
      rawRequest<ConversationPage>(`/conversations?limit=${limit}&offset=${offset}`),
    get: (id: string) => rawRequest<ConversationOut>(`/conversations/${id}`),
    start: (username: string) =>
      rawRequest<ConversationOut>('/conversations', { method: 'POST', body: { username } }),
    messages: (id: string, params: { limit?: number; before?: string } = {}) => {
      const search = new URLSearchParams();
      if (params.limit) search.set('limit', String(params.limit));
      if (params.before) search.set('before', params.before);
      return rawRequest<MessagePage>(`/conversations/${id}/messages?${search.toString()}`);
    },
    send: (
      id: string,
      body: string,
      mediaId?: string | null,
      stickerId?: string | null,
      replyToId?: string | null,
    ) =>
      rawRequest<MessageOut>(`/conversations/${id}/messages`, {
        method: 'POST',
        body: { body, media_id: mediaId ?? null, sticker_id: stickerId ?? null, reply_to_id: replyToId ?? null },
      }),
    markRead: (id: string) => rawRequest<{ message: string }>(`/conversations/${id}/read`, { method: 'POST' }),
    requests: (direction: 'incoming' | 'outgoing' = 'incoming', limit = 20) =>
      rawRequest<ConversationPage>(`/conversations/requests?direction=${direction}&limit=${limit}`),
    accept: (id: string) => rawRequest<ConversationOut>(`/conversations/${id}/accept`, { method: 'POST' }),
    decline: (id: string) => rawRequest<{ message: string }>(`/conversations/${id}/decline`, { method: 'POST' }),
    removeMessage: (id: string, messageId: string) =>
      rawRequest<{ message: string }>(`/conversations/${id}/messages/${messageId}`, { method: 'DELETE' }),
  },
  reports: {
    create: (input: {
      target_type: ReportTarget;
      target_id: string;
      reason: ReportReason;
      details?: string | null;
    }) => rawRequest<Report>('/reports', { method: 'POST', body: input }),
    mine: (limit = 20) => rawRequest<ReportPage>(`/reports/mine?limit=${limit}`),
  },
  moderation: {
    queue: (params: { status?: ReportStatus; target_type?: ReportTarget; limit?: number; offset?: number } = {}) => {
      const search = new URLSearchParams();
      if (params.status) search.set('status', params.status);
      if (params.target_type) search.set('target_type', params.target_type);
      if (params.limit) search.set('limit', String(params.limit));
      if (params.offset) search.set('offset', String(params.offset));
      return rawRequest<ReportPage>(`/moderation/reports?${search.toString()}`);
    },
    summary: () =>
      rawRequest<{ by_status: Record<string, number>; open_total: number }>('/moderation/reports/summary'),
    caseFile: (id: string) => rawRequest<CaseFile>(`/moderation/reports/${id}/case-file`),
    review: (id: string) => rawRequest<Report>(`/moderation/reports/${id}/review`, { method: 'POST' }),
    resolve: (
      id: string,
      input: { action: 'none' | 'warn' | 'remove_content' | 'suspend_user'; note?: string | null },
    ) =>
      rawRequest<Report>(`/moderation/reports/${id}/resolve`, { method: 'POST', body: input }),
  },
  pages: {
    list: (params: { q?: string; category?: PageCategory; limit?: number; offset?: number } = {}) => {
      const search = new URLSearchParams();
      if (params.q) search.set('q', params.q);
      if (params.category) search.set('category', params.category);
      if (params.limit) search.set('limit', String(params.limit));
      if (params.offset) search.set('offset', String(params.offset));
      return rawRequest<PageListPage>(`/pages?${search.toString()}`);
    },
    create: (input: {
      name: string;
      slug?: string | null;
      category?: PageCategory;
      about?: string | null;
      website?: string | null;
      location?: string | null;
      accent?: string | null;
    }) => rawRequest<SocialPage>('/pages', { method: 'POST', body: input }),
    get: (id: string) => rawRequest<SocialPage>(`/pages/${id}`),
    bySlug: (slug: string) => rawRequest<SocialPage>(`/pages/by-slug/${slug}`),
    update: (
      id: string,
      input: Partial<{
        name: string;
        category: PageCategory;
        about: string | null;
        website: string | null;
        location: string | null;
        accent: string;
        avatar_id: string | null;
        cover_id: string | null;
        privacy: 'public' | 'followers';
      }>,
    ) => rawRequest<SocialPage>(`/pages/${id}`, { method: 'PATCH', body: input }),
    remove: (id: string) => rawRequest<{ message: string }>(`/pages/${id}`, { method: 'DELETE' }),
    follow: (id: string) => rawRequest<SocialPage>(`/pages/${id}/follow`, { method: 'POST' }),
    unfollow: (id: string) => rawRequest<SocialPage>(`/pages/${id}/follow`, { method: 'DELETE' }),
    followers: (id: string, limit = 20) =>
      rawRequest<{ items: UserCard[]; total: number }>(`/pages/${id}/followers?limit=${limit}`),
    team: (id: string) => rawRequest<{ items: PageMember[]; total: number }>(`/pages/${id}/team`),
    setRole: (id: string, memberId: string, role: GroupRole) =>
      rawRequest<PageMember>(`/pages/${id}/team/${memberId}`, { method: 'PATCH', body: { role } }),
    removeMember: (id: string, memberId: string) =>
      rawRequest<{ message: string }>(`/pages/${id}/team/${memberId}`, { method: 'DELETE' }),
    posts: (id: string) => rawRequest<FeedPage>(`/pages/${id}/posts`),
    createPost: (
      id: string,
      input: {
        body: string;
        visibility?: Visibility;
        media_ids?: string[];
        sticker_id?: string | null;
        link_url?: string | null;
        location?: string | null;
        background?: string | null;
      },
    ) => rawRequest<FeedPage>(`/pages/${id}/posts`, { method: 'POST', body: input }),
    reels: (id: string, limit = 20) =>
      rawRequest<{ items: Reel[]; total: number }>(`/pages/${id}/reels?limit=${limit}`),
    createReel: (id: string, input: { media_id: string; caption?: string | null; visibility?: Visibility }) =>
      rawRequest<Reel>(`/pages/${id}/reels`, { method: 'POST', body: input }),
    stories: (id: string) => rawRequest<{ items: Story[]; total: number }>(`/pages/${id}/stories`),
    createStory: (id: string, input: { body?: string; media_id?: string | null; background?: string | null }) =>
      rawRequest<Story>(`/pages/${id}/stories`, { method: 'POST', body: input }),
    analytics: (id: string) => rawRequest<PageAnalytics>(`/pages/${id}/analytics`),
  },
  stories: {
    tray: () => rawRequest<{ items: StoryTrayItem[] }>('/stories'),
    create: (input: { body?: string; background?: string | null; media_id?: string | null }) =>
      rawRequest<Story>('/stories', { method: 'POST', body: input }),
    get: (id: string) => rawRequest<Story>(`/stories/${id}`),
    view: (id: string) => rawRequest<{ message: string }>(`/stories/${id}/view`, { method: 'POST' }),
    viewers: (id: string) => rawRequest<{ total: number; items: StoryViewer[] }>(`/stories/${id}/viewers`),
    remove: (id: string) => rawRequest<{ message: string }>(`/stories/${id}`, { method: 'DELETE' }),
  },
  reels: {
    feed: (params: { scope?: 'discover' | 'following'; tag?: string; cursor?: string | null; limit?: number } = {}) => {
      const search = new URLSearchParams();
      if (params.scope) search.set('scope', params.scope);
      if (params.tag) search.set('tag', params.tag);
      if (params.cursor) search.set('cursor', params.cursor);
      if (params.limit) search.set('limit', String(params.limit));
      return rawRequest<ReelPage>(`/reels?${search.toString()}`);
    },
    create: (input: { media_id: string; caption?: string | null; visibility?: Visibility }) =>
      rawRequest<Reel>('/reels', { method: 'POST', body: input }),
    get: (id: string) => rawRequest<Reel>(`/reels/${id}`),
    remove: (id: string) => rawRequest<{ message: string }>(`/reels/${id}`, { method: 'DELETE' }),
    react: (id: string, kind: ReactionKind) =>
      rawRequest<ReactionSummary>(`/reels/${id}/reaction`, { method: 'PUT', body: { kind } }),
    unreact: (id: string) => rawRequest<ReactionSummary>(`/reels/${id}/reaction`, { method: 'DELETE' }),
    comments: (id: string, params: { cursor?: string | null; limit?: number } = {}) => {
      const search = new URLSearchParams();
      if (params.cursor) search.set('cursor', params.cursor);
      if (params.limit) search.set('limit', String(params.limit));
      return rawRequest<CommentPage>(`/reels/${id}/comments?${search.toString()}`);
    },
    addComment: (id: string, body: string, parentId?: string | null) =>
      rawRequest<Comment>(`/reels/${id}/comments`, {
        method: 'POST',
        body: { body, parent_id: parentId ?? null },
      }),
    share: (id: string) =>
      rawRequest<{ share_count: number; url: string }>(`/reels/${id}/share`, { method: 'POST' }),
  },
  notifications: {
    list: (params: { limit?: number; offset?: number; unread?: boolean } = {}) => {
      const search = new URLSearchParams();
      if (params.limit) search.set('limit', String(params.limit));
      if (params.offset) search.set('offset', String(params.offset));
      if (params.unread) search.set('unread', 'true');
      return rawRequest<NotificationPage>(`/notifications?${search.toString()}`);
    },
    unreadCount: () => rawRequest<{ unread: number }>('/notifications/unread-count'),
    read: (id: string) => rawRequest<AppNotification>(`/notifications/${id}/read`, { method: 'POST' }),
    readAll: () => rawRequest<{ message: string }>('/notifications/read-all', { method: 'POST' }),
    preferences: () => rawRequest<NotificationPreference[]>('/notifications/preferences'),
    updatePreference: (type: NotificationType, input: { in_app?: boolean; email?: boolean }) =>
      rawRequest<NotificationPreference>(`/notifications/preferences/${type}`, { method: 'PATCH', body: input }),
  },
  admin: {
    users: (params: { q?: string; status?: string; limit?: number; offset?: number } = {}) => {
      const search = new URLSearchParams();
      if (params.q) search.set('q', params.q);
      if (params.status) search.set('status', params.status);
      if (params.limit) search.set('limit', String(params.limit));
      if (params.offset) search.set('offset', String(params.offset));
      const query = search.toString();
      return rawRequest<Page<AdminUser>>(`/admin/users${query ? `?${query}` : ''}`);
    },
    stats: () => rawRequest<AdminStats>('/admin/stats'),
    auditLogs: (limit = 20, offset = 0) =>
      rawRequest<Page<AuditLog>>(`/admin/audit-logs?limit=${limit}&offset=${offset}`),
    userDetail: (id: string) => rawRequest<AdminUserDetail>(`/admin/users/${id}`),
    suspend: (id: string, reason: string, days?: number) =>
      rawRequest<AdminUser>(`/admin/users/${id}/suspend`, { method: 'POST', body: { reason, days } }),
    ban: (id: string, reason: string) =>
      rawRequest<AdminUser>(`/admin/users/${id}/ban`, { method: 'POST', body: { reason } }),
    reinstate: (id: string) => rawRequest<AdminUser>(`/admin/users/${id}/reinstate`, { method: 'POST' }),
    overview: () => rawRequest<AdminOverview>('/admin/overview'),
    analytics: (days = 14) => rawRequest<AdminAnalytics>(`/admin/analytics?days=${days}`),
    moderationHistory: (limit = 20, offset = 0) =>
      rawRequest<Page<ModerationAction>>(`/admin/moderation-history?limit=${limit}&offset=${offset}`),
    settings: () => rawRequest<{ items: PlatformSettingItem[] }>('/admin/settings'),
    saveSettings: (values: Record<string, boolean | number>) =>
      rawRequest<{ items: PlatformSettingItem[] }>('/admin/settings', { method: 'PATCH', body: { values } }),
    emailSettings: () => rawRequest<AdminEmailSettings>('/admin/email-settings'),
    saveEmailSettings: (values: EmailSettingsInput) =>
      rawRequest<AdminEmailSettings>('/admin/email-settings', { method: 'PUT', body: values }),
    testEmail: (to?: string) =>
      rawRequest<EmailTestResult>('/admin/email-settings/test', { method: 'POST', body: to ? { to } : {} }),
    content: (params: { kind?: string; state?: string; q?: string; limit?: number; offset?: number }) => {
      const search = new URLSearchParams();
      if (params.kind && params.kind !== 'all') search.set('kind', params.kind);
      if (params.state && params.state !== 'all') search.set('state', params.state);
      if (params.q) search.set('q', params.q);
      search.set('limit', String(params.limit ?? 30));
      search.set('offset', String(params.offset ?? 0));
      return rawRequest<AdminContentPage>(`/admin/content?${search.toString()}`);
    },
    removeContent: (kind: string, id: string) =>
      rawRequest<{ message: string }>(`/admin/content/${kind}/${id}/remove`, { method: 'POST' }),
    restoreContent: (kind: string, id: string) =>
      rawRequest<{ message: string }>(`/admin/content/${kind}/${id}/restore`, { method: 'POST' }),
    containers: (params: { kind?: string; state?: string; q?: string; limit?: number; offset?: number }) => {
      const search = new URLSearchParams();
      if (params.kind && params.kind !== 'all') search.set('kind', params.kind);
      if (params.state) search.set('state', params.state);
      if (params.q) search.set('q', params.q);
      search.set('limit', String(params.limit ?? 25));
      search.set('offset', String(params.offset ?? 0));
      return rawRequest<AdminContainerPage>(`/admin/containers?${search.toString()}`);
    },
    removeContainer: (kind: string, containerId: string) =>
      rawRequest<{ message: string }>(`/admin/containers/${kind}/${containerId}/remove`, { method: 'POST' }),
    titles: (q?: string) =>
      rawRequest<AdminTitles>(`/admin/titles${q ? `?q=${encodeURIComponent(q)}` : ''}`),
    trend: () => rawRequest<TrendSignal[]>('/admin/trend'),
    setTrend: (input: TrendSignalInput) =>
      rawRequest<TrendSignal>('/admin/trend', { method: 'POST', body: input }),
    clearTrend: (id: string) => rawRequest<{ message: string }>(`/admin/trend/${id}`, { method: 'DELETE' }),
    health: () => rawRequest<AdminHealth>('/admin/health'),
    jobs: () => rawRequest<AdminJobs>('/admin/jobs'),
  },
};
