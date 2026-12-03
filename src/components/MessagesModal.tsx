import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Link2,
  Paperclip,
  Presentation,
  Send,
  X,
} from 'lucide-react';
import { apiRequest, uploadFile } from '../lib/api';
import type { DirectMessage, MessageAttachment, UserProfile } from '../types';

interface ContactItem extends UserProfile {
  unread_count?: number;
}

interface MessagesModalProps {
  currentUser: UserProfile;
  initialContactId: string | null;
  realtimeTick: number;
  readOnly?: boolean;
  onOpenZoom?: (url: string) => void;
  onClose: () => void;
  onUnreadRefresh: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

function classifyUploadedAttachment(file: File, uploadedUrl: string): MessageAttachment {
  const lower = file.name.toLowerCase();
  if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/.test(lower)) {
    return { kind: 'image', url: uploadedUrl, name: file.name };
  }
  if (file.type === 'application/pdf' || lower.endsWith('.pdf')) {
    return { kind: 'pdf', url: uploadedUrl, name: file.name };
  }
  if (
    file.type.includes('powerpoint') ||
    file.type.includes('presentation') ||
    /\.(ppt|pptx)$/.test(lower)
  ) {
    return { kind: 'ppt', url: uploadedUrl, name: file.name };
  }
  return { kind: 'file', url: uploadedUrl, name: file.name };
}

export const MessagesModal: React.FC<MessagesModalProps> = ({
  currentUser,
  initialContactId,
  realtimeTick,
  readOnly = false,
  onOpenZoom,
  onClose,
  onUnreadRefresh,
  onNotify,
}) => {
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(initialContactId);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [body, setBody] = useState('');
  const [attachments, setAttachments] = useState<MessageAttachment[]>([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [showLinkBox, setShowLinkBox] = useState(false);
  const [linkUrlInput, setLinkUrlInput] = useState('');
  const [linkTitleInput, setLinkTitleInput] = useState('');
  const [sending, setSending] = useState(false);
  const [localZoomUrl, setLocalZoomUrl] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setUploadingFile(true);
    try {
      const uploadedItems: MessageAttachment[] = [];
      for (const file of files) {
        const res = await uploadFile(file);
        uploadedItems.push(classifyUploadedAttachment(file, res.url));
      }
      setAttachments((prev) => [...prev, ...uploadedItems]);
    } catch (err: any) {
      onNotify(err.message || 'Could not upload attachment.', 'error');
    } finally {
      setUploadingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleAddLink = () => {
    const raw = linkUrlInput.trim();
    if (!raw) return;
    const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        onNotify('Only http:// or https:// links are allowed.', 'error');
        return;
      }
      setAttachments((prev) => [
        ...prev,
        {
          kind: 'link',
          url: parsed.toString(),
          name: linkTitleInput.trim() || parsed.hostname,
        },
      ]);
      setLinkUrlInput('');
      setLinkTitleInput('');
      setShowLinkBox(false);
    } catch {
      onNotify('Enter a valid website URL (e.g. https://example.com).', 'error');
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || (!body.trim() && attachments.length === 0)) return;
    setSending(true);
    try {
      await apiRequest('/api/messages/send', {
        method: 'POST',
        body: JSON.stringify({
          recipient_id: selectedId,
          body: body.trim(),
          attachments,
        }),
      });
      setBody('');
      setAttachments([]);
      setShowLinkBox(false);
      await loadThread(selectedId);
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setSending(false);
    }
  };

  const openImage = (url: string) => {
    if (onOpenZoom) {
      onOpenZoom(url);
    } else {
      setLocalZoomUrl(url);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Real-time Parent-Teacher Messaging"
    >
      <div className="flex h-[84vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Real-Time Messaging {readOnly ? '(Read-Only Staff View)' : ''}
            </h3>
            <p className="text-xs text-slate-500">
              {readOnly
                ? `Inspecting ${currentUser.full_name}'s inbox — view only, sending is disabled.`
                : 'Share messages, images, PDFs, PowerPoint slides, and links'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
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
                      className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition-colors cursor-pointer ${
                        active ? 'bg-teal-600 text-white' : 'bg-white text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold">{c.full_name}</p>
                        <p
                          className={`truncate text-[11px] capitalize ${
                            active ? 'text-teal-100' : 'text-slate-500'
                          }`}
                        >
                          {c.role} {c.school_name ? `· ${c.school_name}` : ''}
                        </p>
                      </div>
                      {Boolean(c.unread_count && c.unread_count > 0 && !active) && (
                        <span className="ml-2 tabular-nums text-xs font-bold text-rose-600">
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
                  No messages yet. Say hello or attach a file!
                </p>
              ) : (
                messages.map((m) => {
                  const isMe = m.sender_id === currentUser.id;
                  const atts = m.attachments || [];
                  return (
                    <div key={m.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm space-y-2 ${
                          isMe ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-900'
                        }`}
                      >
                        {m.body && <p className="whitespace-pre-wrap">{m.body}</p>}

                        {atts.length > 0 && (
                          <div className="space-y-2">
                            {atts.map((att, idx) => {
                              if (att.kind === 'image') {
                                return (
                                  <div key={idx} className="overflow-hidden rounded-xl border border-black/10 bg-white/90">
                                    <img
                                      src={att.url}
                                      alt={att.name || 'Image attachment'}
                                      referrerPolicy="no-referrer"
                                      onClick={() => openImage(att.url)}
                                      className="max-h-56 w-full cursor-zoom-in object-contain bg-slate-50"
                                    />
                                    {att.name && (
                                      <p className="px-2.5 py-1 text-[11px] font-medium text-slate-600 truncate">
                                        {att.name}
                                      </p>
                                    )}
                                  </div>
                                );
                              }
                              const isPdf = att.kind === 'pdf';
                              const isPpt = att.kind === 'ppt';
                              const isLink = att.kind === 'link';
                              return (
                                <a
                                  key={idx}
                                  href={att.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className={`flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                                    isMe
                                      ? 'border-teal-500 bg-teal-700/70 text-white hover:bg-teal-700'
                                      : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                                  }`}
                                >
                                  <span className="flex items-center gap-2 min-w-0">
                                    {isPdf ? (
                                      <FileText className="h-4 w-4 shrink-0 text-rose-500" />
                                    ) : isPpt ? (
                                      <Presentation className="h-4 w-4 shrink-0 text-amber-500" />
                                    ) : isLink ? (
                                      <Link2 className="h-4 w-4 shrink-0 text-sky-400" />
                                    ) : (
                                      <Paperclip className="h-4 w-4 shrink-0" />
                                    )}
                                    <span className="truncate">
                                      {att.name || att.url}
                                    </span>
                                  </span>
                                  <span className="inline-flex items-center gap-1 shrink-0 text-[11px] opacity-90">
                                    {isPdf ? 'PDF' : isPpt ? 'PPT' : isLink ? 'Open' : 'File'}
                                    <ExternalLink className="h-3 w-3" />
                                  </span>
                                </a>
                              );
                            })}
                          </div>
                        )}

                        <p
                          className={`text-[10px] ${
                            isMe ? 'text-teal-100' : 'text-slate-400'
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
              <div className="border-t border-slate-200 bg-slate-50 p-3 space-y-2.5">
                {attachments.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {attachments.map((att, idx) => (
                      <div
                        key={idx}
                        className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                      >
                        {att.kind === 'image' ? (
                          <ImageIcon className="h-3.5 w-3.5 text-teal-600 shrink-0" />
                        ) : att.kind === 'pdf' ? (
                          <FileText className="h-3.5 w-3.5 text-rose-600 shrink-0" />
                        ) : att.kind === 'ppt' ? (
                          <Presentation className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                        ) : (
                          <Link2 className="h-3.5 w-3.5 text-sky-600 shrink-0" />
                        )}
                        <span className="max-w-[160px] truncate font-medium">
                          {att.name || att.url}
                        </span>
                        <button
                          type="button"
                          onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-slate-400 hover:text-rose-600 cursor-pointer"
                          aria-label="Remove attachment"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {showLinkBox && (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-2.5">
                    <input
                      type="text"
                      placeholder="Link URL (e.g. https://khanacademy.org/...)"
                      value={linkUrlInput}
                      onChange={(e) => setLinkUrlInput(e.target.value)}
                      className="flex-1 min-w-[180px] rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                    />
                    <input
                      type="text"
                      placeholder="Title (optional)"
                      value={linkTitleInput}
                      onChange={(e) => setLinkTitleInput(e.target.value)}
                      className="w-40 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddLink}
                      className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                    >
                      Attach Link
                    </button>
                  </div>
                )}

                <form onSubmit={handleSend} className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="image/*,.pdf,.ppt,.pptx"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={!selectedId || uploadingFile}
                    onClick={() => fileInputRef.current?.click()}
                    title="Attach image, PDF, or PowerPoint (PPT/PPTX)"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                  >
                    <Paperclip className="h-3.5 w-3.5 text-teal-600" />
                    <span className="hidden sm:inline">
                      {uploadingFile ? 'Uploading…' : 'Image / PDF / PPT'}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={!selectedId}
                    onClick={() => setShowLinkBox((prev) => !prev)}
                    title="Attach a web link"
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-2 text-xs font-semibold disabled:opacity-50 cursor-pointer ${
                      showLinkBox
                        ? 'border-teal-600 bg-teal-50 text-teal-800'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Link2 className="h-3.5 w-3.5 text-sky-600" />
                    <span className="hidden sm:inline">Link</span>
                  </button>
                  <input
                    type="text"
                    disabled={!selectedId}
                    placeholder="Type a message…"
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    className="flex-1 min-w-[140px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!selectedId || sending || uploadingFile || (!body.trim() && attachments.length === 0)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Send
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      </div>

      {localZoomUrl && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/80 p-4"
          onClick={() => setLocalZoomUrl(null)}
        >
          <img
            src={localZoomUrl}
            alt="Enlarged attachment"
            referrerPolicy="no-referrer"
            className="max-h-[85vh] max-w-full rounded-xl bg-white object-contain p-2"
          />
        </div>
      )}
    </div>
  );
};
