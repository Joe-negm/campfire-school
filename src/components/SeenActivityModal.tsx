import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCheck,
  CheckSquare,
  Clock,
  Eye,
  FolderOpen,
  Layers,
  MessageSquare,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { MessageReceiptItem, SeenActivityItem, UserProfile } from '../types';

interface SeenActivityModalProps {
  currentUser: UserProfile;
  realtimeTick: number;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

type ActivityTab = 'feed' | 'receipts';
type KindFilter = 'all' | 'message' | 'material' | 'question' | 'quiz';
type RoleFilter = 'all' | 'student' | 'parent';
type ReceiptFilter = 'all' | 'read' | 'unread';

export const SeenActivityModal: React.FC<SeenActivityModalProps> = ({
  currentUser,
  realtimeTick,
  onClose,
  onNotify,
}) => {
  const [tab, setTab] = useState<ActivityTab>('feed');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [receiptFilter, setReceiptFilter] = useState<ReceiptFilter>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [activities, setActivities] = useState<SeenActivityItem[]>([]);
  const [receipts, setReceipts] = useState<MessageReceiptItem[]>([]);

  const loadSeenActivity = useCallback(async () => {
    try {
      const res = await apiRequest<{
        activities: SeenActivityItem[];
        message_receipts: MessageReceiptItem[];
      }>('/api/seen-activity');
      setActivities(res.activities || []);
      setReceipts(res.message_receipts || []);
    } catch (err: any) {
      onNotify(err.message || 'Could not load seen activity.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadSeenActivity();
  }, [loadSeenActivity, realtimeTick]);

  const counts = useMemo(() => {
    const msgs = activities.filter((a) => a.kind === 'message').length;
    const mats = activities.filter((a) => a.kind === 'material').length;
    const qs = activities.filter((a) => a.kind === 'question').length;
    const qzs = activities.filter((a) => a.kind === 'quiz').length;
    const readCount = receipts.filter((r) => r.read).length;
    return {
      total: activities.length,
      msgs,
      mats,
      qs,
      qzs,
      readCount,
      receiptTotal: receipts.length,
    };
  }, [activities, receipts]);

  const filteredActivities = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activities.filter((a) => {
      if (kindFilter !== 'all' && a.kind !== kindFilter) return false;
      if (roleFilter !== 'all' && a.viewer_role !== roleFilter) return false;
      if (!q) return true;
      return (
        a.viewer_name.toLowerCase().includes(q) ||
        a.item_title.toLowerCase().includes(q) ||
        (a.detail || '').toLowerCase().includes(q)
      );
    });
  }, [activities, kindFilter, roleFilter, search]);

  const filteredReceipts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return receipts.filter((r) => {
      if (receiptFilter === 'read' && !r.read) return false;
      if (receiptFilter === 'unread' && r.read) return false;
      if (roleFilter !== 'all' && r.recipient_role !== roleFilter) return false;
      if (!q) return true;
      return (
        r.recipient_name.toLowerCase().includes(q) ||
        r.sender_name.toLowerCase().includes(q) ||
        r.body_preview.toLowerCase().includes(q) ||
        (r.broadcast_label || '').toLowerCase().includes(q)
      );
    });
  }, [receipts, receiptFilter, roleFilter, search]);

  const renderKindMeta = (kind: SeenActivityItem['kind']) => {
    switch (kind) {
      case 'message':
        return {
          label: 'Message',
          cls: 'bg-sky-100 text-sky-800',
          icon: <MessageSquare className="h-3.5 w-3.5 text-sky-700" />,
        };
      case 'material':
        return {
          label: 'Material',
          cls: 'bg-blue-100 text-blue-800',
          icon: <FolderOpen className="h-3.5 w-3.5 text-blue-700" />,
        };
      case 'question':
        return {
          label: 'Question',
          cls: 'bg-amber-100 text-amber-900',
          icon: <Layers className="h-3.5 w-3.5 text-amber-700" />,
        };
      case 'quiz':
        return {
          label: 'Quiz',
          cls: 'bg-teal-100 text-teal-800',
          icon: <CheckSquare className="h-3.5 w-3.5 text-teal-700" />,
        };
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-2 sm:p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Live Student and Parent Seen Activity"
      onClick={onClose}
    >
      <div
        className="flex h-[90dvh] sm:h-[85vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 border border-teal-200">
              <Eye className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                Seen Activity &amp; Read Receipts
              </h3>
              <p className="text-xs text-slate-500 truncate">
                {currentUser.role === 'owner'
                  ? 'Platform-wide tracking across all students & parents for messages, materials, questions, and quizzes'
                  : 'Live tracking of when your students or their parents view messages, materials, questions, and quizzes'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadSeenActivity()}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
              aria-label="Close seen activity"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Summary KPI Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-3 sm:px-6">
          <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
            <p className="text-[11px] font-semibold text-slate-500">Total Seen Events</p>
            <p className="text-lg font-extrabold text-slate-900 tabular-nums">{counts.total}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
            <p className="text-[11px] font-semibold text-slate-500">Messages Seen</p>
            <p className="text-lg font-extrabold text-sky-700 tabular-nums">
              {counts.readCount}
              <span className="text-xs font-semibold text-slate-400"> / {counts.receiptTotal}</span>
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
            <p className="text-[11px] font-semibold text-slate-500">Materials Opened</p>
            <p className="text-lg font-extrabold text-blue-700 tabular-nums">{counts.mats}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
            <p className="text-[11px] font-semibold text-slate-500">Questions Viewed</p>
            <p className="text-lg font-extrabold text-amber-700 tabular-nums">{counts.qs}</p>
          </div>
          <div className="col-span-2 sm:col-span-1 rounded-xl border border-slate-200 bg-white px-3 py-2">
            <p className="text-[11px] font-semibold text-slate-500">Quizzes Opened</p>
            <p className="text-lg font-extrabold text-teal-700 tabular-nums">{counts.qzs}</p>
          </div>
        </div>

        {/* Sub-Tabs & Filters */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5 sm:px-6">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTab('feed')}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                tab === 'feed'
                  ? 'bg-teal-600 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              All Seen Activity ({activities.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('receipts')}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                tab === 'receipts'
                  ? 'bg-teal-600 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              Message Receipts ({receipts.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {tab === 'feed' ? (
              <select
                value={kindFilter}
                onChange={(e) => setKindFilter(e.target.value as KindFilter)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
              >
                <option value="all">All Content Types</option>
                <option value="message">Messages</option>
                <option value="material">Materials</option>
                <option value="question">Questions</option>
                <option value="quiz">Quizzes</option>
              </select>
            ) : (
              <select
                value={receiptFilter}
                onChange={(e) => setReceiptFilter(e.target.value as ReceiptFilter)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
              >
                <option value="all">All Messages</option>
                <option value="read">Seen Only</option>
                <option value="unread">Unread Only</option>
              </select>
            )}

            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as RoleFilter)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
            >
              <option value="all">Students &amp; Parents</option>
              <option value="student">Students Only</option>
              <option value="parent">Parents Only</option>
            </select>

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search student, parent, item…"
                className="w-48 sm:w-56 rounded-lg border border-slate-300 pl-8 pr-3 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {loading ? (
            <p className="py-12 text-center text-sm text-slate-500">Loading seen activity…</p>
          ) : tab === 'feed' ? (
            filteredActivities.length === 0 ? (
              <p className="py-12 text-center text-sm text-slate-500">
                No seen activity matches the current filter yet.
              </p>
            ) : (
              <div className="space-y-2">
                {filteredActivities.map((a) => {
                  const meta = renderKindMeta(a.kind);
                  return (
                    <div
                      key={a.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 hover:bg-slate-50/70"
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100">
                          {meta.icon}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-xs text-slate-900">{a.viewer_name}</span>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                a.viewer_role === 'parent'
                                  ? 'bg-indigo-100 text-indigo-800'
                                  : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              {a.viewer_role}
                            </span>
                            <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${meta.cls}`}>
                              {meta.label}
                            </span>
                            {a.view_count && a.view_count > 1 && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 tabular-nums">
                                {a.view_count}× viewed
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs font-medium text-slate-700 truncate">
                            {a.item_title}
                            {a.detail ? <span className="text-slate-400"> · {a.detail}</span> : null}
                          </p>
                        </div>
                      </div>

                      <div className="shrink-0 text-right text-[11px] text-slate-500 tabular-nums">
                        <p className="font-semibold text-slate-700">
                          Seen {new Date(a.seen_at).toLocaleString([], {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                        {a.first_seen_at && a.first_seen_at !== a.seen_at && (
                          <p className="text-[10px] text-slate-400">
                            First: {new Date(a.first_seen_at).toLocaleString([], {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : filteredReceipts.length === 0 ? (
            <p className="py-12 text-center text-sm text-slate-500">
              No message receipts match the current filter yet.
            </p>
          ) : (
            <div className="space-y-2">
              {filteredReceipts.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="font-bold text-slate-900">{r.recipient_name}</span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                          r.recipient_role === 'parent'
                            ? 'bg-indigo-100 text-indigo-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {r.recipient_role}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="text-[11px] text-slate-600">From {r.sender_name}</span>
                      {r.broadcast_label && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                          {r.broadcast_label}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-700 truncate">{r.body_preview}</p>
                    <p className="text-[10px] text-slate-400 tabular-nums">
                      Sent {new Date(r.created_at).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                  </div>

                  <div className="shrink-0">
                    {r.read ? (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-bold text-emerald-800 tabular-nums">
                        <CheckCheck className="h-3.5 w-3.5 text-emerald-700" />
                        Seen{' '}
                        {r.read_at
                          ? new Date(r.read_at).toLocaleString([], {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : ''}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                        <Clock className="h-3.5 w-3.5 text-slate-500" />
                        Unread
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
