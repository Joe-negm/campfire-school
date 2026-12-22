import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Award, Download, Film, Image as ImageIcon, Plus, QrCode, RefreshCw, Search, SmilePlus, Trash2, X } from 'lucide-react';
import { apiRequest, uploadFile } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { assignPlaces, drawCertificatePDF, formatRankPlaceLabel, placeWord } from '../lib/ranking';
import { getSchoolPortalUrl, resolveSafeUploadImageUrl, resolveSchoolTheme } from '../lib/schoolPwa';
import { UserAvatar } from './UserAvatar';
import type {
  FeedMediaItem,
  FeedPost,
  LeaderboardStudent,
  SchoolClass,
  UserProfile,
  WeeklyCertificate,
  YearGroupConfig,
} from '../types';

const FEED_EMOJI_OPTIONS = ['👍', '❤️', '🎉', '👏', '🔥', '🤩', '💡'] as const;

interface CommunityViewsProps {
  tab: 'feed' | 'certificates' | 'leaderboard' | 'class-leaderboard';
  currentUser: UserProfile;
  users: UserProfile[];
  classes?: SchoolClass[];
  yearGroups?: YearGroupConfig[];
  realtimeTick?: number;
  readOnly?: boolean;
  addOnly?: boolean;
  onOpenZoom: (url: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const CERTIFICATE_PRESETS_EN = [
  'Certificate of Achievement',
  'Academic Excellence Award',
  'Most Improved Student',
  'Problem Solving Champion',
  'Reading & Listening Star',
  'Outstanding Classroom Effort',
];

const CERTIFICATE_PRESETS_AR = [
  'شهادة تقدير وتفوق',
  'جائزة التميز الأكاديمي',
  'الطالب الأكثر تطوراً',
  'بطل حل المسائل',
  'نجم القراءة والاستماع',
  'جهد صفي متميز',
];

export const CommunityViews: React.FC<CommunityViewsProps> = ({
  tab,
  currentUser,
  users,
  classes = [],
  yearGroups = [],
  realtimeTick = 0,
  readOnly = false,
  addOnly = false,
  onOpenZoom,
  onNotify,
}) => {
  const { lang } = useI18n();
  const ar = lang === 'ar';
  const canAdd = !readOnly || addOnly;
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [postContent, setPostContent] = useState('');
  const [postYearGroup, setPostYearGroup] = useState('');
  const [feedYearGroupFilter, setFeedYearGroupFilter] = useState('all');
  const [pendingMedia, setPendingMedia] = useState<FeedMediaItem[]>([]);
  const [uploadingFeedMedia, setUploadingFeedMedia] = useState(false);
  const [posting, setPosting] = useState(false);
  const [openEmojiPickerPostId, setOpenEmojiPickerPostId] = useState<string | null>(null);
  const [reactingKey, setReactingKey] = useState<string | null>(null);
  const feedMediaInputRef = useRef<HTMLInputElement>(null);

  const [certs, setCerts] = useState<WeeklyCertificate[]>([]);
  const [downloadingCertId, setDownloadingCertId] = useState<string | null>(null);
  const [leaderboardStudents, setLeaderboardStudents] = useState<LeaderboardStudent[]>([]);
  const [lbLoaded, setLbLoaded] = useState(false);
  const [certYearGroupFilter, setCertYearGroupFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [lbYearGroupFilter, setLbYearGroupFilter] = useState<string>(
    currentUser.role === 'student' && currentUser.year_group ? currentUser.year_group : 'all',
  );

  // Teacher / Admin / Owner Custom Certificate Builder State
  const [certClassFilter, setCertClassFilter] = useState('all');
  const [certStudentIds, setCertStudentIds] = useState<string[]>([]);
  const [certTitle, setCertTitle] = useState(ar ? 'شهادة تقدير وتفوق' : 'Certificate of Achievement');
  const [certReason, setCertReason] = useState('');
  const [certDate, setCertDate] = useState(new Date().toISOString().slice(0, 10));
  const [certRankInput, setCertRankInput] = useState('');
  const [issuingCert, setIssuingCert] = useState(false);
  const [confirmDeleteCertId, setConfirmDeleteCertId] = useState<string | null>(null);

  const yearGroupOptions = useMemo(() => {
    const names = new Set<string>();
    for (const yg of yearGroups) {
      if (yg.name) names.add(yg.name);
    }
    for (const u of users) {
      if (u.role === 'student' && u.year_group) names.add(u.year_group);
    }
    for (const s of leaderboardStudents) {
      if (s.year_group) names.add(s.year_group);
    }
    for (const c of classes) {
      const yg = c.year_group || c.stage;
      if (yg) names.add(yg);
    }
    return Array.from(names);
  }, [classes, leaderboardStudents, users, yearGroups]);

  const loadFeed = useCallback(async () => {
    try {
      const res = await apiRequest<{ posts: FeedPost[] }>('/api/posts');
      setPosts(res.posts || []);
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  }, [onNotify]);

  const loadCerts = useCallback(async () => {
    try {
      const res = await apiRequest<{ certificates: WeeklyCertificate[] }>('/api/certificates');
      setCerts(res.certificates || []);
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  }, [onNotify]);

  const loadLeaderboard = useCallback(async () => {
    try {
      const res = await apiRequest<{ students: LeaderboardStudent[] }>('/api/leaderboard');
      setLeaderboardStudents(res.students || []);
      setLbLoaded(true);
    } catch (err: any) {
      onNotify(err.message || (ar ? 'تعذر تحميل لوحة المتصدرين.' : 'Could not load leaderboard.'), 'error');
    }
  }, [ar, onNotify]);

  useEffect(() => {
    if (tab === 'feed') loadFeed();
    if (tab === 'certificates') loadCerts();
    if (tab === 'leaderboard' || tab === 'class-leaderboard') loadLeaderboard();
  }, [loadCerts, loadFeed, loadLeaderboard, tab, realtimeTick]);

  const accessibleStudents = useMemo(() => {
    return users
      .filter((u) => {
        if (u.role !== 'student') return false;
        if (currentUser.role === 'owner') return true;
        return (u.school_id ?? null) === (currentUser.school_id ?? null);
      })
      .sort((a, b) => a.full_name.localeCompare(b.full_name));
  }, [currentUser, users]);

  const filteredCertStudents = useMemo(() => {
    return accessibleStudents.filter((s) => certClassFilter === 'all' || s.class_id === certClassFilter);
  }, [accessibleStudents, certClassFilter]);

  const studentLiveRankMap = useMemo(() => {
    const out = new Map<string, number>();
    const buckets = new Map<string, UserProfile[]>();
    for (const st of users) {
      if (st.role !== 'student') continue;
      const yg = (st.year_group || classes.find((c) => c.id === st.class_id)?.year_group || '').trim().toLowerCase();
      const key = `${st.school_id || 'default'}::${yg || 'general'}`;
      const arr = buckets.get(key) || [];
      arr.push(st);
      buckets.set(key, arr);
    }
    for (const bucket of buckets.values()) {
      const ranked = assignPlaces(bucket);
      for (const r of ranked) {
        out.set(r.id, r.rank);
      }
    }
    return out;
  }, [classes, users]);

  if (tab === 'feed') {
    const handleFeedFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(e.target.files || []);
      if (files.length === 0) return;
      setUploadingFeedMedia(true);
      try {
        const added: FeedMediaItem[] = [];
        for (const file of files) {
          const uploaded = await uploadFile(file);
          const isVideo =
            file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogv)$/i.test(file.name);
          added.push({
            kind: isVideo ? 'video' : 'image',
            url: uploaded.url,
            name: file.name,
          });
        }
        setPendingMedia((prev) => [...prev, ...added].slice(0, 8));
      } catch (err: any) {
        onNotify(err.message || (ar ? 'تعذر رفع الوسائط.' : 'Could not upload media.'), 'error');
      } finally {
        setUploadingFeedMedia(false);
        if (feedMediaInputRef.current) feedMediaInputRef.current.value = '';
      }
    };

    const handleCreatePost = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!postContent.trim() && pendingMedia.length === 0) {
        onNotify(ar ? 'أضف نصاً أو صورة أو فيديو.' : 'Add text, an image, or a video.', 'error');
        return;
      }
      setPosting(true);
      try {
        const firstImage = pendingMedia.find((m) => m.kind === 'image')?.url || null;
        const firstVideo = pendingMedia.find((m) => m.kind === 'video')?.url || null;
        await apiRequest('/api/posts', {
          method: 'POST',
          body: JSON.stringify({
            content: postContent.trim() || null,
            image_url: firstImage,
            video_url: firstVideo,
            media: pendingMedia,
            target_year_group:
              ['owner', 'admin', 'teacher'].includes(currentUser.role) && postYearGroup
                ? postYearGroup
                : null,
          }),
        });
        setPostContent('');
        setPostYearGroup('');
        setPendingMedia([]);
        onNotify(ar ? 'تم النشر في الساحة التعليمية!' : 'Posted to Campfire Feed!', 'success');
        await loadFeed();
      } catch (err: any) {
        onNotify(err.message, 'error');
      } finally {
        setPosting(false);
      }
    };

    const handleToggleReaction = async (postId: string, emoji: string) => {
      if (readOnly) return;
      const key = `${postId}:${emoji}`;
      setReactingKey(key);
      setOpenEmojiPickerPostId(null);
      try {
        const res = await apiRequest<{ post: FeedPost }>(`/api/posts/${postId}/react`, {
          method: 'POST',
          body: JSON.stringify({ emoji }),
        });
        setPosts((prev) => prev.map((item) => (item.id === postId ? res.post : item)));
      } catch (err: any) {
        onNotify(err.message || (ar ? 'تعذر تحديث التفاعل.' : 'Could not update reaction.'), 'error');
      } finally {
        setReactingKey(null);
      }
    };

    const isStaffAuthor = ['owner', 'admin', 'teacher'].includes(currentUser.role);
    const visiblePosts = posts.filter((p) => {
      if (feedYearGroupFilter === 'all') return true;
      return (p.target_year_group || '').toLowerCase() === feedYearGroupFilter.toLowerCase();
    });

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-2xl font-bold text-slate-900">
              {ar ? 'الساحة التعليمية' : 'Campfire Feed'}
            </h2>
            <p className="mt-0.5 text-sm text-slate-600 break-words">
              {ar
                ? 'شارك تحديثات الفصل والصور ومقاطع الفيديو مع مجتمع مدرستك.'
                : 'Share classroom updates, photos, and videos with your school community.'}
            </p>
          </div>
          {isStaffAuthor && yearGroupOptions.length > 0 && (
            <div className="flex items-center gap-2 shrink-0">
              <label htmlFor="feed-yg-filter" className="text-xs font-semibold text-slate-600">
                {ar ? 'المرحلة الدراسية:' : 'Year Group:'}
              </label>
              <select
                id="feed-yg-filter"
                value={feedYearGroupFilter}
                onChange={(e) => setFeedYearGroupFilter(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
              >
                <option value="all">{ar ? 'جميع المنشورات' : 'All Posts'}</option>
                {yearGroupOptions.map((yg) => (
                  <option key={yg} value={yg}>
                    {yg}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {canAdd && (
          <form onSubmit={handleCreatePost} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900">
                {ar ? 'مشاركة تحديث جديد' : 'Share an Update'}
              </h3>
              {isStaffAuthor && yearGroupOptions.length > 0 && (
                <select
                  value={postYearGroup}
                  onChange={(e) => setPostYearGroup(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800"
                >
                  <option value="">{ar ? 'جميع المراحل (على مستوى المدرسة)' : 'All Year Groups (School-Wide)'}</option>
                  {yearGroupOptions.map((yg) => (
                    <option key={yg} value={yg}>
                      {ar ? `فقط ${yg}` : `Only ${yg}`}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <textarea
              rows={3}
              dir="auto"
              placeholder={ar ? 'اكتب تحديثاً أو شارك مشروعاً أو احتفل بإنجاز الفصل…' : 'Write an update, share a project, or celebrate a class win…'}
              value={postContent}
              onChange={(e) => setPostContent(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />

            {pendingMedia.length > 0 && (
              <div className="grid gap-3 sm:grid-cols-2">
                {pendingMedia.map((m, idx) => (
                  <div key={idx} className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-2">
                    <button
                      type="button"
                      onClick={() => setPendingMedia((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute end-3 top-3 z-10 rounded-full bg-slate-900/75 p-1 text-white hover:bg-rose-600 cursor-pointer"
                      aria-label={ar ? 'إزالة الوسائط' : 'Remove media'}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                    {m.kind === 'video' ? (
                      <video
                        controls
                        playsInline
                        preload="metadata"
                        src={m.url}
                        className="max-h-52 w-full rounded-lg bg-slate-950"
                      />
                    ) : (
                      <img
                        src={m.url}
                        alt={m.name || 'Preview'}
                        referrerPolicy="no-referrer"
                        className="max-h-52 w-full rounded-lg object-contain"
                      />
                    )}
                    {m.name && (
                      <p className="mt-1 truncate text-[11px] font-medium text-slate-600">{m.name}</p>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={feedMediaInputRef}
                  type="file"
                  multiple
                  accept="image/*,video/*,.mp4,.webm,.mov,.m4v"
                  onChange={handleFeedFiles}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingFeedMedia}
                  onClick={() => feedMediaInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                >
                  <ImageIcon className="h-3.5 w-3.5 text-teal-600" />
                  <Film className="h-3.5 w-3.5 text-indigo-600" />
                  {uploadingFeedMedia
                    ? (ar ? 'جارٍ رفع الوسائط…' : 'Uploading media…')
                    : (ar ? 'إضافة صور / فيديو' : 'Add Images / Videos')}
                </button>
              </div>
              <button
                type="submit"
                disabled={posting || uploadingFeedMedia || (!postContent.trim() && pendingMedia.length === 0)}
                className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
              >
                {posting ? (ar ? 'جارٍ النشر…' : 'Posting…') : (ar ? 'نشر المنشور' : 'Publish Post')}
              </button>
            </div>
          </form>
        )}

        <div className="space-y-4">
          {visiblePosts.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              {ar ? 'لا توجد منشورات بعد. كن أول من يشارك!' : 'No posts yet. Be the first to share!'}
            </div>
          ) : (
            visiblePosts.map((p) => {
              const canDelete =
                !readOnly &&
                (['owner', 'admin', 'teacher'].includes(currentUser.role) || p.author_id === currentUser.id);
              const authorAvatar =
                p.author_avatar_url || users.find((u) => u.id === p.author_id)?.avatar_url || null;
              const mediaList: FeedMediaItem[] =
                p.media && p.media.length > 0
                  ? p.media
                  : [
                      ...(p.image_url ? [{ kind: 'image' as const, url: p.image_url }] : []),
                      ...(p.video_url ? [{ kind: 'video' as const, url: p.video_url }] : []),
                    ];
              return (
                <article key={p.id} className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <UserAvatar name={p.author_name} avatarUrl={authorAvatar} size="sm" />
                      <div className="min-w-0">
                        <p dir="auto" className="text-sm font-bold text-slate-900 break-words">
                          {p.author_name}{' '}
                          <span className="text-xs font-normal capitalize text-slate-500">
                            · {p.author_role}
                            {p.target_year_group ? ` · ${p.target_year_group}` : ''}
                          </span>
                        </p>
                        <p className="text-xs text-slate-400">{new Date(p.created_at).toLocaleString()}</p>
                      </div>
                    </div>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/posts/${p.id}`, { method: 'DELETE' });
                          await loadFeed();
                        }}
                        className="text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                        aria-label={ar ? 'حذف المنشور' : 'Delete post'}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  {p.content && <p dir="auto" className="mt-3 whitespace-pre-wrap text-sm text-slate-800 break-words">{p.content}</p>}
                  {mediaList.length > 0 && (
                    <div
                      className={`mt-3 grid gap-3 ${
                        mediaList.length > 1 ? 'sm:grid-cols-2' : 'grid-cols-1'
                      }`}
                    >
                      {mediaList.map((m, idx) =>
                        m.kind === 'video' ? (
                          <video
                            key={idx}
                            controls
                            playsInline
                            preload="metadata"
                            src={m.url}
                            className="max-h-96 w-full rounded-lg bg-slate-950"
                          />
                        ) : (
                          <img
                            key={idx}
                            src={m.url}
                            alt={m.name || 'Feed attachment'}
                            referrerPolicy="no-referrer"
                            onClick={() => onOpenZoom(m.url)}
                            className="max-h-80 w-full cursor-zoom-in rounded-lg bg-slate-50 object-contain"
                          />
                        ),
                      )}
                    </div>
                  )}

                  {/* Emoji Reactions Bar (No Comments) */}
                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                    {!readOnly && (
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() =>
                            setOpenEmojiPickerPostId((prev) => (prev === p.id ? null : p.id))
                          }
                          aria-label={ar ? 'إضافة تفاعل' : 'Add emoji reaction'}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                            openEmojiPickerPostId === p.id
                              ? 'border-teal-600 bg-teal-50 text-teal-800'
                              : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <SmilePlus className="h-3.5 w-3.5 text-teal-600" />
                          <span>{ar ? 'تفاعل' : 'React'}</span>
                        </button>

                        {openEmojiPickerPostId === p.id && (
                          <div className="absolute start-0 bottom-full mb-2 z-20 flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
                            {FEED_EMOJI_OPTIONS.map((emoji) => {
                              const userIds = p.reactions?.[emoji] || [];
                              const iReacted = userIds.includes(currentUser.id);
                              return (
                                <button
                                  key={emoji}
                                  type="button"
                                  disabled={reactingKey === `${p.id}:${emoji}`}
                                  onClick={() => handleToggleReaction(p.id, emoji)}
                                  className={`flex h-8 w-8 items-center justify-center rounded-lg text-base transition cursor-pointer ${
                                    iReacted
                                      ? 'bg-teal-100 ring-1 ring-teal-500'
                                      : 'hover:bg-slate-100'
                                  }`}
                                  title={`React with ${emoji}`}
                                >
                                  {emoji}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {FEED_EMOJI_OPTIONS.map((emoji) => {
                      const reactorIds = p.reactions?.[emoji] || [];
                      if (reactorIds.length === 0) return null;
                      const iReacted = reactorIds.includes(currentUser.id);
                      const reactorNames = reactorIds
                        .map((uid) => users.find((u) => u.id === uid)?.full_name || 'Member')
                        .join(', ');
                      return (
                        <button
                          key={emoji}
                          type="button"
                          disabled={readOnly || reactingKey === `${p.id}:${emoji}`}
                          onClick={() => handleToggleReaction(p.id, emoji)}
                          title={reactorNames}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold tabular-nums transition ${
                            readOnly ? 'cursor-default' : 'cursor-pointer'
                          } ${
                            iReacted
                              ? 'border-teal-600 bg-teal-50 text-teal-900'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <span className="text-sm leading-none">{emoji}</span>
                          <span>{reactorIds.length}</span>
                        </button>
                      );
                    })}
                  </div>
                </article>
              );
            })
          )}
        </div>
      </div>
    );
  }

  if (tab === 'certificates') {
    const canGenerateWeekly = canAdd && (currentUser.role === 'owner' || currentUser.role === 'admin');
    const canIssueCustom =
      canAdd && (currentUser.role === 'owner' || currentUser.role === 'admin' || currentUser.role === 'teacher');

    const handleIssueCertificate = async (e: React.FormEvent) => {
      e.preventDefault();
      if (certStudentIds.length === 0) {
        onNotify(ar ? 'اختر طالباً واحداً على الأقل أولاً.' : 'Select at least one student first.', 'error');
        return;
      }
      setIssuingCert(true);
      try {
        const parsedRank = Number(certRankInput.trim());
        const validRank =
          Number.isInteger(parsedRank) && parsedRank >= 1 && parsedRank <= 999 ? parsedRank : undefined;
        const res = await apiRequest<{ created: number; certificates: WeeklyCertificate[] }>(
          '/api/certificates/issue',
          {
            method: 'POST',
            body: JSON.stringify({
              student_ids: certStudentIds,
              title: certTitle.trim() || (ar ? 'شهادة تقدير وتفوق' : 'Certificate of Achievement'),
              reason: certReason.trim(),
              award_date: certDate,
              ...(validRank ? { rank: validRank } : {}),
            }),
          },
        );
        onNotify(
          ar
            ? `تم إصدار ${res.created} شهادة! يمكنك تنزيل ملف PDF مباشرة أدناه.`
            : `Generated ${res.created} certificate(s)! You can download the PDF right below.`,
          'success',
        );
        setCertStudentIds([]);
        setCertReason('');
        setCertRankInput('');
        await loadCerts();
      } catch (err: any) {
        onNotify(err.message || (ar ? 'تعذر إصدار الشهادة.' : 'Could not generate certificate.'), 'error');
      } finally {
        setIssuingCert(false);
      }
    };

    const toggleStudentForCert = (sid: string) => {
      setCertStudentIds((prev) => (prev.includes(sid) ? prev.filter((x) => x !== sid) : [...prev, sid]));
    };

    const certYearGroups = Array.from(
      new Set(certs.map((c) => c.year_group || '').filter(Boolean)),
    );
    const visibleCerts = certs.filter(
      (c) => certYearGroupFilter === 'all' || (c.year_group || '') === certYearGroupFilter,
    );

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-2xl font-bold text-slate-900">
              {ar ? 'شهادات الطلاب' : 'Student Certificates'}
            </h2>
            <p className="mt-0.5 text-sm text-slate-600 break-words">
              {ar
                ? 'شهادات المراكز الثلاثة الأولى الأسبوعية لكل مرحلة دراسية (شاملة التعادل) وجوائز المعلمين المخصصة.'
                : 'Top-3 Weekly Certificates per Year Group (including shared ties) and custom teacher awards.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {certYearGroups.length > 0 && (
              <select
                value={certYearGroupFilter}
                onChange={(e) => setCertYearGroupFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
              >
                <option value="all">
                  {ar ? `جميع المراحل الدراسية (${certs.length})` : `All Year Groups (${certs.length})`}
                </option>
                {certYearGroups.map((yg) => (
                  <option key={yg} value={yg}>
                    {yg}
                  </option>
                ))}
              </select>
            )}
            {canGenerateWeekly && (
              <button
                type="button"
                onClick={async () => {
                  const res = await apiRequest<{ created: number }>('/api/certificates/generate', {
                    method: 'POST',
                  });
                  onNotify(
                    ar
                      ? `تم إصدار ${res.created} شهادة أسبوعية للمراكز الثلاثة الأولى عبر المراحل.`
                      : `Generated ${res.created} weekly top-3 certificate(s) across Year Groups.`,
                    'success',
                  );
                  await loadCerts();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {ar ? 'إصدار شهادات الأوائل الأسبوعية' : 'Generate Weekly Top-3 Batch'}
              </button>
            )}
          </div>
        </div>

        {canIssueCustom && (
          <form onSubmit={handleIssueCertificate} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900">
                  {ar ? 'إصدار شهادة طالب مخصصة' : 'Generate Student Certificate'}
                </h3>
                <p className="text-xs text-slate-500 break-words">
                  {ar
                    ? 'امنح شهادة PDF قابلة للتنزيل لطالب واحد أو عدة طلاب فوراً.'
                    : 'Award a downloadable PDF certificate to one or multiple students right away.'}
                </p>
              </div>
              {filteredCertStudents.length > 0 && (
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setCertStudentIds(filteredCertStudents.map((s) => s.id))}
                    className="font-semibold text-teal-700 hover:underline cursor-pointer"
                  >
                    {ar ? `تحديد الكل (${filteredCertStudents.length})` : `Select All (${filteredCertStudents.length})`}
                  </button>
                  {certStudentIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCertStudentIds([])}
                      className="font-semibold text-slate-500 hover:underline cursor-pointer"
                    >
                      {ar ? 'مسح' : 'Clear'}
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {ar ? 'تصفية الفصل' : 'Filter Class'}
                </label>
                <select
                  value={certClassFilter}
                  onChange={(e) => setCertClassFilter(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="all">
                    {ar ? `جميع طلابي (${accessibleStudents.length})` : `All My Students (${accessibleStudents.length})`}
                  </option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {ar ? 'عنوان الشهادة' : 'Certificate Title'}
                </label>
                <input
                  type="text"
                  dir="auto"
                  list="certificate-title-presets"
                  value={certTitle}
                  onChange={(e) => setCertTitle(e.target.value)}
                  placeholder={ar ? 'شهادة تقدير وتفوق' : 'Certificate of Achievement'}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <datalist id="certificate-title-presets">
                  {(ar ? CERTIFICATE_PRESETS_AR : CERTIFICATE_PRESETS_EN).map((preset) => (
                    <option key={preset} value={preset} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {ar ? 'المركز / الترتيب (اختياري)' : 'Place / Rank (Optional)'}
                </label>
                <input
                  type="number"
                  min={1}
                  max={999}
                  value={certRankInput}
                  onChange={(e) => setCertRankInput(e.target.value)}
                  placeholder={ar ? 'تلقائي حسب نقاط الطالب' : 'Auto from student rank'}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {ar ? 'تاريخ المنح' : 'Award Date'}
                </label>
                <input
                  type="date"
                  value={certDate}
                  onChange={(e) => setCertDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                {ar
                  ? `اختر الطلاب (${certStudentIds.length} محدد)`
                  : `Select Student(s) (${certStudentIds.length} selected)`}
              </label>
              {filteredCertStudents.length === 0 ? (
                <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
                  {ar ? 'لا يوجد طلاب في هذه التصفية.' : 'No students found in this filter.'}
                </p>
              ) : (
                <div className="grid max-h-40 gap-2 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredCertStudents.map((st) => {
                    const checked = certStudentIds.includes(st.id);
                    const clsName = classes.find((c) => c.id === st.class_id)?.name;
                    const liveRank = studentLiveRankMap.get(st.id) || 1;
                    return (
                      <label
                        key={st.id}
                        className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs cursor-pointer transition ${
                          checked
                            ? 'border-teal-500 bg-teal-50 font-semibold text-teal-950'
                            : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleStudentForCert(st.id)}
                            className="accent-teal-600 shrink-0"
                          />
                          <span dir="auto" className="truncate">
                            {st.full_name}
                            {clsName ? ` (${clsName})` : ''}
                          </span>
                        </span>
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 shrink-0 tabular-nums">
                          #{liveRank}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {ar ? 'سبب التقدير / الإنجاز' : 'Achievement Note / Reason'}
                </label>
                <input
                  type="text"
                  dir="auto"
                  placeholder={ar ? 'مثال: لإتقان الكسور والتعاون المتميز في الفصل' : 'e.g. For mastering fractions and showing great teamwork in class'}
                  value={certReason}
                  onChange={(e) => setCertReason(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={issuingCert || certStudentIds.length === 0}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                {issuingCert
                  ? (ar ? 'جارٍ الإصدار…' : 'Generating…')
                  : (ar ? 'إصدار الشهادة' : 'Generate Certificate')}
              </button>
            </div>
          </form>
        )}

        {visibleCerts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <Award className="mx-auto h-10 w-10 text-amber-500" />
            <p className="mt-3 text-sm font-semibold text-slate-800">
              {ar ? 'لم تصدر شهادات بعد' : 'No certificates issued yet'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {ar
                ? 'استخدم نموذج الإصدار أعلاه لمنح الشهادات لأي طالب في أي وقت.'
                : 'Use the generator above to award certificates to any student anytime.'}
            </p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visibleCerts.map((c) => {
              const isCustom = c.certificate_type === 'custom';
              const displayRank = c.rank > 0 ? c.rank : studentLiveRankMap.get(c.student_id) || 1;
              const certTheme = resolveSchoolTheme({
                theme_primary: c.school_theme_primary,
                theme_secondary: c.school_theme_secondary,
                theme_accent: c.school_theme_accent,
              });
              const certBgUrl = resolveSafeUploadImageUrl(c.school_background_url);
              const rankText = formatRankPlaceLabel(displayRank, lang);
              const canDeleteCert =
                !readOnly &&
                (currentUser.role === 'owner' ||
                  currentUser.role === 'admin' ||
                  (currentUser.role === 'teacher' && c.awarded_by === currentUser.id));
              return (
                <div
                  key={c.id}
                  className="relative flex flex-col justify-between overflow-hidden rounded-xl border bg-white shadow-xs"
                  style={{ borderColor: displayRank === 1 ? certTheme.accent : '#E2E8F0' }}
                >
                  {certBgUrl && (
                    <img
                      src={certBgUrl}
                      alt=""
                      aria-hidden="true"
                      referrerPolicy="no-referrer"
                      className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-[0.07]"
                    />
                  )}
                  <div className="relative z-10">
                    <div
                      className="relative overflow-hidden flex items-center justify-between gap-2 px-4 py-2.5 border-b-2"
                      style={{
                        background: `linear-gradient(135deg, ${certTheme.primary} 0%, ${certTheme.secondary} 100%)`,
                        borderBottomColor: certTheme.accent,
                      }}
                    >
                      {certBgUrl && (
                        <img
                          src={certBgUrl}
                          alt=""
                          aria-hidden="true"
                          referrerPolicy="no-referrer"
                          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20"
                        />
                      )}
                      <div className="relative z-10 flex items-center gap-2 min-w-0">
                        {c.school_logo_url ? (
                          <img
                            src={c.school_logo_url}
                            alt={`${c.school_name || 'School'} logo`}
                            referrerPolicy="no-referrer"
                            className="h-7 w-7 rounded-md border border-white/40 bg-white object-contain p-0.5 shrink-0"
                          />
                        ) : (
                          <span
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/40 bg-white text-[10px] font-extrabold shrink-0"
                            style={{ color: certTheme.primary }}
                          >
                            {((c.school_name || 'S').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || 'S')}
                          </span>
                        )}
                        <span dir="auto" className="truncate text-xs font-bold text-white">
                          {c.school_name || (ar ? 'بوابة المدرسة' : 'School Portal')}
                        </span>
                      </div>
                      <span
                        className="relative z-10 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold shrink-0"
                        style={{
                          backgroundColor: `${certTheme.accent}2E`,
                          border: `1px solid ${certTheme.accent}`,
                          color: '#FEF08A',
                        }}
                      >
                        <QrCode className="h-3 w-3" />
                        QR
                      </span>
                    </div>

                    <div className="p-5 pb-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <span
                            className="inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-extrabold"
                            style={{
                              backgroundColor: `${certTheme.accent}26`,
                              color: certTheme.primary,
                              border: `1px solid ${certTheme.accent}88`,
                            }}
                          >
                            {rankText}
                          </span>
                          {c.year_group && (
                            <span className="text-[11px] font-semibold text-slate-600 truncate">
                              {c.year_group}
                            </span>
                          )}
                        </div>
                        {canDeleteCert && (
                          confirmDeleteCertId === c.id ? (
                            <div className="flex items-center gap-1.5 text-[11px]">
                              <button
                                type="button"
                                onClick={async () => {
                                  await apiRequest(`/api/certificates/${c.id}`, { method: 'DELETE' });
                                  setConfirmDeleteCertId(null);
                                  onNotify(ar ? 'تم حذف الشهادة.' : 'Certificate removed.', 'info');
                                  await loadCerts();
                                }}
                                className="font-bold text-rose-600 hover:underline cursor-pointer"
                              >
                                {ar ? 'حذف' : 'Delete'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteCertId(null)}
                                className="text-slate-500 hover:underline cursor-pointer"
                              >
                                {ar ? 'إلغاء' : 'Cancel'}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteCertId(c.id)}
                              className="text-slate-400 hover:text-rose-600 cursor-pointer"
                              aria-label={ar ? 'حذف الشهادة' : 'Delete certificate'}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )
                        )}
                      </div>
                      <p dir="auto" className="mt-2 text-xs font-bold" style={{ color: certTheme.secondary }}>
                        {isCustom
                          ? c.title || (ar ? 'شهادة تقدير وتفوق' : 'Certificate of Achievement')
                          : ar
                            ? 'شهادة التفوق الأسبوعي'
                            : 'Weekly Challenge Honor'}
                      </p>
                      <h3 dir="auto" className="mt-1 text-lg font-bold text-slate-900">{c.student_name}</h3>
                      {isCustom ? (
                        <>
                          <p dir="auto" className="mt-2 text-xs text-slate-700 break-words">
                            {c.reason ||
                              (ar
                                ? 'تقديراً للالتزام والاجتهاد والتقدم الأكاديمي.'
                                : 'For outstanding dedication and academic progress.')}
                          </p>
                          <p className="mt-2 text-[11px] text-slate-500">
                            {ar ? 'مُنحت بواسطة' : 'Awarded by'} {c.awarded_by_name || (ar ? 'المعلم' : 'Teacher')} · {c.week_start}
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="mt-2 tabular-nums text-sm font-bold" style={{ color: certTheme.secondary }}>
                            {c.questions_solved} {ar ? 'أسئلة محلولة' : 'questions solved'}
                            {typeof c.score === 'number' ? ` · ${c.score} ${ar ? 'نقطة' : 'pts'}` : ''}
                          </p>
                          <p className="mt-1 text-xs text-slate-400">
                            {ar ? 'أسبوع' : 'Week of'} {c.week_start} – {c.week_end}
                          </p>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="relative z-10 p-5 pt-4">
                    <button
                      type="button"
                      disabled={downloadingCertId === c.id}
                      onClick={async () => {
                        setDownloadingCertId(c.id);
                        try {
                          const origin = typeof window !== 'undefined' ? window.location.origin : '';
                          await drawCertificatePDF(
                            { ...c, rank: displayRank },
                            certs,
                            {
                              lang,
                              platformUrl: c.school_id ? getSchoolPortalUrl(c.school_id, origin) : origin,
                            },
                          );
                        } finally {
                          setDownloadingCertId(null);
                        }
                      }}
                      style={{
                        background: `linear-gradient(90deg, ${certTheme.primary} 0%, ${certTheme.secondary} 100%)`,
                      }}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" style={{ color: certTheme.accent }} />
                      {downloadingCertId === c.id
                        ? ar
                          ? 'جارٍ إعداد الشهادة…'
                          : 'Preparing PDF…'
                        : ar
                          ? 'تحميل الشهادة PDF (بشعار المدرسة والمركز)'
                          : 'Download PDF Certificate (School Theme & Rank)'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // --- LEADERBOARD (SEPARATED BY YEAR GROUP, SHARED TIES ALLOWED) ---
  const leaderboardSource: Array<UserProfile | LeaderboardStudent> = lbLoaded
    ? leaderboardStudents
    : users.filter((u) => u.role === 'student');

  const studentPool = leaderboardSource.filter((u) => {
    if (u.role !== 'student') return false;
    if (tab === 'class-leaderboard') {
      if (currentUser.class_id) return u.class_id === currentUser.class_id;
      return (u.school_id ?? null) === (currentUser.school_id ?? null);
    }
    return true;
  });

  const activeLbYearGroups = Array.from(
    new Set([
      ...yearGroupOptions,
      ...studentPool.map((s) => s.year_group || 'General'),
    ]),
  ).filter((yg) =>
    studentPool.some((s) => (s.year_group || 'General').toLowerCase() === yg.toLowerCase()),
  );

  const selectedGroupsToRender =
    currentUser.role === 'student'
      ? [currentUser.year_group || activeLbYearGroups[0] || 'General']
      : lbYearGroupFilter === 'all'
        ? activeLbYearGroups.length > 0
          ? activeLbYearGroups
          : ['General']
        : [lbYearGroupFilter];

  const searchTerm = search.trim().toLowerCase();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-2xl font-bold text-slate-900">
            {tab === 'class-leaderboard'
              ? (ar ? 'لوحة متصدري فصلي' : 'My Class Leaderboard')
              : (ar ? 'لوحات متصدري المراحل الدراسية' : 'Year Group Leaderboards')}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600 break-words">
            {ar
              ? 'يُرتّب كل صف دراسي بشكل مستقل. يشترك الطلاب المتساوون في النقاط والحلول في نفس المركز.'
              : 'Each Year Group is ranked separately. Students with identical score and solved count share the same place.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {currentUser.role !== 'student' && activeLbYearGroups.length > 1 && (
            <select
              value={lbYearGroupFilter}
              onChange={(e) => setLbYearGroupFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800"
            >
              <option value="all">{ar ? 'جميع المراحل الدراسية (منفصلة)' : 'All Year Groups (Separated)'}</option>
              {activeLbYearGroups.map((yg) => (
                <option key={yg} value={yg}>
                  {yg}
                </option>
              ))}
            </select>
          )}
          <div className="relative">
            <Search className="pointer-events-none absolute start-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="search"
              placeholder={ar ? 'ابحث عن طالب أو مدرسة…' : 'Search student or school…'}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white py-2 ps-9 pe-3 text-sm"
            />
          </div>
        </div>
      </div>

      {selectedGroupsToRender.map((ygName) => {
        const groupStudents = studentPool.filter((s) =>
          currentUser.role === 'student' && activeLbYearGroups.length <= 1
            ? true
            : (s.year_group || 'General').toLowerCase() === ygName.toLowerCase(),
        );
        const ranked = assignPlaces(groupStudents);
        const podium = ranked.filter((s) => s.rank <= 3);
        const filtered = ranked.filter(
          (s) =>
            !searchTerm ||
            s.full_name.toLowerCase().includes(searchTerm) ||
            (s.school_name || '').toLowerCase().includes(searchTerm),
        );

        return (
          <section key={ygName} className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {ygName === 'General' && ar ? 'عام' : ygName} ·{' '}
                {ar ? `${ranked.length} طالب` : `${ranked.length} student${ranked.length === 1 ? '' : 's'}`}
              </h3>
              <span className="text-xs text-slate-500">
                {ar ? 'الثلاثة الأوائل يحصلون على شهادات أسبوعية' : 'Top 3 earn weekly certificates'}
              </span>
            </div>

            {podium.length > 0 && (
              <div className="grid gap-4 sm:grid-cols-3">
                {podium.map((s) => (
                  <div
                    key={s.id}
                    className={`rounded-xl border bg-white p-5 text-center ${
                      s.rank === 1 ? 'border-amber-300' : 'border-slate-200'
                    }`}
                  >
                    <p className="text-xs font-semibold text-amber-700">
                      #{s.rank} {ar ? formatRankPlaceLabel(s.rank, 'ar') : placeWord(s.rank)}{' '}
                      {s.tied ? (ar ? '· مركز مشترك' : '· Shared Place') : ''}
                    </p>
                    <div className="mt-2 flex justify-center">
                      <UserAvatar name={s.full_name} avatarUrl={s.avatar_url} size="md" />
                    </div>
                    <h4 dir="auto" className="mt-2 text-lg font-bold text-slate-900">{s.full_name}</h4>
                    <p dir="auto" className="text-xs text-slate-500">{s.school_name || (ar ? 'مدرسة' : 'School')}</p>
                    <p className="mt-3 tabular-nums text-2xl font-bold text-teal-700">
                      {s.score} {ar ? 'نقطة' : 'pts'}
                    </p>
                    <p className="text-xs text-slate-500 tabular-nums">
                      {s.questions_solved} {ar ? 'محلول' : 'solved'}
                    </p>
                  </div>
                ))}
              </div>
            )}

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[540px] border-collapse text-start text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="px-3 py-2.5 whitespace-nowrap">{ar ? 'المركز' : 'Rank'}</th>
                      <th className="px-3 py-2.5 whitespace-nowrap">{ar ? 'الطالب' : 'Student'}</th>
                      <th className="px-3 py-2.5 whitespace-nowrap">{ar ? 'المدرسة' : 'School'}</th>
                      <th className="px-3 py-2.5 whitespace-nowrap">{ar ? 'المحلول' : 'Solved'}</th>
                      <th className="px-3 py-2.5 whitespace-nowrap">{ar ? 'النقاط' : 'Score'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filtered.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-3 py-8 text-center text-sm text-slate-500">
                          {ar ? `لا يوجد طلاب مصنفون في ${ygName} بعد.` : `No students ranked in ${ygName} yet.`}
                        </td>
                      </tr>
                    ) : (
                      filtered.map((s) => {
                        const isMe = s.id === currentUser.id;
                        return (
                          <tr key={s.id} className={isMe ? 'bg-teal-50/70' : 'hover:bg-slate-50'}>
                            <td className="px-3 py-2.5 tabular-nums font-bold">
                              #{s.rank}
                              {s.tied && (
                                <span className="ms-1 text-xs font-normal text-amber-700">
                                  {ar ? '(متعادل)' : '(tied)'}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 font-medium text-slate-900">
                              <div className="flex items-center gap-2.5">
                                <UserAvatar name={s.full_name} avatarUrl={s.avatar_url} size="xs" />
                                <span dir="auto">
                                  {s.full_name}
                                  {isMe && (
                                    <span className="ms-2 text-xs font-semibold text-teal-700">
                                      {ar ? '(أنت)' : '(You)'}
                                    </span>
                                  )}
                                </span>
                              </div>
                            </td>
                            <td dir="auto" className="px-3 py-2.5 text-xs text-slate-600">{s.school_name || '—'}</td>
                            <td className="px-3 py-2.5 tabular-nums">{s.questions_solved}</td>
                            <td className="px-3 py-2.5 tabular-nums font-bold text-teal-700">
                              {s.score} {ar ? 'نقطة' : 'pts'}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
};
