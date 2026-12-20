import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { Check, Copy, Globe, Link2, Lock, LogOut, Plus, Settings2, Users, X } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import type { Group, GroupPrivacy, GroupRole } from '@/lib/types';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { ClickableCard } from '@/components/ui/ClickableCard';
import { useContextMenu, useLongPress } from '@/components/ui/ContextMenu';
import { useGroupCommands } from '@/features/menus/entityMenus';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { PostCard } from '@/features/feed/PostCard';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';

function GroupCover({ group, className }: { group: Group; className?: string }) {
  if (group.cover) {
    return <img src={group.cover.url} alt="" className={cn('h-full w-full object-cover', className)} />;
  }
  // No picture yet: a gradient derived from the name, so a group never looks unfinished.
  const hue = Array.from(group.name).reduce((total, letter) => total + letter.charCodeAt(0), 0) % 360;
  return (
    <div
      className={cn('h-full w-full', className)}
      style={{ background: `linear-gradient(135deg, hsl(${hue} 70% 45%), hsl(${(hue + 60) % 360} 65% 35%))` }}
      aria-hidden
    />
  );
}

function GroupCard({ group, onJoin }: { group: Group; onJoin: (group: Group) => void }) {
  const { t } = useI18n();
  const contextMenu = useContextMenu();
  const commands = useGroupCommands(group, { onJoin: () => onJoin(group) });
  const press = useLongPress(({ x, y }) => contextMenu.open({ groups: commands, x, y, title: group.name }));

  return (
    <div {...press}>
    <ClickableCard to={`/groups/${group.slug}`} label={group.name} className="rounded-2xl">
      <div className="h-24">
        <GroupCover group={group} />
      </div>
      <div className="px-4 pb-4">
        <div className="relative z-10 -mt-7 flex items-end gap-3">
          <div className="h-14 w-14 shrink-0 overflow-hidden rounded-full border-4 border-[color:var(--surface)] bg-surface-2">
            {group.avatar ? (
              <img src={group.avatar.url} alt="" className="h-full w-full object-cover" />
            ) : (
              <span className="grid h-full w-full place-items-center text-xs font-bold text-muted">
                {group.name.slice(0, 2).toUpperCase()}
              </span>
            )}
          </div>
          <div className="min-w-0 flex-1 pb-1">
            <h3 className="break-words text-sm font-semibold">{group.name}</h3>
            <p className="flex items-center gap-1 text-xs text-muted">
              {group.privacy === 'private' ? <Lock className="h-3 w-3" /> : <Globe className="h-3 w-3" />}
              {group.privacy === 'private' ? t('groups.private') : t('groups.public')} ·{' '}
              {group.member_count === 1 ? t('groups.memberOne') : t('groups.members', { count: group.member_count })}
            </p>
          </div>
        </div>
        {group.description ? (
          <p className="mt-2 line-clamp-2 text-sm text-muted" dir="auto">
            {group.description}
          </p>
        ) : null}
        <div className="mt-3">
          {group.is_member ? (
            <Link to={`/groups/${group.slug}`} className="btn btn-secondary btn-sm relative z-20">
              {t('groups.open')}
            </Link>
          ) : (
            <Button size="sm" className="relative z-20" onClick={() => onJoin(group)}>
              {group.privacy === 'private' ? t('groups.requestToJoin') : t('groups.join')}
            </Button>
          )}
        </div>
      </div>
    </ClickableCard>
    </div>
  );
}

export function GroupsPage() {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);

  const groups = useQuery({ queryKey: ['groups', query], queryFn: () => api.groups.list({ q: query || undefined, limit: 30 }) });

  const join = useMutation({
    mutationFn: (group: Group) => api.groups.join(group.id),
    onSuccess: (result) => {
      toast.push(
        result.status === 'joined' ? t('groups.joined') : t('groups.requested'),
        'success',
      );
      void queryClient.invalidateQueries({ queryKey: ['groups'] });
    },
    onError: (error) => toast.push(error instanceof ApiError ? error.message : t('groups.error'), 'error'),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="sr-only text-lg font-semibold lg:not-sr-only">{t('groups.title')}</h1>
          <p className="text-sm text-muted">{t('groups.subtitle')}</p>
        </div>
        <Button size="sm" onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4" />
          {t('groups.create')}
        </Button>
      </div>

      <input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={t('groups.searchPlaceholder')}
        className="input"
        dir="auto"
      />

      {groups.isLoading ? (
        <Skeleton className="h-32 w-full rounded-2xl" />
      ) : (groups.data?.items.length ?? 0) === 0 ? (
        <EmptyState icon={<Users className="h-6 w-6" />} title={t('groups.emptyTitle')} body={t('groups.emptyBody')} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {groups.data?.items.map((group) => (
            <GroupCard key={group.id} group={group} onJoin={(value) => join.mutate(value)} />
          ))}
        </div>
      )}

      <CreateGroupModal open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}

function CreateGroupModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [rules, setRules] = useState('');
  const [privacy, setPrivacy] = useState<GroupPrivacy>('public');

  const create = useMutation({
    mutationFn: () =>
      api.groups.create({
        name: name.trim(),
        description: description.trim() || null,
        rules: rules.trim() || null,
        privacy,
      }),
    onSuccess: () => {
      setName('');
      setDescription('');
      setRules('');
      toast.push(t('groups.created'), 'success');
      void queryClient.invalidateQueries({ queryKey: ['groups'] });
      onClose();
    },
    onError: (error) => toast.push(error instanceof ApiError ? error.message : t('groups.error'), 'error'),
  });

  return (
    <Modal open={open} onClose={onClose} title={t('groups.create')}>
      <div className="space-y-3">
        <label className="block">
          <span className="label">{t('groups.name')}</span>
          <input value={name} onChange={(event) => setName(event.target.value)} className="input" maxLength={120} dir="auto" />
        </label>
        <label className="block">
          <span className="label">{t('groups.description')}</span>
          <textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            className="input min-h-20"
            maxLength={2000}
            dir="auto"
          />
        </label>
        <label className="block">
          <span className="label">{t('groups.rules')}</span>
          <textarea
            value={rules}
            onChange={(event) => setRules(event.target.value)}
            className="input min-h-20"
            maxLength={5000}
            placeholder={t('groups.rulesPlaceholder')}
            dir="auto"
          />
        </label>
        <label className="block">
          <span className="label">{t('groups.privacy')}</span>
          <select value={privacy} onChange={(event) => setPrivacy(event.target.value as GroupPrivacy)} className="input">
            <option value="public">{t('groups.publicOption')}</option>
            <option value="private">{t('groups.privateOption')}</option>
          </select>
        </label>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => create.mutate()} disabled={name.trim().length < 2} loading={create.isPending}>
            {t('groups.create')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function GroupDetailPage() {
  const { slug = '' } = useParams();
  const { t, formatDate } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [body, setBody] = useState('');
  const [managing, setManaging] = useState(false);
  const [tab, setTab] = useState<'discussion' | 'about' | 'members' | 'requests'>('discussion');

  const group = useQuery({ queryKey: ['group', slug], queryFn: () => api.groups.bySlug(slug) });
  const posts = useQuery({
    queryKey: ['group-posts', group.data?.id],
    queryFn: () => api.groups.posts(group.data!.id),
    enabled: Boolean(group.data?.id),
  });
  const requests = useQuery({
    queryKey: ['group-requests', group.data?.id],
    queryFn: () => api.groups.requests(group.data!.id),
    enabled: Boolean(group.data?.can_manage),
  });
  const members = useQuery({
    queryKey: ['group-members', group.data?.id],
    queryFn: () => api.groups.members(group.data!.id),
    enabled: Boolean(group.data?.id),
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['group', slug] });
    void queryClient.invalidateQueries({ queryKey: ['group-posts'] });
    void queryClient.invalidateQueries({ queryKey: ['group-requests'] });
    void queryClient.invalidateQueries({ queryKey: ['group-members'] });
  };

  const join = useMutation({
    mutationFn: () => api.groups.join(group.data!.id),
    onSuccess: (result) => {
      toast.push(result.status === 'joined' ? t('groups.joined') : t('groups.requested'), 'success');
      refresh();
    },
    onError: (error) => toast.push(error instanceof ApiError ? error.message : t('groups.error'), 'error'),
  });

  const leave = useMutation({
    mutationFn: () => api.groups.leave(group.data!.id),
    onSuccess: () => {
      toast.push(t('groups.left'), 'success');
      refresh();
    },
    onError: (error) => toast.push(error instanceof ApiError ? error.message : t('groups.error'), 'error'),
  });

  const post = useMutation({
    mutationFn: () => api.groups.createPost(group.data!.id, { body: body.trim() }),
    onSuccess: () => {
      setBody('');
      refresh();
    },
    onError: (error) => toast.push(error instanceof ApiError ? error.message : t('groups.error'), 'error'),
  });

  if (group.isLoading) return <Skeleton className="h-48 w-full rounded-2xl" />;
  if (group.isError || !group.data) {
    return <EmptyState icon={<Lock className="h-6 w-6" />} title={t('groups.notFound')} body={t('groups.notFoundBody')} />;
  }

  const current = group.data;

  return (
    <div className="space-y-4">
      <header className="rounded-2xl border bg-surface">
        <div className="relative h-40 overflow-hidden rounded-t-2xl sm:h-56">
          <GroupCover group={current} />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/60 to-transparent" />
        </div>
        <div className="px-5">
          <div className="flex flex-wrap items-end gap-4">
            <div className="relative z-10 -mt-10 h-20 w-20 shrink-0 overflow-hidden rounded-full border-4 border-[color:var(--surface)] bg-surface-2 sm:-mt-12 sm:h-24 sm:w-24">
              {current.avatar ? (
                <img src={current.avatar.url} alt="" className="h-full w-full object-cover" />
              ) : (
                <span className="grid h-full w-full place-items-center text-lg font-bold text-muted">
                  {current.name.slice(0, 2).toUpperCase()}
                </span>
              )}
            </div>
            <div className="min-w-0 flex-1 pb-1 pt-2">
              <h1 className="break-words text-xl font-semibold sm:truncate">
                {current.name}
              </h1>
              <p className="text-xs text-muted">
                {current.privacy === 'private' ? (
                  <Lock className="me-1 inline h-3 w-3" />
                ) : (
                  <Globe className="me-1 inline h-3 w-3" />
                )}
                {current.privacy === 'private' ? t('groups.private') : t('groups.public')} ·{' '}
                {current.member_count === 1
                  ? t('groups.memberOne')
                  : t('groups.members', { count: current.member_count })}{' '}
                · {formatDate(current.created_at)}
              </p>
            </div>
            <div className="flex w-full items-center gap-2 pb-1 sm:w-auto">
              {current.can_manage ? (
                <Button variant="secondary" size="sm" onClick={() => setManaging(true)}>
                  <Settings2 className="h-4 w-4" />
                  {t('groups.manage')}
                </Button>
              ) : null}
              {current.is_member ? (
                current.my_role === 'owner' ? null : (
                  <Button variant="secondary" size="sm" onClick={() => leave.mutate()} loading={leave.isPending}>
                    <LogOut className="h-4 w-4" />
                    {t('groups.leave')}
                  </Button>
                )
              ) : (
                <Button size="sm" onClick={() => join.mutate()} loading={join.isPending}>
                  {current.privacy === 'private' ? t('groups.requestToJoin') : t('groups.join')}
                </Button>
              )}
            </div>
          </div>

          <nav className="mt-3 flex gap-1 overflow-x-auto border-b" role="tablist" aria-label={current.name}>
            {(
              [
                ['discussion', t('groups.tab.discussion')],
                ['about', t('groups.tab.about')],
                ['members', t('groups.tab.members')],
                ...(current.can_manage
                  ? [['requests', t('groups.tab.requests')] as [typeof tab, string]]
                  : []),
              ] as [typeof tab, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
                className={cn(
                  '-mb-px shrink-0 border-b-2 px-2.5 py-2 text-[13px] font-medium transition-colors sm:px-3 sm:text-sm',
                  tab === key
                    ? 'border-[color:var(--accent)] text-[color:var(--text)]'
                    : 'border-transparent text-muted hover:text-[color:var(--text)]',
                )}
              >
                {label}
                {key === 'requests' && (requests.data?.length ?? 0) > 0 ? (
                  <span className="ms-1 rounded-full bg-[color:var(--accent)] px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {requests.data?.length}
                  </span>
                ) : null}
              </button>
            ))}
          </nav>
        </div>
      </header>

      {tab === 'discussion' ? (
        <>
          {current.is_member ? (
            <form
              className="rounded-2xl border bg-surface p-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (body.trim()) post.mutate();
              }}
            >
              <textarea
                value={body}
                onChange={(event) => setBody(event.target.value)}
                className="input min-h-20"
                placeholder={t('groups.postPlaceholder')}
                maxLength={5000}
                dir="auto"
              />
              <div className="mt-2 flex justify-end">
                <Button type="submit" size="sm" disabled={!body.trim()} loading={post.isPending}>
                  {t('groups.post')}
                </Button>
              </div>
            </form>
          ) : null}

          <section className="space-y-3">
            {posts.isLoading ? (
              <Skeleton className="h-32 w-full rounded-2xl" />
            ) : (posts.data?.items.length ?? 0) === 0 ? (
              <EmptyState
                icon={<Users className="h-6 w-6" />}
                title={t('groups.noPosts')}
                body={t('groups.noPostsBody')}
              />
            ) : (
              posts.data?.items.map((item) => (
                <PostCard
                  key={item.id}
                  post={item}
                  avatarUrl={item.author.avatar_url}
                  displayName={item.author.display_name}
                  onRemoved={refresh}
                />
              ))
            )}
          </section>
        </>
      ) : null}

      {tab === 'about' ? (
        <section className="space-y-4 rounded-2xl border bg-surface p-5">
          <div>
            <h2 className="text-sm font-semibold">{t('groups.aboutTitle')}</h2>
            <p className="mt-1 whitespace-pre-line text-sm text-muted" dir="auto">
              {current.description || t('groups.noDescription')}
            </p>
          </div>
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted">{t('groups.privacyTitle')}</dt>
              <dd>{current.privacy === 'private' ? t('groups.private') : t('groups.public')}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">{t('groups.createdTitle')}</dt>
              <dd>{formatDate(current.created_at)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">{t('groups.membersTitle')}</dt>
              <dd>{current.member_count}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">{t('groups.yourRole')}</dt>
              <dd>{current.my_role ? t(`groups.role.${current.my_role}` as const) : t('groups.notMember')}</dd>
            </div>
          </dl>
          {current.rules ? (
            <div className="rounded-xl bg-surface-2 p-3">
              <h3 className="text-sm font-semibold">{t('groups.rules')}</h3>
              <p className="mt-2 whitespace-pre-line text-sm text-muted" dir="auto">
                {current.rules}
              </p>
            </div>
          ) : null}
        </section>
      ) : null}

      {tab === 'members' ? (
        <section className="rounded-2xl border bg-surface p-4">
          <h2 className="mb-3 text-sm font-semibold">{t('groups.membersTitle')}</h2>
          <ul className="flex flex-wrap gap-3">
            {members.data?.items.map((member) => (
              <li key={member.user.id} className="flex items-center gap-2 rounded-xl bg-surface-2 px-2 py-1.5">
                <Avatar src={member.user.avatar_url} name={member.user.display_name} size="sm" />
                <Link to={`/u/${member.user.username}`} className="text-sm">
                  {member.user.display_name}
                </Link>
                {member.role !== 'member' ? (
                  <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] font-semibold text-muted">
                    {t(`groups.role.${member.role}` as const)}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {tab === 'requests' && current.can_manage ? (
        <section className="rounded-2xl border bg-surface p-4">
          <h2 className="mb-2 text-sm font-semibold">{t('groups.requests')}</h2>
          {requests.data && requests.data.length > 0 ? (
            <ul className="space-y-2">
              {requests.data.map((request) => (
                <li key={request.id} className="flex items-center gap-2">
                  <Avatar src={request.user.avatar_url} name={request.user.display_name} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{request.user.display_name}</p>
                    {request.message ? (
                      <p className="truncate text-xs text-muted" dir="auto">
                        {request.message}
                      </p>
                    ) : null}
                  </div>
                  <Button
                    size="sm"
                    onClick={async () => {
                      await api.groups.approve(current.id, request.id);
                      refresh();
                    }}
                  >
                    <Check className="h-4 w-4" />
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      await api.groups.decline(current.id, request.id);
                      refresh();
                    }}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">{t('groups.noRequests')}</p>
          )}
        </section>
      ) : null}

      <ManageGroupModal
        open={managing}
        onClose={() => setManaging(false)}
        group={current}
        onSaved={refresh}
      />
    </div>
  );
}

function ManageGroupModal({
  open,
  onClose,
  group,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  group: Group;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const [name, setName] = useState(group.name);
  const [description, setDescription] = useState(group.description ?? '');
  const [rules, setRules] = useState(group.rules ?? '');
  const [privacy, setPrivacy] = useState<GroupPrivacy>(group.privacy);
  const [uploading, setUploading] = useState<'avatar' | 'cover' | null>(null);

  const upload = async (kind: 'avatar' | 'cover', file: File) => {
    setUploading(kind);
    try {
      const media = await api.content.uploadAttachment(file);
      await api.groups.update(group.id, kind === 'avatar' ? { avatar_id: media.id } : { cover_id: media.id });
      toast.push(t(kind === 'avatar' ? 'groups.avatarSaved' : 'groups.coverSaved'), 'success');
      onSaved();
    } catch (error) {
      toast.push(error instanceof ApiError ? error.message : t('groups.error'), 'error');
    } finally {
      setUploading(null);
    }
  };

  const save = useMutation({
    mutationFn: () => api.groups.update(group.id, { name, description: description || null, rules: rules || null, privacy }),
    onSuccess: () => {
      toast.push(t('groups.saved'), 'success');
      onSaved();
      onClose();
    },
    onError: (error) => toast.push(error instanceof ApiError ? error.message : t('groups.error'), 'error'),
  });

  const remove = useMutation({
    mutationFn: () => api.groups.remove(group.id),
    onSuccess: () => {
      toast.push(t('groups.deleted'), 'success');
      window.location.assign('/groups');
    },
    onError: (error) => toast.push(error instanceof ApiError ? error.message : t('groups.error'), 'error'),
  });

  return (
    <Modal open={open} onClose={onClose} title={t('groups.manage')}>
      <div className="mb-4 space-y-3">
        <div>
          <span className="mb-1 block text-xs font-semibold text-muted">{t('groups.cover')}</span>
          <label className="group relative block h-28 cursor-pointer overflow-hidden rounded-xl border">
            {group.cover ? (
              <img src={group.cover.url} alt="" className="h-full w-full object-cover" />
            ) : (
              <GroupCover group={group} />
            )}
            <span className="absolute inset-0 grid place-items-center bg-black/45 text-xs font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100">
              {uploading === 'cover' ? t('common.saving') : t('groups.changeCover')}
            </span>
            <input
              type="file"
              aria-hidden="true"
              accept="image/*"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void upload('cover', file);
                event.target.value = '';
              }}
            />
          </label>
        </div>
        <div>
          <span className="mb-1 block text-xs font-semibold text-muted">{t('groups.avatar')}</span>
          <label className="group relative block h-20 w-20 cursor-pointer overflow-hidden rounded-full border">
            {group.avatar ? (
              <img src={group.avatar.url} alt="" className="h-full w-full object-cover" />
            ) : (
              <span className="grid h-full w-full place-items-center bg-surface-2 text-sm font-bold text-muted">
                {group.name.slice(0, 2).toUpperCase()}
              </span>
            )}
            <span className="absolute inset-0 grid place-items-center bg-black/45 text-[10px] font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100">
              {uploading === 'avatar' ? t('common.saving') : t('groups.changeAvatar')}
            </span>
            <input
              type="file"
              aria-hidden="true"
              accept="image/*"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void upload('avatar', file);
                event.target.value = '';
              }}
            />
          </label>
        </div>
      </div>
      <div className="space-y-3">
        <label className="block">
          <span className="label">{t('groups.name')}</span>
          <input value={name} onChange={(event) => setName(event.target.value)} className="input" dir="auto" />
        </label>
        <label className="block">
          <span className="label">{t('groups.description')}</span>
          <textarea value={description} onChange={(event) => setDescription(event.target.value)} className="input min-h-20" dir="auto" />
        </label>
        <label className="block">
          <span className="label">{t('groups.rules')}</span>
          <textarea value={rules} onChange={(event) => setRules(event.target.value)} className="input min-h-24" dir="auto" />
        </label>
        <label className="block">
          <span className="label">{t('groups.privacy')}</span>
          <select value={privacy} onChange={(event) => setPrivacy(event.target.value as GroupPrivacy)} className="input">
            <option value="public">{t('groups.publicOption')}</option>
            <option value="private">{t('groups.privateOption')}</option>
          </select>
        </label>
        <InviteSection group={group} />

        <div className="flex justify-between gap-2">
          <Button
            variant="danger"
            onClick={() => {
              if (window.confirm(t('groups.confirmDelete'))) remove.mutate();
            }}
            loading={remove.isPending}
          >
            {t('groups.delete')}
          </Button>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => save.mutate()} loading={save.isPending}>
              {t('common.save')}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export type { GroupRole };


/**
 * A private group has no public page, so an invite link is the only way someone outside
 * can find it and ask to join. The token is shown once, right after it is created.
 */
function InviteSection({ group }: { group: Group }) {
  const { t } = useI18n();
  const toast = useToast();
  const [created, setCreated] = useState<{ id: string; url: string } | null>(null);

  const create = useMutation({
    mutationFn: () => api.groups.createInvite(group.id),
    onSuccess: (invite) => {
      setCreated({ id: invite.id, url: `${window.location.origin}/join/${invite.token}` });
    },
    onError: (error) => toast.push(error instanceof ApiError ? error.message : t('groups.error'), 'error'),
  });

  const revoke = useMutation({
    mutationFn: (inviteId: string) => api.groups.revokeInvite(group.id, inviteId),
    onSuccess: () => {
      setCreated(null);
      toast.push(t('invite.revoked'), 'success');
    },
    onError: (error) => toast.push(error instanceof ApiError ? error.message : t('groups.error'), 'error'),
  });

  return (
    <div className="rounded-xl border p-3">
      <p className="text-sm font-semibold">{t('invite.title')}</p>
      <p className="mt-1 text-xs text-muted">{t('invite.hint')}</p>
      {created ? (
        <div className="mt-2 space-y-2">
          <input readOnly value={created.url} className="input text-xs" onFocus={(event) => event.currentTarget.select()} />
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(created.url);
                  toast.push(t('common.copied'), 'success');
                } catch {
                  toast.push(created.url, 'success');
                }
              }}
            >
              <Copy className="h-3.5 w-3.5" />
              {t('common.copy')}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => revoke.mutate(created.id)} loading={revoke.isPending}>
              {t('invite.revoke')}
            </Button>
          </div>
        </div>
      ) : (
        <Button size="sm" variant="secondary" className="mt-2" onClick={() => create.mutate()} loading={create.isPending}>
          <Link2 className="h-3.5 w-3.5" />
          {t('invite.create')}
        </Button>
      )}
    </div>
  );
}
