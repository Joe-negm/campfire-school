import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Send, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { DirectMessage, UserProfile } from '../types';

interface ContactItem extends UserProfile {
  unread_count?: number;
}

interface MessagesModalProps {
  currentUser: UserProfile;
  initialContactId: string | null;
  realtimeTick: number;
  readOnly?: boolean;
  onClose: () => void;
  onUnreadRefresh: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export const MessagesModal: React.FC<MessagesModalProps> = ({
  currentUser,
  initialContactId,
  realtimeTick,
  readOnly = false,
  onClose,
  onUnreadRefresh,
  onNotify,
}) => {
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(initialContactId);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadContacts = useCallback(async () => {
    try {
      const res = await apiRequest<{ contacts: ContactItem[] }>('/api/messages/contacts');
      setContacts(res.contacts || []);
      if (!selectedId && res.contacts?.length) {
        setSelectedId(initialContactId || res.contacts[0].id);
      }
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  }, [initialContactId, onNotify, selectedId]);

  const loadThread = useCallback(
    async (otherId: string) => {
      try {
        const res = await apiRequest<{ messages: DirectMessage[] }>(`/api/messages/thread/${otherId}`);
        setMessages(res.messages || []);
        onUnreadRefresh();
      } catch (err: any) {
        onNotify(err.message, 'error');
      }
    },
    [onNotify, onUnreadRefresh],
  );

  useEffect(() => {
    loadContacts();
  }, [loadContacts, realtimeTick]);

  useEffect(() => {
    if (selectedId) {
      loadThread(selectedId);
    }
  }, [loadThread, selectedId, realtimeTick]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !body.trim()) return;
    setSending(true);
    try {
      await apiRequest('/api/messages/send', {
        method: 'POST',
        body: JSON.stringify({ recipient_id: selectedId, body: body.trim() }),
      });
      setBody('');
      await loadThread(selectedId);
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Real-time Parent-Teacher Messaging"
    >
      <div className="flex h-[80vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Real-Time Messaging {readOnly ? '(Read-Only Staff View)' : ''}
            </h3>
            <p className="text-xs text-slate-500">
              {readOnly
                ? `Inspecting ${currentUser.full_name}'s inbox — view only, sending is disabled.`
                : 'Parent-Teacher & Classroom Communication'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
            aria-label="Close messaging"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid flex-1 overflow-hidden sm:grid-cols-12">
          {/* Contacts Sidebar */}
          <div className="overflow-y-auto border-b border-slate-200 bg-slate-50 p-3 sm:col-span-4 sm:border-b-0 sm:border-r">
            {contacts.length === 0 ? (
              <p className="p-3 text-xs text-slate-500">No contacts available yet.</p>
            ) : (
              <div className="space-y-1.5">
                {contacts.map((c) => {
                  const active = c.id === selectedId;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedId(c.id)}
                      className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition-colors ${
                        active ? 'bg-blue-700 text-white' : 'bg-white text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold">{c.full_name}</p>
                        <p
                          className={`truncate text-[11px] capitalize ${
                            active ? 'text-blue-100' : 'text-slate-500'
                          }`}
                        >
                          {c.role} {c.school_name ? `· ${c.school_name}` : ''}
                        </p>
                      </div>
                      {Boolean(c.unread_count && c.unread_count > 0 && !active) && (
                        <span className="ml-2 font-mono-num text-xs font-bold text-rose-600">
                          {c.unread_count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Thread Panel */}
          <div className="flex flex-col overflow-hidden sm:col-span-8">
            <div className="flex-1 space-y-3 overflow-y-auto bg-white p-4">
              {!selectedId ? (
                <p className="py-12 text-center text-sm text-slate-500">Select a contact to start messaging.</p>
              ) : messages.length === 0 ? (
                <p className="py-12 text-center text-sm text-slate-500">
                  No messages yet. Say hello!
                </p>
              ) : (
                messages.map((m) => {
                  const isMe = m.sender_id === currentUser.id;
                  return (
                    <div key={m.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[78%] rounded-2xl px-4 py-2.5 text-sm ${
                          isMe ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-900'
                        }`}
                      >
                        <p className="whitespace-pre-wrap">{m.body}</p>
                        <p
                          className={`mt-1 text-[10px] ${
                            isMe ? 'text-blue-100' : 'text-slate-400'
                          }`}
                        >
                          {new Date(m.created_at).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={bottomRef} />
            </div>

            {readOnly ? (
              <div className="border-t border-slate-200 bg-amber-50 px-4 py-2.5 text-center text-xs font-semibold text-amber-800">
                Read-Only View: You can read all conversations on this staff account, but cannot send messages.
              </div>
            ) : (
              <form onSubmit={handleSend} className="flex gap-2 border-t border-slate-200 bg-slate-50 p-3">
                <input
                  type="text"
                  disabled={!selectedId}
                  placeholder="Type a message…"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!selectedId || sending || !body.trim()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  Send
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
