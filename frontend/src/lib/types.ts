export type Role = 'user' | 'moderator' | 'admin' | 'super_admin';
export type UserStatus = 'active' | 'suspended' | 'banned' | 'deactivated' | 'deleted';
export type ProfileVisibility = 'public' | 'private';
export type Audience = 'public' | 'followers' | 'private';
export type ThemeName = 'bsocial-dark' | 'bsocial-light' | 'midnight' | 'ember';
export type Language = 'en' | 'ar';

export interface Media {
  id: string;
  kind: string;
  mime_type?: string | null;
  width: number | null;
  height: number | null;
  url: string;
  thumbnail_url: string | null;
}

export interface Profile {
  display_name: string;
  bio: string | null;
  location: string | null;
  website: string | null;
  gender: string | null;
  gender_visibility: Audience;
  birthday: string | null;
  birthday_visibility: Audience;
  visibility: ProfileVisibility;
  verification_status: string;
  avatar: Media | null;
  cover: Media | null;
}

export type PlatformTheme = 'auto' | 'material' | 'ios';
export type Density = 'comfortable' | 'compact';

/** The account's appearance, as `/me/preferences` reads and writes it. */
export interface Preferences {
  platform_theme: PlatformTheme;
  color_theme: ThemeName;
  language: Language;
  density: Density;
}

export interface Settings {
  language: Language;
  theme: ThemeName;
  /** Which skin the interface is drawn in; `auto` follows the device. */
  platform_theme?: PlatformTheme;
  /** `comfortable` is the default; `compact` tightens rows and cards. */
  density?: Density;
  reduced_motion: boolean;
  email_notifications: boolean;
  who_can_follow: 'everyone' | 'followers';
  who_can_message: 'everyone' | 'followers';
  who_can_comment: 'everyone' | 'followers' | 'nobody';
  who_can_see_friends: 'everyone' | 'friends' | 'only_me';
  discoverable: boolean;
  show_activity_status: boolean;
}

export interface Activity {
  visible: boolean;
  active_now: boolean;
  last_active_at: string | null;
}

export interface Me {
  id: string;
  email: string;
  username: string;
  role: Role;
  status: UserStatus;
  email_verified: boolean;
  two_factor_enabled: boolean;
  has_password: boolean;
  display_name: string;
  avatar_url: string | null;
  created_at: string;
  settings: Settings;
  profile: Profile;
  title?: Title | null;
  titles?: Title[];
}

/** A yearly title: one per membership year, never the same twice for one person. */
export interface Title {
  year: number;
  key: string;
  ar: string;
  en: string;
  awarded_at: string;
}

export interface UserCard {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  is_following: boolean;
  follows_you: boolean;
  is_private: boolean;
}

export interface PublicUser extends UserCard {
  friends_count: number;
  friend_status: 'none' | 'request_sent' | 'request_received' | 'friends';
  bio: string | null;
  location: string | null;
  website: string | null;
  birthday: string | null;
  profile: Profile | null;
  followers_count: number;
  following_count: number;
  posts_count: number;
  restricted: boolean;
  follow_status: string | null;
  is_blocked: boolean;
  joined_at: string;
  title?: Title | null;
  titles?: Title[];
}

export type GroupPrivacy = 'public' | 'private';
export type GroupRole = 'owner' | 'admin' | 'moderator' | 'member';

export interface Group {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  rules: string | null;
  privacy: GroupPrivacy;
  created_at: string;
  member_count: number;
  my_role: GroupRole | null;
  is_member: boolean;
  can_manage: boolean;
  avatar: Media | null;
  cover: Media | null;
}

export interface GroupPage {
  items: Group[];
  total: number;
  limit: number;
  offset: number;
}

export interface GroupMember {
  user: UserCard;
  role: GroupRole;
  joined_at: string;
}

export interface GroupMemberPage {
  items: GroupMember[];
  total: number;
}

export interface GroupInvite {
  id: string;
  token: string;
  expires_at: string;
}

export interface InviteCard {
  name: string;
  description: string | null;
  privacy: GroupPrivacy;
  requires_approval: boolean;
  is_member: boolean;
  request_pending: boolean;
}

export interface GroupJoinRequest {
  id: string;
  status: 'pending' | 'approved' | 'declined';
  message: string | null;
  created_at: string;
  user: UserCard;
}

export interface AdminOverview {
  total_users: number;
  active_users_30d: number;
  active_users_24h: number;
  new_users_24h: number;
  new_users_7d: number;
  verified_users: number;
  suspended_users: number;
  banned_users: number;
  total_posts: number;
  total_comments: number;
  total_groups: number;
  total_pages: number;
  total_messages: number;
  total_reels: number;
  total_stories: number;
  reports_open: number;
  reports_total: number;
  media_storage_bytes: number;
  media_files: number;
  total_reactions: number;
  trend_active: number;
  trend_top: { target_type: string; label: string; weight: number; expires_at: string }[];
}

export interface AnalyticsPoint {
  day: string;
  users: number;
  posts: number;
  comments: number;
  messages: number;
  reactions: number;
  reports: number;
}

export interface TrendSignal {
  id: string;
  target_type: 'post' | 'hashtag' | 'user';
  target_id: string | null;
  target_key: string | null;
  weight: number;
  reason: string;
  expires_at: string;
  created_by: string;
}

export interface TrendSignalInput {
  target_type: 'post' | 'hashtag' | 'user';
  target_id?: string | null;
  target_key?: string | null;
  weight: number;
  reason: string;
  hours: number;
}

export interface AdminAnalytics {
  days: number;
  points: AnalyticsPoint[];
}

export interface ModerationAction {
  id: string;
  moderator_id: string | null;
  moderator_username: string | null;
  report_id: string | null;
  target_type: ReportTarget;
  target_id: string;
  action: 'none' | 'remove_content' | 'suspend_user';
  note: string | null;
  created_at: string;
}

export interface PlatformSettingItem {
  key: string;
  kind: 'bool' | 'int';
  label: string;
  help: string;
  value: boolean | number;
  min: number | null;
  max: number | null;
}

export interface AdminEmailSettings {
  host: string;
  port: number;
  username: string;
  password_set: boolean;
  encryption: 'starttls' | 'ssl' | 'none';
  from_name: string;
  from_address: string;
  source: 'dashboard' | 'environment' | 'console';
  configured: boolean;
  env_available: boolean;
}

export interface EmailSettingsInput {
  host?: string;
  port?: number;
  username?: string;
  password?: string;
  encryption?: 'starttls' | 'ssl' | 'none';
  from_name?: string;
  from_address?: string;
}

export interface EmailTestResult {
  ok: boolean;
  detail: string;
  error: string | null;
  source: 'dashboard' | 'environment' | 'console';
}

export interface AdminHealth {
  status: string;
  database: string;
  version: string;
  uptime_seconds: number;
  environment: string;
  migrations: string;
}

export interface AdminJobs {
  email_pending: number;
  email_sent: number;
  email_failed: number;
  recent: {
    id: string;
    to: string;
    subject: string;
    sent_at: string | null;
    error: string | null;
    created_at: string;
  }[];
}

export type ReportTarget = 'post' | 'comment' | 'user' | 'group' | 'page' | 'reel' | 'story' | 'message';
export type ReportReason =
  | 'spam'
  | 'harassment'
  | 'hate'
  | 'nudity'
  | 'violence'
  | 'scam'
  | 'impersonation'
  | 'other';
export type ReportStatus = 'open' | 'reviewing' | 'resolved' | 'dismissed';

export interface Report {
  id: string;
  target_type: ReportTarget;
  target_id: string;
  reason: ReportReason;
  details: string | null;
  excerpt: string | null;
  status: ReportStatus;
  created_at: string;
  reviewed_at: string | null;
  resolution_note: string | null;
  reporter: UserCard | null;
  target_state: 'visible' | 'removed' | 'gone';
  target_text: string | null;
}

export interface ReportPage {
  items: Report[];
  total: number;
  limit: number;
  offset: number;
}

export type PageCategory = 'personal' | 'business' | 'creator';

export interface SocialPage {
  id: string;
  slug: string;
  name: string;
  category: PageCategory;
  /** Who may read what the page publishes. The page is findable either way. */
  privacy: 'public' | 'followers';
  about: string | null;
  website: string | null;
  location: string | null;
  accent: string;
  created_at: string;
  follower_count: number;
  post_count: number;
  my_role: GroupRole | null;
  is_following: boolean;
  can_manage: boolean;
  can_post: boolean;
  avatar: Media | null;
  cover: Media | null;
}

export interface PageListPage {
  items: SocialPage[];
  total: number;
  limit: number;
  offset: number;
}

export interface PageMember {
  user: UserCard;
  role: GroupRole;
}

export interface PageAnalytics {
  followers: number;
  new_followers_7d: number;
  posts: number;
  reactions: number;
  comments: number;
  top_posts: {
    id: string;
    body: string;
    created_at: string;
    reactions: number;
    comments: number;
  }[];
}

export type SearchSection = 'all' | 'people' | 'posts' | 'groups' | 'pages' | 'reels';

export interface SearchResults {
  query: string;
  people: UserCard[];
  posts: Post[];
  groups: Group[];
  pages: SocialPage[];
  reels: Reel[];
  totals: { people: number; posts: number; groups: number; pages: number; reels: number };
  limit: number;
  offset: number;
}

export interface Page<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
  has_more: boolean;
}

export interface Session {
  id: string;
  device_name: string;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
  last_used_at: string | null;
  expires_at: string;
  revoked_at: string | null;
  trusted: boolean;
  current: boolean;
}

export interface LoginEvent {
  id: string;
  success: boolean;
  method: string;
  failure_reason: string | null;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
}

export interface FollowRequest {
  id: string;
  user: UserCard;
  created_at: string;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  user: Me;
}

export interface AdminUser {
  id: string;
  username: string;
  email: string;
  display_name: string;
  role: Role;
  status: UserStatus;
  email_verified: boolean;
  created_at: string;
  last_login_at: string | null;
  suspended_until: string | null;
  moderation_reason: string | null;
}

export interface AdminUserDetail extends AdminUser {
  has_password: boolean;
  posts: number;
  comments: number;
  reports_against: number;
  reports_filed: number;
  reactions_given: number;
  active_sessions: number;
  recent_logins: {
    success: boolean;
    method: string;
    ip_address: string | null;
    failure_reason: string | null;
    created_at: string;
  }[];
  recent_actions: ModerationAction[];
}

export interface AdminTitleGrant {
  key: string;
  year: number;
  ar: string;
  en: string;
  holders: number;
}

export interface AdminTitles {
  catalogue_size: number;
  granted_total: number;
  holders: number;
  catalogue: AdminTitleGrant[];
  recent: { username: string; year: number; title_ar: string; title_en: string; awarded_at: string }[];
  person: {
    username: string;
    display_name: string;
    titles: { year: number; ar: string; en: string; awarded_at: string }[];
  } | null;
}

export interface AdminContainerRow {
  id: string;
  container_id: string;
  kind: 'page' | 'group';
  name: string;
  slug: string;
  owner_username: string;
  members: number;
  posts: number;
  removed: boolean;
  created_at: string;
}

export interface AdminContainerPage {
  items: AdminContainerRow[];
  total: number;
  limit: number;
  offset: number;
  has_more: boolean;
}

export interface AdminContentRow {
  id: string;
  kind: 'post' | 'comment';
  excerpt: string;
  author_id: string;
  author_username: string;
  created_at: string;
  removed: boolean;
  removed_at: string | null;
  report_count: number;
}

export interface AdminContentPage {
  items: AdminContentRow[];
  total: number;
  limit: number;
  offset: number;
  has_more: boolean;
}

export interface AdminStats {
  total_users: number;
  active_users_30d: number;
  new_users_7d: number;
  verified_users: number;
  suspended_users: number;
  pending_reports: number;
  media_storage_bytes: number;
}

export interface AuditLog {
  id: string;
  actor_id: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  metadata: Record<string, unknown> | null;
  ip_address: string | null;
  created_at: string;
}

export type Visibility = 'public' | 'followers' | 'private';
export type ReactionKind = 'like' | 'love' | 'haha' | 'wow' | 'sad' | 'angry';

export interface PostSource {
  kind: 'group' | 'page' | string;
  name: string;
  slug: string;
}

export interface Post {
  id: string;
  body: string;
  background: string | null;
  link_url: string | null;
  location: string | null;
  visibility: Visibility;
  created_at: string;
  edited_at: string | null;
  author: UserCard;
  source: PostSource | null;
  media: Media[];
  sticker: Sticker | null;
  reaction_count: number;
  reaction_counts: Partial<Record<ReactionKind, number>>;
  comment_count: number;
  my_reaction: ReactionKind | null;
  saved: boolean;
  can_edit: boolean;
  can_delete: boolean;
  repost_count: number;
  reposted: boolean;
  /** Set when this entry is on a profile because that person carried it. */
  reposted_by?: UserCard | null;
  reposted_at?: string | null;
  /** The original was deleted: the entry stays as a tombstone with no content. */
  deleted: boolean;
}

export interface FeedPage {
  items: Post[];
  next_cursor: string | null;
  scope: string;
}

export interface Comment {
  id: string;
  content_id: string;
  parent_id: string | null;
  body: string;
  created_at: string;
  edited_at: string | null;
  author: UserCard;
  reaction_count: number;
  reaction_counts: Partial<Record<ReactionKind, number>>;
  my_reaction: ReactionKind | null;
  can_edit: boolean;
  can_delete: boolean;
}

export interface CommentPage {
  items: Comment[];
  next_cursor: string | null;
}

export interface Sticker {
  id: string;
  name: string;
  group: string;
  url: string;
}

export interface StickerCatalogue {
  set: string;
  licence: string;
  source: string;
  items: Sticker[];
}

export interface ReactionSummary {
  reaction_count: number;
  my_reaction: ReactionKind | null;
  reaction_counts: Partial<Record<ReactionKind, number>>;
}

export interface FriendRequest {
  id: string;
  user: UserCard;
  created_at: string;
}

export interface FriendRequests {
  incoming: FriendRequest[];
  outgoing: FriendRequest[];
}

export type NotificationType =
  | 'reaction'
  | 'comment'
  | 'reply'
  | 'message'
  | 'follow'
  | 'friend_request'
  | 'friend_accepted'
  | 'moderation';

export interface AppNotification {
  id: string;
  type: NotificationType;
  actor: UserCard | null;
  target_type: string | null;
  target_id: string | null;
  payload: { excerpt?: string; post_id?: string } | null;
  read_at: string | null;
  created_at: string;
}

export interface NotificationPage {
  items: AppNotification[];
  total: number;
  unread: number;
  limit: number;
  offset: number;
  has_more: boolean;
}

export interface NotificationPreference {
  type: NotificationType;
  in_app: boolean;
  email: boolean;
}

export interface Story {
  id: string;
  body: string | null;
  background: string | null;
  media: Media | null;
  created_at: string;
  expires_at: string;
  seen: boolean;
  view_count: number;
  is_mine: boolean;
  source: PostSource | null;
  can_delete: boolean;
}

export interface PageStoryCard {
  id: string;
  slug: string;
  name: string;
  accent: string;
  avatar: Media | null;
}

export interface StoryTrayItem {
  author: UserCard | null;
  page?: PageStoryCard | null;
  stories: Story[];
  all_seen: boolean;
}

export interface Reel {
  id: string;
  content_id: string;
  caption: string | null;
  hashtags: string[];
  media: Media | null;
  visibility: Visibility;
  created_at: string;
  source: PostSource | null;
  author: UserCard;
  reaction_count: number;
  comment_count: number;
  share_count: number;
  my_reaction: ReactionKind | null;
  is_mine: boolean;
  can_edit: boolean;
  can_delete: boolean;
}

export interface ReelPage {
  items: Reel[];
  next_cursor: string | null;
  scope: 'discover' | 'following';
  tag: string | null;
}

export interface StoryViewer {
  user: UserCard;
  viewed_at: string;
}

export interface ReplyPreview {
  id: string;
  sender_username: string;
  excerpt: string;
}

export interface MessageOut {
  id: string;
  conversation_id: string;
  sender: UserCard;
  body: string;
  sticker_id?: string | null;
  media: Media | null;
  reply_to?: ReplyPreview | null;
  created_at: string;
  is_mine: boolean;
}

export interface ConversationOut {
  id: string;
  kind: 'direct' | 'group';
  request_status: 'accepted' | 'requested' | 'declined';
  requested_by: string | null;
  title: string | null;
  participants: UserCard[];
  last_message: MessageOut | null;
  unread: number;
  last_message_at: string | null;
  created_at: string;
}

export interface ConversationPage {
  items: ConversationOut[];
  total: number;
  limit: number;
  offset: number;
  has_more: boolean;
}

export interface MessagePage {
  items: MessageOut[];
  has_more: boolean;
}

/** One report as a printed case file: the report, both people, and the trail behind it. */
export interface CaseFilePerson {
  username: string;
  display_name: string;
  status: UserStatus;
  created_at: string;
  suspended_until: string | null;
}

export interface CaseFileDecision {
  action: string;
  note: string | null;
  at: string;
  moderator: string | null;
}

export interface CaseFile {
  reference: string;
  generated_at: string;
  report: {
    id: string;
    reason: ReportReason;
    details: string | null;
    excerpt: string | null;
    status: ReportStatus;
    created_at: string;
    reviewed_at: string | null;
    resolution_note: string | null;
  };
  target: { type: ReportTarget; id: string; state: string; text: string | null };
  reporter: CaseFilePerson | null;
  author: CaseFilePerson | null;
  decisions: CaseFileDecision[];
  history: CaseFileDecision[];
  timeline: { step: string; at: string; by: string | null }[];
}
