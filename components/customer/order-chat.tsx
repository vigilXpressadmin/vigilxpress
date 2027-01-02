'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { MessageCircle, RefreshCw, Send, X } from 'lucide-react';
import { createClient, type SupabaseBrowserClient } from '@/lib/supabase/client';
import type { OrderChatMessage } from '@/types/supabase';

function isChatMessage(value: unknown): value is OrderChatMessage {
  if (typeof value !== 'object' || value === null) return false;
  if (!('id' in value) || !('order_group_id' in value) || !('sender_id' in value) || !('body' in value) || !('created_at' in value)) {
    return false;
  }
  return typeof value.id === 'string'
    && typeof value.order_group_id === 'string'
    && typeof value.sender_id === 'string'
    && typeof value.body === 'string'
    && typeof value.created_at === 'string';
}

function mergeMessages(current: OrderChatMessage[], incoming: OrderChatMessage[]) {
  const messages = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) messages.set(message.id, message);
  return [...messages.values()]
    .sort((left, right) => left.created_at.localeCompare(right.created_at))
    .slice(-100);
}

export function OrderChat({
  orderGroupId,
  userId,
  initialClosed,
  triggerPlacement = 'sticky',
}: {
  orderGroupId: string;
  userId: string;
  initialClosed: boolean;
  triggerPlacement?: 'sticky' | 'inline';
}) {
  const [open, setOpen] = useState(false);
  const [closed, setClosed] = useState(initialClosed);
  const [unread, setUnread] = useState(false);
  const [messages, setMessages] = useState<OrderChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [sendError, setSendError] = useState(false);
  const [sending, setSending] = useState(false);
  const [connected, setConnected] = useState(false);
  const [online, setOnline] = useState(true);
  const [clientReady, setClientReady] = useState(false);
  const [reload, setReload] = useState(0);
  const clientRef = useRef<SupabaseBrowserClient | null>(null);
  const sendingRef = useRef(false);
  const openRef = useRef(false);
  const router = useRouter();
  const readStateKey = `order-chat-read:${userId}:${orderGroupId}`;

  useEffect(() => {
    setClosed(initialClosed);
  }, [initialClosed]);

  useEffect(() => {
    setOnline(navigator.onLine);
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    clientRef.current = null;
    setClientReady(false);
    let client: SupabaseBrowserClient;
    try {
      client = createClient();
    } catch (error) {
      console.error('Unable to initialize order chat:', error);
      setLoadError(true);
      setLoading(false);
      setConnected(false);
      return;
    }
    clientRef.current = client;
    setClientReady(true);

    const loadMessages = async () => {
      setLoading(true);
      setLoadError(false);
      try {
        const { data, error } = await client
          .from('order_chat_messages')
          .select('id, order_group_id, sender_id, body, created_at')
          .eq('order_group_id', orderGroupId)
          .order('created_at', { ascending: false })
          .limit(100);
        if (cancelled) return;
        if (error) {
          setLoadError(true);
        } else {
          const loadedMessages = (data || []).reverse();
          let lastReadAt: string | null = null;
          try {
            lastReadAt = window.localStorage.getItem(readStateKey);
          } catch (storageError) {
            console.warn('Unable to read order chat state:', storageError);
          }
          if (!openRef.current) {
            const lastReadTime = lastReadAt ? Date.parse(lastReadAt) : Number.NEGATIVE_INFINITY;
            setUnread(loadedMessages.some((message) => (
              message.sender_id !== userId && Date.parse(message.created_at) > lastReadTime
            )));
          }
          setMessages((current) => mergeMessages(current, loadedMessages));
        }
      } catch (error) {
        if (!cancelled) {
          console.error('Unable to load order chat messages:', error);
          setLoadError(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    const channel = client
      .channel(`order-chat-${orderGroupId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'order_chat_messages',
          filter: `order_group_id=eq.${orderGroupId}`,
        },
        (payload) => {
          const message = payload.new;
          if (!isChatMessage(message)) {
            setLoadError(true);
            return;
          }
          if (message.sender_id !== userId && !openRef.current) setUnread(true);
          setMessages((current) => mergeMessages(current, [message]));
        }
      )
    if (triggerPlacement === 'sticky') {
      channel.on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'orders',
          filter: `order_group_id=eq.${orderGroupId}`,
        },
        () => router.refresh()
      );
    }
    channel.subscribe((status) => {
      setConnected(status === 'SUBSCRIBED');
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        setLoadError(true);
      }
    });

    void loadMessages();
    return () => {
      cancelled = true;
      clientRef.current = null;
      void client.removeChannel(channel);
    };
  }, [orderGroupId, readStateKey, reload, router, triggerPlacement, userId]);

  useEffect(() => {
    if (!open || !messages.length) return;
    const latestMessage = messages[messages.length - 1];
    try {
      window.localStorage.setItem(readStateKey, latestMessage.created_at);
    } catch (storageError) {
      console.warn('Unable to save order chat state:', storageError);
    }
  }, [messages, open, readStateKey]);

  function openChat() {
    openRef.current = true;
    setUnread(false);
    setOpen(true);
  }

  function closeChat() {
    openRef.current = false;
    setOpen(false);
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = draft.trim();
    const client = clientRef.current;
    if (!body || body.length > 500 || !client || closed || sending || sendingRef.current || !online) return;

    sendingRef.current = true;
    setSending(true);
    setSendError(false);
    try {
      const { data, error } = await client
        .from('order_chat_messages')
        .insert({ order_group_id: orderGroupId, sender_id: userId, body })
        .select('id, order_group_id, sender_id, body, created_at')
        .single();
      if (error || !data) {
        setSendError(true);
      } else {
        setMessages((current) => mergeMessages(current, [data]));
        setDraft('');
      }
    } catch (error) {
      console.error('Unable to send order chat message:', error);
      setSendError(true);
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  return (
    <>
      <div className={triggerPlacement === 'sticky'
        ? 'fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-3xl px-4 sm:px-6'
        : 'w-full'}>
        <div className={`rounded-2xl border border-white/80 bg-white p-2 shadow-lg supports-[backdrop-filter:blur(12px)]:bg-white/90 supports-[backdrop-filter:blur(12px)]:backdrop-blur-md ${
          triggerPlacement === 'inline' ? 'shadow-sm' : ''
        }`}>
          <button
            type="button"
            onClick={openChat}
            aria-label={unread ? 'Open order chat, unread messages' : 'Open order chat'}
            className="relative flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-extrabold text-white hover:bg-brand-700"
          >
            <MessageCircle size={18} />
            Chat
            {unread && <span className="absolute right-3 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full bg-rose-500 ring-2 ring-white" />}
          </button>
        </div>
      </div>

      {open && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center">
          <button
            type="button"
            aria-label="Close order chat"
            onClick={closeChat}
            className="absolute inset-0 bg-ink/35"
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="order-chat-title"
            className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] mx-auto flex max-h-[78vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl border border-white/80 bg-white shadow-2xl supports-[backdrop-filter:blur(12px)]:bg-white/90 supports-[backdrop-filter:blur(12px)]:backdrop-blur-md"
            style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
          >
            <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
              <div className="min-w-0">
                <h2 id="order-chat-title" className="font-extrabold text-ink">Order chat</h2>
                <p className="mt-0.5 text-xs text-neutral-600">Messages with the store and accepted rider</p>
              </div>
              <button
                type="button"
                onClick={closeChat}
                className="grid min-h-12 min-w-12 shrink-0 place-items-center rounded-xl border border-line bg-white text-ink"
                aria-label="Close chat"
              >
                <X size={18} />
              </button>
            </header>

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4">
              {(!online || !connected) && (
                <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950" role="status">
                  {!online ? 'You are offline. Messages will reconnect when your connection returns.' : 'Live chat is reconnecting. New messages may be delayed.'}
                </p>
              )}

              {loadError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-950">
                  <p>We could not load the chat. Check your connection and try again.</p>
                  <button
                    type="button"
                    onClick={() => setReload((current) => current + 1)}
                    className="mt-2 inline-flex min-h-12 items-center gap-2 rounded-lg border border-rose-300 bg-white px-3 font-bold"
                  >
                    <RefreshCw size={15} />
                    Refresh chat
                  </button>
                </div>
              )}

              {loading ? (
                <p className="py-8 text-center text-sm text-neutral-600" role="status">Loading messages…</p>
              ) : !loadError && messages.length === 0 ? (
                <p className="py-8 text-center text-sm text-neutral-600">No messages yet. Send a message to the order team.</p>
              ) : (
                messages.map((message) => {
                  const mine = message.sender_id === userId;
                  return (
                    <div key={message.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                      <article className={`max-w-[85%] break-words rounded-2xl px-3 py-2.5 text-sm ${
                        mine ? 'bg-brand-600 text-white' : 'border border-line bg-white text-ink'
                      }`}>
                        <p className={`mb-1 text-[11px] font-bold ${mine ? 'text-white/80' : 'text-neutral-500'}`}>
                          {mine ? 'You' : 'Order team'}
                        </p>
                        <p className="whitespace-pre-wrap">{message.body}</p>
                        <time dateTime={message.created_at} className={`mt-1 block text-right text-[10px] ${mine ? 'text-white/75' : 'text-neutral-500'}`}>
                          {new Date(message.created_at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                        </time>
                      </article>
                    </div>
                  );
                })
              )}
              {sendError && (
                <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-950" role="alert">
                  Message not sent. Check your connection and try again.
                </p>
              )}
            </div>

            {closed ? (
              <p className="border-t border-line px-4 py-4 text-center text-sm font-semibold text-neutral-700">
                This chat is closed because delivery is complete.
              </p>
            ) : (
              <form onSubmit={(event) => void sendMessage(event)} className="border-t border-line bg-white/90 p-3">
                <div className="flex items-end gap-2">
                  <div className="min-w-0 flex-1">
                    <label className="sr-only" htmlFor="order-chat-message">Write a message</label>
                    <textarea
                      id="order-chat-message"
                      value={draft}
                      onChange={(event) => setDraft(event.target.value.slice(0, 500))}
                      maxLength={500}
                      rows={2}
                      placeholder="Write a message…"
                      disabled={!online || sending}
                      className="min-h-12 w-full resize-none rounded-xl border border-line bg-white px-3 py-2.5 text-sm text-ink outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 disabled:bg-soft"
                    />
                    <p className="mt-1 text-right text-[11px] text-neutral-500">{draft.length}/500</p>
                  </div>
                  <button
                    type="submit"
                    disabled={!draft.trim() || !online || !clientReady || sending}
                    className="inline-flex min-h-12 shrink-0 items-center gap-2 rounded-xl bg-brand-600 px-3 text-sm font-extrabold text-white disabled:opacity-50"
                  >
                    <Send size={16} />
                    <span className="sr-only sm:not-sr-only">{sending ? 'Sending' : 'Send'}</span>
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      )}
    </>
  );
}
