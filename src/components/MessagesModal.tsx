import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Link2,
  Lock,
  Megaphone,
  MessageSquare,
  Paperclip,
  Plus,
  Presentation,
  Search,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, uploadFile } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { isHeadOfSubject } from '../lib/hierarchy';
import { formatOfflineDuration } from '../lib/presence';
import { UserAvatar } from './UserAvatar';
import type {
  ChatGroup,
  DirectMessage,
  GroupMessage,
  MessageAttachment,
  OnlinePresenceUser,
  School,
  SchoolClass,
  Subject,
  UserProfile,
  YearGroupConfig,
} from '../types';

interface ContactItem extends UserProfile {
  unread_count?: number;
  last_message_at?: string | null;
  last_message_preview?: string | null;
  last_message_sender_id?: string | null;
}

interface MessagesModalProps {
  currentUser: UserProfile;
  initialContactId: string | null;
  realtimeTick: number;
  readOnly?: boolean;
  classes?: SchoolClass[];
  yearGroups?: YearGroupConfig[];
  subjects?: Subject[];
  schools?: School[];
  users?: UserProfile[];
  onlineUsers?: OnlinePresenceUser[];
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
  classes = [],
  yearGroups = [],
  subjects = [],
  schools = [],
  users = [],
  onlineUsers = [],
  onOpenZoom,
  onClose,
  onUnreadRefresh,
  onNotify,
}) => {
  const { lang, dir, t } = useI18n();
  const canBroadcast =
    !readOnly && ['owner', 'admin', 'teacher'].includes(currentUser.role);
  const canCreatePrivateGroup =
    !readOnly && (currentUser.role === 'owner' || isHeadOfSubject(currentUser, subjects));

  const [mode, setMode] = useState<'direct' | 'broadcast' | 'groups'>('direct');

  // Direct Messages state
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [contactSearch, setContactSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(initialContactId);
  const [messages, setMessages] = useState<DirectMessage[]>([]);

  // Broadcast state
  const [bcScope, setBcScope] = useState<'class' | 'year_group' | 'my_students' | 'school'>('class');
  const [bcClassId, setBcClassId] = useState(classes[0]?.id || '');
  const [bcYearGroup, setBcYearGroup] = useState('');
  const [bcSchoolId, setBcSchoolId] = useState(currentUser.school_id || '');
  const [bcAudience, setBcAudience] = useState<'all' | 'students' | 'staff'>('all');

  // Private Subject Groups state
  const [groups, setGroups] = useState<ChatGroup[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [groupMessages, setGroupMessages] = useState<GroupMessage[]>([]);
  const [showNewGroupForm, setShowNewGroupForm] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupSubjectId, setNewGroupSubjectId] = useState('');
  const [newGroupMembers, setNewGroupMembers] = useState<string[]>([]);
  const [creatingGroup, setCreatingGroup] = useState(false);

  // Composer state (shared across Direct / Broadcast / Groups)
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
  const messageInputRef = useRef<HTMLInputElement>(null);

  const yearGroupOptions = useMemo(() => {
    const names = new Set<string>();
    for (const yg of yearGroups) {
      if (yg.name) names.add(yg.name);
    }
    for (const c of classes) {
      const yg = c.year_group || c.stage;
      if (yg) names.add(yg);
    }
    for (const u of users) {
      if (u.role === 'student' && u.year_group) names.add(u.year_group);
    }
    return Array.from(names);
  }, [classes, users, yearGroups]);

  const groupEligibleMembers = useMemo(() => {
    return users
      .filter((u) => {
        if (u.id === currentUser.id) return false;
        if (u.role !== 'teacher' && u.role !== 'admin') return false;
        if (currentUser.role !== 'owner' && (u.school_id ?? null) !== (currentUser.school_id ?? null)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => a.full_name.localeCompare(b.full_name));
  }, [currentUser, users]);

  const loadContacts = useCallback(async () => {
    try {
      const res = await apiRequest<{ contacts: ContactItem[] }>('/api/messages/contacts');
      const sorted = [...(res.contacts || [])].sort((a, b) => {
        const aMs = a.last_message_at ? Date.parse(a.last_message_at) || 0 : 0;
        const bMs = b.last_message_at ? Date.parse(b.last_message_at) || 0 : 0;
        if (bMs !== aMs) return bMs - aMs;
        if (a.role === 'owner' && b.role !== 'owner') return -1;
        if (b.role === 'owner' && a.role !== 'owner') return 1;
        return a.full_name.localeCompare(b.full_name);
      });
      setContacts(sorted);
      if (initialContactId && sorted.some((c) => c.id === initialContactId)) {
        setSelectedId((prev) => prev || initialContactId);
      } else {
        setSelectedId((prev) => (prev && sorted.some((c) => c.id === prev) ? prev : null));
      }
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  }, [initialContactId, onNotify]);

  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter((c) => {
      const haystack = `${c.full_name} ${c.role} ${c.school_name || ''} ${c.year_group || ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [contactSearch, contacts]);

  const loadThread = useCallback(
    async (otherId: string) => {
      try {
        const res = await apiRequest<{ messages: DirectMessage[] }>(`/api/messages/thread/${otherId}`);
        const sorted = [...(res.messages || [])].sort(
          (a, b) => (Date.parse(a.created_at) || 0) - (Date.parse(b.created_at) || 0),
        );
        setMessages(sorted);
        onUnreadRefresh();
      } catch (err: any) {
        onNotify(err.message, 'error');
      }
    },
    [onNotify, onUnreadRefresh],
  );

  const loadGroups = useCallback(async () => {
    try {
      const res = await apiRequest<{ groups: ChatGroup[] }>('/api/chat-groups');
      const list = [...(res.groups || [])].sort(
        (a, b) => (Date.parse(b.last_message_at || '') || 0) - (Date.parse(a.last_message_at || '') || 0),
      );
      setGroups(list);
      setSelectedGroupId((prev) => (prev && list.some((g) => g.id === prev) ? prev : null));
    } catch {
      setGroups([]);
    }
  }, []);

  const loadGroupMessages = useCallback(
    async (groupId: string) => {
      try {
        const res = await apiRequest<{ messages: GroupMessage[] }>(`/api/chat-groups/${groupId}/messages`);
        const sorted = [...(res.messages || [])].sort(
          (a, b) => (Date.parse(a.created_at) || 0) - (Date.parse(b.created_at) || 0),
        );
        setGroupMessages(sorted);
      } catch (err: any) {
        onNotify(err.message || (lang === 'ar' ? 'تعذر تحميل محادثة المجموعة.' : 'Could not load group chat.'), 'error');
      }
    },
    [lang, onNotify],
  );

  useEffect(() => {
    loadContacts();
    loadGroups();
  }, [loadContacts, loadGroups, realtimeTick]);

  useEffect(() => {
    if (mode === 'direct' && selectedId) {
      loadThread(selectedId);
    } else if (!selectedId) {
      setMessages([]);
    }
  }, [loadThread, mode, selectedId, realtimeTick]);

  useEffect(() => {
    if (mode === 'groups' && selectedGroupId) {
      loadGroupMessages(selectedGroupId);
    } else if (!selectedGroupId) {
      setGroupMessages([]);
    }
  }, [loadGroupMessages, mode, selectedGroupId, realtimeTick]);

  useEffect(() => {
    if ((mode === 'direct' && selectedId) || (mode === 'groups' && selectedGroupId)) {
      const id = window.setTimeout(() => {
        messageInputRef.current?.focus();
      }, 60);
      return () => window.clearTimeout(id);
    }
  }, [mode, selectedGroupId, selectedId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, groupMessages, mode]);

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
      onNotify(err.message || (lang === 'ar' ? 'تعذر رفع المرفق.' : 'Could not upload attachment.'), 'error');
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
        onNotify(lang === 'ar' ? 'يُسمح فقط بروابط http:// أو https://.' : 'Only http:// or https:// links are allowed.', 'error');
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
      onNotify(lang === 'ar' ? 'أدخل رابط موقع صالحاً (مثال: https://example.com).' : 'Enter a valid website URL (e.g. https://example.com).', 'error');
    }
  };

  const handleSendDirect = async (e: React.FormEvent) => {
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
      await Promise.all([loadThread(selectedId), loadContacts()]);
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setSending(false);
    }
  };

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim() && attachments.length === 0) return;
    setSending(true);
    try {
      const res = await apiRequest<{ sent_count: number; broadcast_label: string }>(
        '/api/messages/broadcast',
        {
          method: 'POST',
          body: JSON.stringify({
            scope: bcScope,
            class_id: bcScope === 'class' ? bcClassId || classes[0]?.id : undefined,
            year_group: bcScope === 'year_group' ? bcYearGroup || yearGroupOptions[0] : undefined,
            school_id: bcScope === 'school' ? bcSchoolId || undefined : undefined,
            audience: bcScope === 'school' ? bcAudience : undefined,
            body: body.trim(),
            attachments,
          }),
        },
      );
      setBody('');
      setAttachments([]);
      setShowLinkBox(false);
      onNotify(
        lang === 'ar'
          ? `تم إرسال الإعلان إلى ${res.sent_count} مستلم(ين) (${res.broadcast_label}).`
          : `Broadcast sent to ${res.sent_count} recipient(s) (${res.broadcast_label}).`,
        'success',
      );
      await loadContacts();
    } catch (err: any) {
      onNotify(err.message || (lang === 'ar' ? 'تعذر إرسال الإعلان.' : 'Could not send broadcast.'), 'error');
    } finally {
      setSending(false);
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim()) return;
    setCreatingGroup(true);
    try {
      const res = await apiRequest<{ group: ChatGroup }>('/api/chat-groups', {
        method: 'POST',
        body: JSON.stringify({
          name: newGroupName.trim(),
          subject_id: newGroupSubjectId || null,
          member_ids: newGroupMembers,
        }),
      });
      setNewGroupName('');
      setNewGroupSubjectId('');
      setNewGroupMembers([]);
      setShowNewGroupForm(false);
      onNotify(lang === 'ar' ? 'تم إنشاء مجموعة المادة الخاصة.' : 'Private subject chat group created.', 'success');
      await loadGroups();
      if (res.group?.id) setSelectedGroupId(res.group.id);
    } catch (err: any) {
      onNotify(err.message || (lang === 'ar' ? 'تعذر إنشاء المجموعة.' : 'Could not create group.'), 'error');
    } finally {
      setCreatingGroup(false);
    }
  };

  const handleSendGroupMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGroupId || (!body.trim() && attachments.length === 0)) return;
    setSending(true);
    try {
      await apiRequest(`/api/chat-groups/${selectedGroupId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          body: body.trim(),
          attachments,
        }),
      });
      setBody('');
      setAttachments([]);
      setShowLinkBox(false);
      await loadGroupMessages(selectedGroupId);
    } catch (err: any) {
      onNotify(err.message || (lang === 'ar' ? 'تعذر إرسال رسالة المجموعة.' : 'Could not send group message.'), 'error');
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

  const renderAttachments = (atts: MessageAttachment[], isMe: boolean) => {
    if (!atts.length) return null;
    return (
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
                <span className="truncate">{att.name || att.url}</span>
              </span>
              <span className="inline-flex items-center gap-1 shrink-0 text-[11px] opacity-90">
                {isPdf ? 'PDF' : isPpt ? 'PPT' : isLink ? (lang === 'ar' ? 'فتح' : 'Open') : (lang === 'ar' ? 'ملف' : 'File')}
                <ExternalLink className="h-3 w-3" />
              </span>
            </a>
          );
        })}
      </div>
    );
  };

  const renderAttachmentBar = (onSubmitHandler: (e: React.FormEvent) => void, disabledSend: boolean, placeholderText: string, submitLabel: string) => (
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
              <span className="max-w-[160px] truncate font-medium">{att.name || att.url}</span>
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
            dir="ltr"
            placeholder={lang === 'ar' ? 'رابط الموقع (مثال: https://khanacademy.org/...)' : 'Link URL (e.g. https://khanacademy.org/...)'}
            value={linkUrlInput}
            onChange={(e) => setLinkUrlInput(e.target.value)}
            className="flex-1 min-w-0 sm:min-w-[180px] rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
          />
          <input
            type="text"
            dir="auto"
            placeholder={lang === 'ar' ? 'العنوان (اختياري)' : 'Title (optional)'}
            value={linkTitleInput}
            onChange={(e) => setLinkTitleInput(e.target.value)}
            className="w-full sm:w-40 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
          />
          <button
            type="button"
            onClick={handleAddLink}
            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
          >
            {lang === 'ar' ? 'إرفاق رابط' : 'Attach Link'}
          </button>
        </div>
      )}

      <form onSubmit={onSubmitHandler} className="flex flex-wrap items-center gap-2">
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
          disabled={disabledSend || uploadingFile}
          onClick={() => fileInputRef.current?.click()}
          title={lang === 'ar' ? 'إرفاق صورة أو PDF أو عرض PowerPoint' : 'Attach image, PDF, or PowerPoint (PPT/PPTX)'}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
        >
          <Paperclip className="h-3.5 w-3.5 text-teal-600" />
          <span className="hidden sm:inline">
            {uploadingFile
              ? lang === 'ar' ? 'جاري الرفع…' : 'Uploading…'
              : lang === 'ar' ? 'صورة / PDF / PPT' : 'Image / PDF / PPT'}
          </span>
        </button>
        <button
          type="button"
          disabled={disabledSend}
          onClick={() => setShowLinkBox((prev) => !prev)}
          title={lang === 'ar' ? 'إرفاق رابط' : 'Attach a web link'}
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-2 text-xs font-semibold disabled:opacity-50 cursor-pointer ${
            showLinkBox
              ? 'border-teal-600 bg-teal-50 text-teal-800'
              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
          }`}
        >
          <Link2 className="h-3.5 w-3.5 text-sky-600" />
          <span className="hidden sm:inline">{lang === 'ar' ? 'رابط' : 'Link'}</span>
        </button>
        <input
          ref={messageInputRef}
          type="text"
          dir="auto"
          disabled={disabledSend}
          placeholder={placeholderText}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
        />
        <button
          type="submit"
          disabled={disabledSend || sending || uploadingFile || (!body.trim() && attachments.length === 0)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
        >
          <Send className="h-3.5 w-3.5" />
          {sending ? (lang === 'ar' ? 'جاري الإرسال…' : 'Sending…') : submitLabel}
        </button>
      </form>
    </div>
  );

  const selectedGroup = groups.find((g) => g.id === selectedGroupId) || null;
  const showGroupsTab = groups.length > 0 || canCreatePrivateGroup;

  return (
    <div
      dir={dir}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-2 sm:p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Real-time Messaging & Subject Groups"
    >
      <div className="flex h-[92dvh] sm:h-[86vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header + Mode Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-3 sm:px-5 sm:py-3.5">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              {lang === 'ar' ? 'الرسائل والتواصل' : 'Messages & Communications'}{' '}
              {readOnly ? (lang === 'ar' ? '(عرض الموظف للقراءة فقط)' : '(Read-Only Staff View)') : ''}
            </h3>
            <p className="text-xs text-slate-500">
              {readOnly
                ? lang === 'ar'
                  ? `عرض صندوق رسائل ${currentUser.full_name} — للقراءة فقط، الإرسال معطّل.`
                  : `Inspecting ${currentUser.full_name}’s inbox — view only, sending is disabled.`
                : lang === 'ar'
                  ? 'رسائل مباشرة، إعلانات جماعية، ومجموعات المواد الدراسية الخاصة'
                  : 'Direct chats, targeted broadcasts, and private Head of Subject chat groups'}
            </p>
          </div>

          <div className="flex w-full sm:w-auto items-center justify-between sm:justify-end gap-2">
            <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setMode('direct')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer transition ${
                  mode === 'direct' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <MessageSquare className="h-3.5 w-3.5 text-teal-600" />
                {t('msg_direct', 'Direct')}
              </button>
              {canBroadcast && (
                <button
                  type="button"
                  onClick={() => setMode('broadcast')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer transition ${
                    mode === 'broadcast' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Megaphone className="h-3.5 w-3.5 text-amber-600" />
                  {t('msg_broadcast', 'Broadcast')}
                </button>
              )}
              {showGroupsTab && (
                <button
                  type="button"
                  onClick={() => setMode('groups')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer transition ${
                    mode === 'groups' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Lock className="h-3.5 w-3.5 text-indigo-600" />
                  {t('msg_groups', 'Subject Groups')} ({groups.length})
                </button>
              )}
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
        </div>

        {/* MODE 1: DIRECT MESSAGES */}
        {mode === 'direct' && (
          <div className="flex flex-1 min-h-0 overflow-hidden sm:grid sm:grid-cols-12">
            <div
              className={`${
                selectedId ? 'hidden sm:flex sm:col-span-4 sm:border-e' : 'flex w-full sm:col-span-12'
              } min-h-0 flex-col overflow-hidden border-slate-200 bg-slate-50`}
            >
              <div className="border-b border-slate-200 bg-white/80 p-3 space-y-2">
                {!selectedId && (
                  <p className="text-xs font-semibold text-slate-600">
                    {lang === 'ar'
                      ? 'اختر شخصاً من القائمة لفتح منطقة المراسلة.'
                      : 'Select someone below to open the messaging area.'}
                  </p>
                )}
                <div className="relative">
                  <Search className="pointer-events-none absolute start-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    dir="auto"
                    value={contactSearch}
                    onChange={(e) => setContactSearch(e.target.value)}
                    placeholder={lang === 'ar' ? 'ابحث بالاسم أو الدور…' : 'Search people by name or role…'}
                    className="w-full rounded-lg border border-slate-300 bg-white py-1.5 ps-8 pe-3 text-xs focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto p-3">
                {filteredContacts.length === 0 ? (
                  <p className="p-3 text-xs text-slate-500">
                    {contacts.length === 0
                      ? lang === 'ar'
                        ? 'لا توجد جهات اتصال متاحة بعد.'
                        : 'No contacts available yet.'
                      : lang === 'ar'
                        ? 'لا توجد نتائج مطابقة للبحث.'
                        : 'No matching contacts found.'}
                  </p>
                ) : (
                  <div className={selectedId ? 'space-y-1.5' : 'grid grid-cols-1 gap-2 sm:grid-cols-2'}>
                    {filteredContacts.map((c) => {
                      const active = c.id === selectedId;
                      const presence = onlineUsers.find((u) => u.id === c.id);
                      const isOnline = Boolean(presence?.online);
                      const statusLabel = presence
                        ? isOnline
                          ? lang === 'ar' ? 'متصل الآن' : 'Online now'
                          : formatOfflineDuration(presence.last_seen_at, presence.offline_duration_sec)
                        : c.last_seen_at
                          ? formatOfflineDuration(c.last_seen_at)
                          : null;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setSelectedId(c.id)}
                          className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-start transition-colors cursor-pointer ${
                            active
                              ? 'border-teal-600 bg-teal-600 text-white'
                              : 'border-slate-200/80 bg-white text-slate-800 hover:border-teal-300 hover:bg-teal-50/40'
                          }`}
                        >
                          <div className="flex flex-1 items-center gap-2.5 min-w-0">
                            <UserAvatar
                              name={c.full_name}
                              avatarUrl={c.avatar_url}
                              size="sm"
                              online={isOnline}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-1.5">
                                <p className="truncate text-xs font-bold">{c.full_name}</p>
                                {c.last_message_at && (
                                  <span
                                    className={`shrink-0 text-[10px] tabular-nums ${
                                      active ? 'text-teal-100' : 'text-slate-400'
                                    }`}
                                  >
                                    {new Date(c.last_message_at).toLocaleTimeString([], {
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}
                                  </span>
                                )}
                              </div>
                              <p
                                className={`truncate text-[11px] capitalize ${
                                  active ? 'text-teal-100' : 'text-slate-500'
                                }`}
                              >
                                {c.role === 'owner'
                                  ? t('role_owner', 'Platform Owner')
                                  : c.role === 'admin'
                                    ? t('role_admin', 'School Admin')
                                    : c.role === 'teacher'
                                      ? t('role_teacher', 'Teacher')
                                      : c.role === 'parent'
                                        ? t('role_parent', 'Parent')
                                        : c.role === 'student'
                                          ? t('role_student', 'Student')
                                          : c.role}
                                {c.year_group
                                  ? ` · ${c.year_group}`
                                  : c.role !== 'owner' && c.school_name
                                    ? ` · ${c.school_name}`
                                    : ''}
                              </p>
                              {c.last_message_preview ? (
                                <p
                                  dir="auto"
                                  className={`truncate text-[10px] ${
                                    active ? 'text-teal-50' : 'text-slate-500'
                                  }`}
                                >
                                  {c.last_message_sender_id === currentUser.id ? (lang === 'ar' ? 'أنت: ' : 'You: ') : ''}
                                  {c.last_message_preview}
                                </p>
                              ) : (
                                statusLabel && (
                                  <p
                                    className={`truncate text-[10px] font-semibold ${
                                      active
                                        ? 'text-teal-50'
                                        : isOnline
                                          ? 'text-emerald-700'
                                          : 'text-slate-400'
                                    }`}
                                  >
                                    {statusLabel}
                                  </p>
                                )
                              )}
                            </div>
                          </div>
                          {Boolean(c.unread_count && c.unread_count > 0 && !active) && (
                            <span className="ms-2 tabular-nums text-xs font-bold text-rose-600">
                              {c.unread_count}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {selectedId && (
              <div className="flex flex-1 min-h-0 flex-col overflow-hidden bg-white sm:col-span-8">
                {(() => {
                  const selectedContact = contacts.find((c) => c.id === selectedId);
                  if (!selectedContact) return null;
                  const presence = onlineUsers.find((u) => u.id === selectedContact.id);
                  const isOnline = Boolean(presence?.online);
                  const statusText = presence
                    ? isOnline
                      ? lang === 'ar' ? 'متصل الآن' : 'Online now'
                      : formatOfflineDuration(presence.last_seen_at, presence.offline_duration_sec)
                    : formatOfflineDuration(selectedContact.last_seen_at);
                  return (
                    <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/80 px-3 sm:px-4 py-2.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <button
                          type="button"
                          onClick={() => setSelectedId(null)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
                          title={lang === 'ar' ? 'العودة إلى جهات الاتصال' : 'Back to contacts'}
                        >
                          <ArrowLeft className={`h-3.5 w-3.5 ${dir === 'rtl' ? 'rotate-180' : ''}`} />
                          <span className="sm:hidden">{lang === 'ar' ? 'القائمة' : 'Contacts'}</span>
                        </button>
                        <UserAvatar
                          name={selectedContact.full_name}
                          avatarUrl={selectedContact.avatar_url}
                          size="xs"
                          online={isOnline}
                        />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-slate-900">
                            {selectedContact.full_name}
                          </p>
                          <p className={`text-[10px] font-semibold ${isOnline ? 'text-emerald-700' : 'text-slate-500'}`}>
                            {statusText}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedId(null)}
                        className="hidden sm:inline-flex items-center rounded-lg p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 cursor-pointer shrink-0"
                        aria-label={lang === 'ar' ? 'إغلاق المحادثة' : 'Close conversation'}
                        title={lang === 'ar' ? 'إغلاق المحادثة' : 'Close conversation'}
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })()}

                <div className="flex-1 min-h-0 space-y-3 overflow-y-auto bg-white p-4">
                  {messages.length === 0 ? (
                    <p className="py-12 text-center text-sm text-slate-500">
                      {lang === 'ar' ? 'لا توجد رسائل بعد. ابدأ التحية أو أرفق ملفاً!' : 'No messages yet. Say hello or attach a file!'}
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
                            {m.broadcast_label && (
                              <p
                                className={`text-[10px] font-bold uppercase tracking-wide ${
                                  isMe ? 'text-teal-100' : 'text-amber-700'
                                }`}
                              >
                                {t('msg_broadcast', 'Broadcast')} · {m.broadcast_label}
                              </p>
                            )}
                            {m.body && <p dir="auto" className="whitespace-pre-wrap">{m.body}</p>}
                            {renderAttachments(atts, isMe)}
                            <div className={`flex items-center justify-between gap-2 text-[10px] ${isMe ? 'text-teal-100' : 'text-slate-400'}`}>
                              <span>
                                {new Date(m.created_at).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                              {isMe && (
                                m.read ? (
                                  <span className="inline-flex items-center gap-0.5 font-semibold text-white">
                                    <CheckCheck className="h-3 w-3" />
                                    {lang === 'ar' ? 'تمت القراءة' : 'Seen'}
                                    {m.read_at ? ` · ${new Date(m.read_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-0.5 opacity-80">
                                    <Check className="h-3 w-3" />
                                    {lang === 'ar' ? 'تم الإرسال' : 'Sent'}
                                  </span>
                                )
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={bottomRef} />
                </div>

                {readOnly ? (
                  <div className="border-t border-slate-200 bg-amber-50 px-4 py-2.5 text-center text-xs font-semibold text-amber-800">
                    {lang === 'ar'
                      ? 'عرض للقراءة فقط: يمكنك استعراض المحادثات دون إرسال رسائل.'
                      : 'Read-Only View: You can read conversations on this staff account, but cannot send messages.'}
                  </div>
                ) : (
                  renderAttachmentBar(
                    handleSendDirect,
                    !selectedId,
                    t('msg_placeholder', 'Type a message…'),
                    t('msg_send', 'Send'),
                  )
                )}
              </div>
            )}
          </div>
        )}

        {/* MODE 2: BROADCAST MESSAGING */}
        {mode === 'broadcast' && canBroadcast && (
          <div className="flex flex-1 flex-col justify-between overflow-y-auto bg-white">
            <div className="p-6 space-y-5 max-w-2xl">
              <div className="min-w-0">
                <h4 className="text-base font-bold text-slate-900 break-words">
                  {lang === 'ar' ? 'إرسال إعلان جماعي' : 'Send a Group Announcement'}
                </h4>
                <p className="mt-0.5 text-xs text-slate-600 break-words">
                  {currentUser.role === 'teacher'
                    ? lang === 'ar'
                      ? 'راسل جميع طلاب فصل محدد أو صف دراسي كامل أو جميع طلابك.'
                      : 'Message all students in a specific class, an entire Year Group, or all students assigned to you.'
                    : lang === 'ar'
                      ? 'أرسل إعلاناً لفصل محدد أو صف دراسي أو كل الطلاب أو المدرسة بالكامل.'
                      : 'Broadcast messages to a specific class, a Year Group, all students, or the whole school.'}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label
                  className={`flex items-start gap-2.5 rounded-xl border p-3.5 cursor-pointer min-w-0 ${
                    bcScope === 'class' ? 'border-teal-600 bg-teal-50/50' : 'border-slate-200'
                  }`}
                >
                  <input
                    type="radio"
                    name="bc-scope"
                    checked={bcScope === 'class'}
                    onChange={() => setBcScope('class')}
                    className="mt-0.5 accent-teal-600 shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 break-words">
                      {lang === 'ar' ? 'فصل محدد' : 'Specific Class'}
                    </p>
                    <p className="text-[11px] text-slate-500 break-words">
                      {lang === 'ar' ? 'جميع الطلاب المسجلين في فصل واحد' : 'All students enrolled in one class'}
                    </p>
                  </div>
                </label>

                <label
                  className={`flex items-start gap-2.5 rounded-xl border p-3.5 cursor-pointer min-w-0 ${
                    bcScope === 'year_group' ? 'border-teal-600 bg-teal-50/50' : 'border-slate-200'
                  }`}
                >
                  <input
                    type="radio"
                    name="bc-scope"
                    checked={bcScope === 'year_group'}
                    onChange={() => setBcScope('year_group')}
                    className="mt-0.5 accent-teal-600 shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 break-words">
                      {lang === 'ar' ? 'صف دراسي محدد' : 'Certain Year Group'}
                    </p>
                    <p className="text-[11px] text-slate-500 break-words">
                      {lang === 'ar' ? 'جميع الطلاب في الصف الدراسي المختار' : 'Every student in a chosen Year Group'}
                    </p>
                  </div>
                </label>

                <label
                  className={`flex items-start gap-2.5 rounded-xl border p-3.5 cursor-pointer min-w-0 ${
                    bcScope === 'my_students' ? 'border-teal-600 bg-teal-50/50' : 'border-slate-200'
                  }`}
                >
                  <input
                    type="radio"
                    name="bc-scope"
                    checked={bcScope === 'my_students'}
                    onChange={() => setBcScope('my_students')}
                    className="mt-0.5 accent-teal-600 shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 break-words">
                      {lang === 'ar' ? 'جميع طلابي' : 'All My Students'}
                    </p>
                    <p className="text-[11px] text-slate-500 break-words">
                      {lang === 'ar' ? 'كل الطلاب ضمن قائمتك' : 'All students across your roster'}
                    </p>
                  </div>
                </label>

                {(currentUser.role === 'admin' || currentUser.role === 'owner') && (
                  <label
                    className={`flex items-start gap-2.5 rounded-xl border p-3.5 cursor-pointer min-w-0 ${
                      bcScope === 'school' ? 'border-teal-600 bg-teal-50/50' : 'border-slate-200'
                    }`}
                  >
                    <input
                      type="radio"
                      name="bc-scope"
                      checked={bcScope === 'school'}
                      onChange={() => setBcScope('school')}
                      className="mt-0.5 accent-teal-600 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 break-words">
                        {lang === 'ar' ? 'المدرسة بالكامل' : 'Entire School'}
                      </p>
                      <p className="text-[11px] text-slate-500 break-words">
                        {lang === 'ar' ? 'جميع طاقم المدرسة والطلاب' : 'Whole school staff & students'}
                      </p>
                    </div>
                  </label>
                )}
              </div>

              {bcScope === 'class' && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'اختر الفصل' : 'Choose Class'}
                  </label>
                  <select
                    value={bcClassId || classes[0]?.id || ''}
                    onChange={(e) => setBcClassId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {classes.length === 0 ? (
                      <option value="">{lang === 'ar' ? 'لا توجد فصول متاحة' : 'No classes available'}</option>
                    ) : (
                      classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              )}

              {bcScope === 'year_group' && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'اختر الصف الدراسي' : 'Choose Year Group'}
                  </label>
                  <select
                    value={bcYearGroup || yearGroupOptions[0] || ''}
                    onChange={(e) => setBcYearGroup(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {yearGroupOptions.length === 0 ? (
                      <option value="">{lang === 'ar' ? 'لم يتم إعداد صفوف دراسية بعد' : 'No Year Groups configured yet'}</option>
                    ) : (
                      yearGroupOptions.map((yg) => (
                        <option key={yg} value={yg}>
                          {yg}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              )}

              {bcScope === 'school' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {currentUser.role === 'owner' && (
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        {lang === 'ar' ? 'المدرسة' : 'School'}
                      </label>
                      <select
                        value={bcSchoolId}
                        onChange={(e) => setBcSchoolId(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                      >
                        <option value="">{lang === 'ar' ? 'جميع المدارس' : 'All Schools'}</option>
                        {schools.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      {lang === 'ar' ? 'الجمهور المستهدف' : 'Audience'}
                    </label>
                    <select
                      value={bcAudience}
                      onChange={(e) => setBcAudience(e.target.value as 'all' | 'students' | 'staff')}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="all">
                        {lang === 'ar' ? 'الجميع (الطلاب والمعلمون وأولياء الأمور)' : 'Everyone (Students, Teachers, Parents)'}
                      </option>
                      <option value="students">{lang === 'ar' ? 'الطلاب فقط' : 'Students Only'}</option>
                      <option value="staff">{lang === 'ar' ? 'الكادر الوظيفي فقط' : 'Staff Only'}</option>
                    </select>
                  </div>
                </div>
              )}
            </div>

            {renderAttachmentBar(
              handleSendBroadcast,
              (bcScope === 'class' && !classes.length) ||
                (bcScope === 'year_group' && !yearGroupOptions.length),
              lang === 'ar'
                ? 'اكتب رسالة الإعلان (يدعم الصور وملفات PDF وPPT والروابط)…'
                : 'Write announcement message (images, PDFs, PPTs, or links supported)…',
              lang === 'ar' ? 'إرسال الإعلان' : 'Send Broadcast',
            )}
          </div>
        )}

        {/* MODE 3: PRIVATE SUBJECT CHAT GROUPS (UNMONITORED EXCEPT BY OWNER) */}
        {mode === 'groups' && (
          <div className="flex flex-1 min-h-0 overflow-hidden sm:grid sm:grid-cols-12">
            <div
              className={`${
                selectedGroup ? 'hidden sm:flex sm:col-span-4 sm:border-e' : 'flex w-full sm:col-span-12'
              } min-h-0 flex-col overflow-y-auto border-slate-200 bg-slate-50 p-3 space-y-3`}
            >
              {!selectedGroup && groups.length > 0 && (
                <p className="text-xs font-semibold text-slate-600">
                  {lang === 'ar'
                    ? 'اختر مجموعة أدناه لفتح المحادثة.'
                    : 'Select a group below to open the conversation.'}
                </p>
              )}
              {canCreatePrivateGroup && (
                <button
                  type="button"
                  onClick={() => setShowNewGroupForm((v) => !v)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {showNewGroupForm
                    ? t('cancel', 'Cancel New Group')
                    : lang === 'ar' ? 'مجموعة مادة خاصة جديدة' : 'New Private Subject Group'}
                </button>
              )}

              {showNewGroupForm && canCreatePrivateGroup && (
                <form
                  onSubmit={handleCreateGroup}
                  className="space-y-2.5 rounded-xl border border-indigo-200 bg-white p-3"
                >
                  <input
                    type="text"
                    dir="auto"
                    required
                    placeholder={lang === 'ar' ? 'اسم المجموعة (مثال: فريق اللغة العربية)' : 'Group name (e.g. Science Team)'}
                    value={newGroupName}
                    onChange={(e) => setNewGroupName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                  <select
                    value={newGroupSubjectId}
                    onChange={(e) => setNewGroupSubjectId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="">{lang === 'ar' ? 'المادة (اختياري)' : 'Subject (optional)'}</option>
                    {subjects.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {sub.icon} {sub.name}
                      </option>
                    ))}
                  </select>
                  <div className="max-h-32 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-2">
                    <p className="text-[11px] font-semibold text-slate-600">
                      {lang === 'ar' ? 'اختر أعضاء المجموعة' : 'Select Group Members'}
                    </p>
                    {groupEligibleMembers.map((u) => {
                      const checked = newGroupMembers.includes(u.id);
                      return (
                        <label key={u.id} className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setNewGroupMembers((prev) =>
                                checked ? prev.filter((id) => id !== u.id) : [...prev, u.id],
                              )
                            }
                          />
                          <span className="truncate">{u.full_name}</span>
                        </label>
                      );
                    })}
                  </div>
                  <button
                    type="submit"
                    disabled={creatingGroup}
                    className="w-full rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                  >
                    {creatingGroup
                      ? lang === 'ar' ? 'جاري الإنشاء…' : 'Creating…'
                      : lang === 'ar' ? 'إنشاء مجموعة خاصة' : 'Create Private Group'}
                  </button>
                </form>
              )}

              {groups.length === 0 ? (
                <p className="p-3 text-xs text-slate-500 break-words">
                  {canCreatePrivateGroup
                    ? lang === 'ar'
                      ? 'لا توجد مجموعات مواد بعد. أنشئ واحدة أعلاه لمناقشات المادة الخاصة.'
                      : 'No subject groups yet. Create one above for private subject discussions.'
                    : lang === 'ar'
                      ? 'لست عضواً في أي مجموعة مادة خاصة حالياً.'
                      : 'You are not in any private subject groups.'}
                </p>
              ) : (
                <div className={selectedGroup ? 'space-y-1.5' : 'grid grid-cols-1 gap-2 sm:grid-cols-2'}>
                  {groups.map((g) => {
                    const active = g.id === selectedGroupId;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => setSelectedGroupId(g.id)}
                        className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-start transition cursor-pointer ${
                          active
                            ? 'border-indigo-600 bg-indigo-600 text-white'
                            : 'border-slate-200/80 bg-white text-slate-800 hover:border-indigo-300 hover:bg-indigo-50/40'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 truncate text-xs font-bold">
                            <Lock className="h-3 w-3 shrink-0" />
                            <span dir="auto" className="truncate">{g.name}</span>
                          </p>
                          <p className={`truncate text-[11px] ${active ? 'text-indigo-100' : 'text-slate-500'}`}>
                            {g.subject_name ? `${g.subject_name} · ` : ''}
                            {g.member_ids.length} {lang === 'ar' ? 'أعضاء' : 'members'}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {selectedGroup && (
              <div className="flex flex-1 min-h-0 flex-col overflow-hidden bg-white sm:col-span-8">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-indigo-50/40 px-3 sm:px-4 py-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => setSelectedGroupId(null)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
                      title={lang === 'ar' ? 'العودة إلى المجموعات' : 'Back to groups'}
                    >
                      <ArrowLeft className={`h-3.5 w-3.5 ${dir === 'rtl' ? 'rotate-180' : ''}`} />
                      <span className="sm:hidden">{lang === 'ar' ? 'المجموعات' : 'Groups'}</span>
                    </button>
                    <div className="min-w-0">
                      <p dir="auto" className="flex items-center gap-1.5 text-xs font-bold text-slate-900 truncate">
                        <Users className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                        <span className="truncate">
                          {selectedGroup.name}
                          {selectedGroup.subject_name ? ` · ${selectedGroup.subject_name}` : ''}
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {lang === 'ar'
                          ? 'خاصة بأعضاء المجموعة فقط · بإشراف المالك'
                          : 'Private to group members · Unmonitored outside the group (Owner oversight only)'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {!readOnly && (currentUser.role === 'owner' || selectedGroup.created_by === currentUser.id) && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/chat-groups/${selectedGroup.id}`, { method: 'DELETE' });
                          onNotify(lang === 'ar' ? 'تم حذف مجموعة المحادثة.' : 'Chat group deleted.', 'info');
                          setSelectedGroupId(null);
                          await loadGroups();
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" /> {t('delete', 'Delete Group')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedGroupId(null)}
                      className="hidden sm:inline-flex items-center rounded-lg p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 cursor-pointer"
                      aria-label={lang === 'ar' ? 'إغلاق المجموعة' : 'Close group chat'}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="flex-1 min-h-0 space-y-3 overflow-y-auto bg-white p-4">
                  {groupMessages.length === 0 ? (
                    <p className="py-12 text-center text-sm text-slate-500">
                      {lang === 'ar' ? 'لا توجد رسائل في هذه المجموعة بعد.' : 'No messages in this private group yet.'}
                    </p>
                  ) : (
                    groupMessages.map((m) => {
                      const isMe = m.sender_id === currentUser.id;
                      return (
                        <div key={m.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                          <div className={`flex max-w-[82%] items-end gap-2 ${isMe ? 'flex-row-reverse' : ''}`}>
                            {!isMe && (
                              <UserAvatar
                                name={m.sender_name || 'Member'}
                                avatarUrl={m.sender_avatar_url}
                                size="xs"
                              />
                            )}
                            <div
                              className={`rounded-2xl px-4 py-2.5 text-sm space-y-1.5 ${
                                isMe ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-900'
                              }`}
                            >
                              {!isMe && (
                                <p className="text-[11px] font-bold text-slate-700">{m.sender_name || 'Member'}</p>
                              )}
                              {m.body && <p dir="auto" className="whitespace-pre-wrap">{m.body}</p>}
                              {renderAttachments(m.attachments || [], isMe)}
                              <p className={`text-[10px] ${isMe ? 'text-indigo-100' : 'text-slate-400'}`}>
                                {new Date(m.created_at).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </p>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={bottomRef} />
                </div>

                {readOnly ? (
                  <div className="border-t border-slate-200 bg-amber-50 px-4 py-2.5 text-center text-xs font-semibold text-amber-800">
                    {lang === 'ar'
                      ? 'عرض للقراءة فقط: الرد على المجموعات معطّل.'
                      : 'Read-Only View: Group replies are disabled while inspecting another staff account.'}
                  </div>
                ) : (
                  renderAttachmentBar(
                    handleSendGroupMessage,
                    !selectedGroupId,
                    t('msg_placeholder', 'Message private group…'),
                    t('msg_send', 'Send'),
                  )
                )}
              </div>
            )}
          </div>
        )}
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
