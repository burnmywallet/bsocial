import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowLeft, Check, Paperclip, Plus, Reply, Send, Smile, Sticker, X } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { Skeleton } from '@/components/ui/Skeleton';
import { useI18n } from '@/i18n';
import { useAuth } from '@/features/auth/AuthProvider';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';
import type { ConversationOut, MessageOut, Sticker as StickerType } from '@/lib/types';
import { StickerImage } from '@/features/stickers/StickerImage';
import { StickerPicker } from '@/features/stickers/StickerPicker';
import { EmojiPicker } from './EmojiPicker';
import { useMessagesSocket, type LiveMessage, type SocketEvent } from './useMessagesSocket';

export function MessagesPage() {
  const { t, lang, formatDateTime } = useI18n();
  const { user, status } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  // The message this draft answers, if any. Cleared on send or cancel.
  const [replyTo, setReplyTo] = useState<MessageOut | null>(null);
  const [typingFrom, setTypingFrom] = useState<string | null>(null);
  const [live, setLive] = useState<LiveMessage[]>([]);
  const [picking, setPicking] = useState(false);
  const [pane, setPane] = useState<'list' | 'thread'>('list');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [stickerOpen, setStickerOpen] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const emojiButton = useRef<HTMLButtonElement | null>(null);
  const stickerButton = useRef<HTMLButtonElement | null>(null);
  const attachInput = useRef<HTMLInputElement | null>(null);
  const draftInput = useRef<HTMLInputElement | null>(null);

  const inbox = useQuery({ queryKey: ['conversations'], queryFn: () => api.conversations.list(30) });
  const catalogue = useQuery({ queryKey: ['stickers'], queryFn: () => api.stickers.list(), staleTime: Infinity });
  const requests = useQuery({
    queryKey: ['message-requests', 'incoming'],
    queryFn: () => api.conversations.requests('incoming', 20),
  });
  const sent = useQuery({
    queryKey: ['message-requests', 'outgoing'],
    queryFn: () => api.conversations.requests('outgoing', 20),
  });

  // A pending request is not in the inbox, but it must still open in this pane.
  const known = useMemo(() => {
    const seen = new Set<string>();
    return [...(requests.data?.items ?? []), ...(sent.data?.items ?? []), ...(inbox.data?.items ?? [])].filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  }, [requests.data, sent.data, inbox.data]);

  const active = activeId ?? inbox.data?.items[0]?.id ?? null;
  const listed = known.find((item) => item.id === active) ?? null;
  // A thread the user just started (or a request) may not be in either list yet.
  const fetched = useQuery({
    queryKey: ['conversation', active],
    queryFn: () => api.conversations.get(active!),
    enabled: Boolean(active) && listed === null,
  });
  const conversation = listed ?? fetched.data ?? null;
  const hasThreads = known.length > 0;
  const isRequest = conversation?.request_status === 'requested';
  const requestIsMine = Boolean(isRequest && conversation?.requested_by === user?.id);

  const messages = useQuery({
    queryKey: ['messages', active],
    queryFn: () => api.conversations.messages(active!, { limit: 50 }),
    enabled: Boolean(active),
  });

  const onEvent = (event: SocketEvent) => {
    if (event.type === 'typing' && event.conversation_id === active && event.user_id !== user?.id) {
      setTypingFrom(event.user_id ?? null);
      window.setTimeout(() => setTypingFrom(null), 2500);
      return;
    }
    if (event.type === 'message.created' && event.message) {
      if (event.message.conversation_id === active) {
        setLive((current) =>
          current.some((item) => item.id === event.message!.id) ? current : [...current, event.message!],
        );
      }
      void queryClient.invalidateQueries({ queryKey: ['conversations'] });
      if (event.message.conversation_id === active && event.message.sender_id !== user?.id) {
        void api.conversations.markRead(active!);
      }
    }
  };
  const { connected, send } = useMessagesSocket(onEvent, status === 'authenticated');

  useEffect(() => {
    setLive([]);
    setTypingFrom(null);
    if (active) void api.conversations.markRead(active);
  }, [active]);

  const decide = useMutation({
    mutationFn: async ({ id, accept }: { id: string; accept: boolean }) => {
      if (accept) await api.conversations.accept(id);
      else await api.conversations.decline(id);
    },
    onSuccess: (_result, variables) => {
      toast.push(t(variables.accept ? 'messages.requestAccepted' : 'messages.requestDeclined'), 'success');
      if (!variables.accept) setActiveId(null);
      void queryClient.invalidateQueries({ queryKey: ['conversation', variables.id] });
      void queryClient.invalidateQueries({ queryKey: ['conversations'] });
      void queryClient.invalidateQueries({ queryKey: ['message-requests'] });
    },
    onError: () => toast.push(t('messages.requestError'), 'error'),
  });

  const sendMessage = useMutation({
    mutationFn: (input: { body: string; mediaId?: string | null; stickerId?: string | null }) =>
      api.conversations.send(active!, input.body, input.mediaId ?? null, input.stickerId ?? null, replyTo?.id ?? null),
    onSuccess: () => {
      setDraft('');
      setReplyTo(null);
      // The server also echoes the message over the socket; refetching keeps the
      // thread correct even when the socket is reconnecting.
      void queryClient.invalidateQueries({ queryKey: ['messages', active] });
      void queryClient.invalidateQueries({ queryKey: ['conversations'] });
      void queryClient.invalidateQueries({ queryKey: ['message-requests'] });
    },
    onError: () => toast.push(t('messages.error'), 'error'),
  });

  const stored = messages.data?.items ?? [];
  const shown = useMemo(() => {
    const seen = new Set(stored.map((item) => item.id));
    return [...stored, ...live.filter((item) => !seen.has(item.id))];
  }, [stored, live]);

  // A requester may send a single message until the recipient accepts.
  const mineCount = shown.filter((message) =>
    'is_mine' in message ? message.is_mine : message.sender_id === user?.id,
  ).length;
  const canWrite = !isRequest || (requestIsMine && mineCount === 0);

  function openConversation(id: string) {
    setActiveId(id);
    setPane('thread');
  }

  function insertEmoji(emoji: string) {
    const field = draftInput.current;
    if (!field) {
      setDraft((current) => current + emoji);
      return;
    }
    const start = field.selectionStart ?? draft.length;
    const end = field.selectionEnd ?? draft.length;
    setDraft(draft.slice(0, start) + emoji + draft.slice(end));
    requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(start + emoji.length, start + emoji.length);
    });
  }

  async function attachFile(file: File) {
    if (!active) return;
    setAttaching(true);
    try {
      const media = await api.content.uploadAttachment(file);
      sendMessage.mutate({ body: draft.trim(), mediaId: media.id });
    } catch (error) {
      toast.push(error instanceof ApiError ? error.message : t('messages.error'), 'error');
    } finally {
      setAttaching(false);
    }
  }

  function sendSticker(sticker: StickerType) {
    setStickerOpen(false);
    sendMessage.mutate({ body: '', stickerId: sticker.id });
  }

  function label(item: ConversationOut): string {
    if (item.title) return item.title;
    const other = item.participants.find((person) => person.id !== user?.id);
    return other?.display_name ?? t('messages.title');
  }

  return (
    <div className="space-y-4">
      <NewMessageModal
        open={picking}
        onClose={() => setPicking(false)}
        onStarted={(started) => {
          setPicking(false);
          setActiveId(started.id);
          if (started.request_status === 'requested') toast.push(t('messages.requestSent'), 'success');
          void queryClient.invalidateQueries({ queryKey: ['conversations'] });
          void queryClient.invalidateQueries({ queryKey: ['message-requests'] });
        }}
      />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="sr-only text-xl font-bold lg:not-sr-only">{t('messages.title')}</h1>
          <p className="mt-1 text-sm text-muted">{t('messages.subtitle')}</p>
        </div>
        {hasThreads ? (
          <Button size="sm" onClick={() => setPicking(true)}>
            <Plus className="h-4 w-4" />
            {t('messages.newMessage')}
          </Button>
        ) : null}
      </header>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_1fr] xl:grid-cols-[320px_1fr_260px]">
        <section className={cn('card divide-y overflow-hidden', pane === 'thread' ? 'hidden lg:block' : 'block')}>
          {(requests.data?.items.length ?? 0) > 0 ? (
            <div className="bg-surface-2/60">
              <p className="px-4 pt-3 text-[11px] font-bold uppercase tracking-wide text-muted">
                {t('messages.requests')} · {requests.data!.items.length}
              </p>
              <ul className="divide-y">
                {requests.data!.items.map((item) => {
                  const other = item.participants.find((person) => person.id !== user?.id);
                  return (
                    <li key={item.id} className={cn('px-3 py-2', item.id === active && 'bg-surface-2')}>
                      <button
                        type="button"
                        onClick={() => openConversation(item.id)}
                        className="flex w-full items-center gap-2 text-start"
                      >
                        <Avatar src={other?.avatar_url ?? null} name={label(item)} size="sm" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">{label(item)}</span>
                          <span className="block truncate text-[11px] text-muted">{t('messages.requestFrom')}</span>
                        </span>
                      </button>
                      <div className="mt-1.5 flex gap-2">
                        <Button
                          size="sm"
                          onClick={() => decide.mutate({ id: item.id, accept: true })}
                          loading={decide.isPending && decide.variables?.id === item.id && decide.variables.accept}
                        >
                          <Check className="h-3.5 w-3.5" />
                          {t('messages.accept')}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => decide.mutate({ id: item.id, accept: false })}
                          loading={decide.isPending && decide.variables?.id === item.id && !decide.variables.accept}
                        >
                          <X className="h-3.5 w-3.5" />
                          {t('messages.decline')}
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
          {(sent.data?.items.length ?? 0) > 0 ? (
            <div className="bg-surface-2/40">
              <p className="px-4 pt-3 text-[11px] font-bold uppercase tracking-wide text-muted">
                {t('messages.sentRequests')} · {sent.data!.items.length}
              </p>
              <ul className="pb-2">
                {sent.data!.items.map((item) => {
                  const other = item.participants.find((person) => person.id !== user?.id);
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => openConversation(item.id)}
                        className={cn(
                          'flex w-full items-center gap-2 px-3 py-2 text-start hover:bg-surface-2',
                          item.id === active && 'bg-surface-2',
                        )}
                      >
                        <Avatar src={other?.avatar_url ?? null} name={label(item)} size="sm" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">{label(item)}</span>
                          <span className="block truncate text-[11px] text-muted">{t('messages.waiting')}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
          {inbox.isLoading ? (
            <div className="space-y-3 p-4">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : (inbox.data?.items.length ?? 0) === 0 ? (
            <div className="p-5">
              <EmptyState
                title={t('messages.empty')}
                body={t('messages.emptyBody')}
                action={
                  <Button size="sm" onClick={() => setPicking(true)}>
                    <Plus className="h-4 w-4" />
                    {t('messages.newMessage')}
                  </Button>
                }
              />
            </div>
          ) : (
            inbox.data!.items.map((item) => {
              const other = item.participants.find((person) => person.id !== user?.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => openConversation(item.id)}
                  className={cn(
                    'flex w-full items-center gap-3 px-4 py-3 text-start hover:bg-surface-2',
                    item.id === active && 'bg-surface-2',
                  )}
                >
                  <Avatar src={other?.avatar_url ?? null} name={label(item)} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold">{label(item)}</span>
                      {item.unread > 0 ? (
                        <span className="rounded-full bg-[color:var(--primary)] px-1.5 text-[10px] font-bold text-white">
                          {item.unread}
                        </span>
                      ) : null}
                    </span>
                    <span className="block truncate text-xs text-muted">
                      {item.last_message?.body || '—'}
                    </span>
                  </span>
                </button>
              );
            })
          )}
        </section>

        {!conversation && !hasThreads ? null : (
        <section className={cn('card flex min-h-[520px] flex-col', pane === 'list' ? 'hidden lg:flex' : 'flex')}>
          {!conversation ? (
            // With threads to choose from, the empty pane says what to do next.
            <div className="flex flex-1 items-center justify-center p-6">
              <EmptyState title={t('messages.pick')} />
            </div>
          ) : (
            <>
              <header className="flex items-center justify-between gap-2 border-b px-4 py-3">
                <div className="flex min-w-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPane('list')}
                    className="btn btn-ghost btn-sm lg:hidden"
                    aria-label={t('messages.back')}
                  >
                    <ArrowLeft className="h-4 w-4 rtl:rotate-180" />
                  </button>
                  <Avatar
                    src={conversation.participants.find((person) => person.id !== user?.id)?.avatar_url ?? null}
                    name={label(conversation)}
                    size="sm"
                  />
                  <div>
                    <p className="text-sm font-semibold">{label(conversation)}</p>
                    <p className="text-[11px] text-muted">
                      {typingFrom ? t('messages.typing') : connected ? t('messages.online') : t('messages.offline')}
                    </p>
                  </div>
                </div>
                <Link to="/friends" className="hidden text-xs link lg:inline">
                  {t('messages.start')}
                </Link>
              </header>

              {isRequest ? (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-surface-2 px-4 py-2.5">
                  <p className="text-xs text-muted">
                    {requestIsMine ? t('messages.requestMine') : t('messages.requestWaiting')}
                  </p>
                  {requestIsMine ? null : (
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        onClick={() => decide.mutate({ id: conversation.id, accept: true })}
                        loading={decide.isPending && decide.variables?.accept}
                      >
                        <Check className="h-3.5 w-3.5" />
                        {t('messages.accept')}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => decide.mutate({ id: conversation.id, accept: false })}
                        loading={decide.isPending && decide.variables?.accept === false}
                      >
                        <X className="h-3.5 w-3.5" />
                        {t('messages.decline')}
                      </Button>
                    </div>
                  )}
                </div>
              ) : null}

              <div className="flex-1 space-y-2 overflow-y-auto px-4 py-3">
                {messages.isLoading ? <Skeleton className="h-16 w-full" /> : null}
                {shown.map((message, index) => {
                  const mine = 'is_mine' in message ? message.is_mine : message.sender_id === user?.id;
                  const body = message.body;
                  const media = 'media' in message ? message.media : null;
                  const stickerId = message.sticker_id ?? null;
                  const sticker = stickerId
                    ? (catalogue.data?.items.find((entry) => entry.id === stickerId) ?? null)
                    : null;
                  const day = new Date(message.created_at).toDateString();
                  const previous = index > 0 ? new Date(shown[index - 1].created_at).toDateString() : null;
                  return (
                    <div key={message.id} className="space-y-2">
                      {day !== previous ? (
                        <p className="py-1 text-center text-[11px] font-semibold text-muted">
                          {new Intl.DateTimeFormat(lang, { weekday: 'long', day: 'numeric', month: 'short' }).format(
                            new Date(message.created_at),
                          )}
                        </p>
                      ) : null}
                      <div className={cn('group flex items-end gap-1', mine ? 'justify-end' : 'justify-start')}>
                        <button
                          type="button"
                          onClick={() => {
                            setReplyTo(message as MessageOut);
                            draftInput.current?.focus();
                          }}
                          aria-label={t('messages.reply')}
                          title={t('messages.reply')}
                          className={cn(
                            'mb-1 grid h-7 w-7 shrink-0 place-items-center rounded-full text-muted transition hover:bg-surface-2 hover:text-text sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100',
                            mine ? 'order-first' : 'order-last',
                          )}
                        >
                          <Reply className="h-3.5 w-3.5 rtl:-scale-x-100" />
                        </button>
                        <div
                          className={cn(
                            'max-w-[80%] rounded-2xl px-3 py-2 text-sm',
                            sticker ? 'bg-transparent p-0' : mine ? 'bg-[color:var(--primary)] text-white' : 'bg-surface-2',
                          )}
                        >
                          {sticker ? (
                            <StickerImage sticker={sticker} />
                          ) : media ? (
                            media.kind === 'image' || (media.mime_type ?? '').startsWith('image/') ? (
                              <img src={media.url} alt="" className="mb-1 max-h-64 rounded-xl object-contain" />
                            ) : (
                              <a href={media.url} target="_blank" rel="noreferrer" className="underline">
                                {t('messages.attachment')}
                              </a>
                            )
                          ) : null}
                          {'reply_to' in message && message.reply_to ? (
                            <div
                              className={cn(
                                'mb-1 rounded-lg border-s-2 px-2 py-1 text-[11px]',
                                mine
                                  ? 'border-white/60 bg-white/15 text-white/85'
                                  : 'border-[color:var(--primary)] bg-surface text-muted',
                              )}
                            >
                              <span className="block font-semibold" dir="auto">
                                <bdi className="handle">@{message.reply_to.sender_username}</bdi>
                              </span>
                              <span className="block truncate" dir="auto">
                                {message.reply_to.excerpt}
                              </span>
                            </div>
                          ) : null}
                          {body ? <p dir="auto" className="whitespace-pre-wrap break-words">{body}</p> : null}
                          <time className="mt-1 block text-[10px] opacity-70" dateTime={message.created_at}>
                            {formatDateTime(message.created_at)}
                          </time>
                        </div>
                      </div>
                    </div>
                  );
                })}
                {shown.length === 0 && !messages.isLoading ? (
                  <p className="py-6 text-center text-xs text-muted">{t('messages.placeholder')}</p>
                ) : null}
              </div>

              {replyTo ? (
                <div className="flex items-start gap-2 border-t px-3 py-2 text-xs">
                  <div className="min-w-0 flex-1 border-s-2 border-[color:var(--primary)] ps-2">
                    <p className="font-semibold">{t('messages.replyingTo', { name: replyTo.sender.display_name })}</p>
                    <p className="truncate text-muted" dir="auto">
                      {replyTo.body || t('messages.attachment')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTo(null)}
                    aria-label={t('messages.cancelReply')}
                    className="grid h-7 w-7 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-text"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ) : null}

              <form
                className="flex items-center gap-1.5 border-t px-3 py-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  const text = draft.trim();
                  if (!text || !canWrite) return;
                  sendMessage.mutate({ body: text });
                }}
              >
                <input
                  ref={attachInput}
                  type="file"
                  aria-hidden="true"
                  className="hidden"
                  accept="image/*,video/*"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (file) void attachFile(file);
                  }}
                />
                <div className="relative flex items-center gap-1">
                  <button
                    ref={emojiButton}
                    type="button"
                    className="btn btn-ghost btn-sm"
                    aria-label={t('messages.emoji')}
                    aria-expanded={emojiOpen}
                    disabled={!canWrite}
                    onClick={() => {
                      setEmojiOpen((open) => !open);
                      setStickerOpen(false);
                    }}
                  >
                    <Smile className="h-4 w-4" />
                  </button>
                  <button
                    ref={stickerButton}
                    type="button"
                    className="btn btn-ghost btn-sm"
                    aria-label={t('messages.sticker')}
                    aria-expanded={stickerOpen}
                    disabled={!canWrite}
                    onClick={() => {
                      setStickerOpen((open) => !open);
                      setEmojiOpen(false);
                    }}
                  >
                    <Sticker className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    aria-label={t('messages.attach')}
                    disabled={!canWrite || attaching}
                    onClick={() => attachInput.current?.click()}
                  >
                    <Paperclip className="h-4 w-4" />
                  </button>
                  {emojiOpen ? (
                    <EmojiPicker
                      onSelect={(emoji) => insertEmoji(emoji)}
                      onClose={() => setEmojiOpen(false)}
                      ignoreRef={emojiButton}
                    />
                  ) : null}
                  {stickerOpen ? (
                    <StickerPicker
                      onSelect={sendSticker}
                      onClose={() => setStickerOpen(false)}
                      ignoreRef={stickerButton}
                    />
                  ) : null}
                </div>
                <input
                  ref={draftInput}
                  className="input flex-1 py-1.5 text-sm disabled:opacity-60"
                  placeholder={canWrite ? t('messages.placeholder') : t('messages.requestWaiting')}
                  value={draft}
                  maxLength={4000}
                  disabled={!canWrite}
                  onChange={(event) => {
                    setDraft(event.target.value);
                    if (active) send({ type: 'typing', conversation_id: active });
                  }}
                />
                <Button
                  type="submit"
                  size="sm"
                  loading={sendMessage.isPending}
                  disabled={!canWrite || !draft.trim()}
                  aria-label={t('messages.send')}
                >
                  <Send className="h-3.5 w-3.5 rtl:rotate-180" />
                </Button>
              </form>
            </>
          )}
        </section>
        )}

        {/* The third column: who this is, and the one thing worth doing from here. */}
        {conversation ? (
          <aside className="card hidden h-fit p-4 xl:block">
            <h2 className="text-[11px] font-semibold uppercase tracking-wide text-muted">{t('messages.details')}</h2>
            <div className="mt-3 flex flex-col items-center text-center">
              <Avatar
                src={conversation.participants.find((person) => person.id !== user?.id)?.avatar_url ?? null}
                name={label(conversation)}
                size="lg"
              />
              <p className="mt-2 text-sm font-semibold">{label(conversation)}</p>
              {conversation.kind === 'direct' ? (
                <p className="text-xs text-muted">
                  <bdi className="handle">@{conversation.participants.find((person) => person.id !== user?.id)?.username}</bdi>
                </p>
              ) : (
                <p className="text-xs text-muted">
                  {t('messages.members', { count: conversation.participants.length })}
                </p>
              )}
              {conversation.kind === 'direct' ? (
                <Link
                  to={`/u/${conversation.participants.find((person) => person.id !== user?.id)?.username}`}
                  className="btn btn-secondary btn-sm mt-3"
                >
                  {t('messages.openProfile')}
                </Link>
              ) : null}
            </div>
            <dl className="mt-4 space-y-2 border-t pt-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted">{t('messages.status')}</dt>
                <dd className="font-semibold">{connected ? t('messages.online') : t('messages.offline')}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted">{t('messages.requestState')}</dt>
                <dd className="font-semibold">
                  {isRequest ? t('messages.requestWaiting') : t('messages.accepted')}
                </dd>
              </div>
            </dl>
          </aside>
        ) : null}
      </div>
    </div>
  );
}


/**
 * Starting a conversation needs a person, not a conversation id.
 *
 * The list comes from the ordinary people endpoint, so the same visibility rules apply as
 * everywhere else; the server decides whether a thread may exist at all (not yourself, an
 * active account, no block) and reuses an existing direct thread instead of duplicating it.
 */
function NewMessageModal({
  open,
  onClose,
  onStarted,
}: {
  open: boolean;
  onClose: () => void;
  onStarted: (conversation: ConversationOut) => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const { user } = useAuth();
  const [query, setQuery] = useState('');

  const people = useQuery({
    queryKey: ['message-people', query],
    queryFn: () => api.users.list({ q: query || undefined, limit: 10 }),
    enabled: open,
  });

  const start = useMutation({
    mutationFn: (username: string) => api.conversations.start(username),
    onSuccess: (conversation) => onStarted(conversation),
    onError: (error) => toast.push(error instanceof ApiError ? error.message : t('messages.error'), 'error'),
  });

  const items = (people.data?.items ?? []).filter((person) => person.id !== user?.id);

  return (
    <Modal open={open} onClose={onClose} title={t('messages.newMessage')}>
      <div className="space-y-3">
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('messages.searchPeople')}
          className="input"
          dir="auto"
          maxLength={80}
        />
        {people.isLoading ? (
          <Skeleton className="h-12 w-full" />
        ) : items.length === 0 ? (
          <p className="py-3 text-sm text-muted">{t('messages.noPeople')}</p>
        ) : (
          <ul className="max-h-72 divide-y overflow-y-auto rounded-xl border">
            {items.map((person) => (
              <li key={person.id}>
                <button
                  type="button"
                  onClick={() => start.mutate(person.username)}
                  className="flex w-full items-center gap-3 px-3 py-2.5 text-start hover:bg-surface-2"
                >
                  <Avatar src={person.avatar_url} name={person.display_name} size="sm" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold">{person.display_name}</span>
                    <span className="block truncate text-xs text-muted"><bdi className="handle">@{person.username}</bdi></span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
