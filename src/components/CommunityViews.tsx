import React, { useCallback, useEffect, useState } from 'react';
import { Award, Download, RefreshCw, Search, Trash2 } from 'lucide-react';
import { apiRequest, uploadFile } from '../lib/api';
import { assignPlaces, drawCertificatePDF, placeWord } from '../lib/ranking';
import type { FeedPost, UserProfile, WeeklyCertificate } from '../types';

interface CommunityViewsProps {
  tab: 'feed' | 'certificates' | 'leaderboard' | 'class-leaderboard';
  currentUser: UserProfile;
  users: UserProfile[];
  readOnly?: boolean;
  onOpenZoom: (url: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export const CommunityViews: React.FC<CommunityViewsProps> = ({
  tab,
  currentUser,
  users,
  readOnly = false,
  onOpenZoom,
  onNotify,
}) => {
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [postContent, setPostContent] = useState('');
  const [postFile, setPostFile] = useState<File | null>(null);
  const [posting, setPosting] = useState(false);

  const [certs, setCerts] = useState<WeeklyCertificate[]>([]);
  const [search, setSearch] = useState('');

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

  useEffect(() => {
    if (tab === 'feed') loadFeed();
    if (tab === 'certificates') loadCerts();
  }, [loadCerts, loadFeed, tab]);

  if (tab === 'feed') {
    const myPostsCount = posts.filter((p) => p.author_id === currentUser.id).length;
    const credits =
      currentUser.role === 'student'
        ? Math.floor((currentUser.questions_solved || 0) / 10) - myPostsCount
        : 1;
    const canPost = currentUser.role !== 'student' || credits > 0;

    const handleCreatePost = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!postContent.trim() && !postFile) {
        onNotify('Add text or an image.', 'error');
        return;
      }
      setPosting(true);
      try {
        let imageUrl: string | null = null;
        if (postFile) {
          const uploaded = await uploadFile(postFile);
          imageUrl = uploaded.url;
        }
        await apiRequest('/api/posts', {
          method: 'POST',
          body: JSON.stringify({ content: postContent.trim() || null, image_url: imageUrl }),
        });
        setPostContent('');
        setPostFile(null);
        onNotify('Posted to Campfire Feed!', 'success');
        await loadFeed();
      } catch (err: any) {
        onNotify(err.message, 'error');
      } finally {
        setPosting(false);
      }
    };

    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Campfire Feed</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            Celebrate classroom milestones! Students earn 1 post for every 10 questions solved.
          </p>
        </div>

        {!readOnly && (
        <form onSubmit={handleCreatePost} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-bold text-slate-900">Share an Update</h3>
            {currentUser.role === 'student' && (
              <span className="text-xs font-semibold text-blue-700">
                {credits > 0
                  ? `${credits} post(s) available`
                  : `Solve ${10 - ((currentUser.questions_solved || 0) % 10)} more question(s) to unlock a post`}
              </span>
            )}
          </div>
          <textarea
            rows={3}
            placeholder="Share a math insight or milestone…"
            value={postContent}
            onChange={(e) => setPostContent(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              type="file"
              accept="image/*"
              onChange={(e) => setPostFile(e.target.files?.[0] || null)}
              className="text-xs text-slate-600"
            />
            <button
              type="submit"
              disabled={!canPost || posting}
              className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
            >
              {posting ? 'Posting…' : 'Publish Post'}
            </button>
          </div>
        </form>
        )}

        <div className="space-y-4">
          {posts.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              No posts yet. Be the first to share!
            </div>
          ) : (
            posts.map((p) => {
              const canDelete =
                !readOnly &&
                (['owner', 'admin', 'teacher'].includes(currentUser.role) || p.author_id === currentUser.id);
              return (
                <article key={p.id} className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <div>
                      <p className="text-sm font-bold text-slate-900">
                        {p.author_name}{' '}
                        <span className="text-xs font-normal capitalize text-slate-500">· {p.author_role}</span>
                      </p>
                      <p className="text-xs text-slate-400">{new Date(p.created_at).toLocaleString()}</p>
                    </div>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/posts/${p.id}`, { method: 'DELETE' });
                          await loadFeed();
                        }}
                        className="text-slate-400 hover:text-rose-600"
                        aria-label="Delete post"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  {p.content && <p className="mt-3 whitespace-pre-wrap text-sm text-slate-800">{p.content}</p>}
                  {p.image_url && (
                    <img
                      src={p.image_url}
                      alt="Feed attachment"
                      referrerPolicy="no-referrer"
                      onClick={() => onOpenZoom(p.image_url!)}
                      className="mt-3 max-h-80 cursor-zoom-in rounded-lg object-contain"
                    />
                  )}
                </article>
              );
            })
          )}
        </div>
      </div>
    );
  }

  if (tab === 'certificates') {
    const canGenerate = !readOnly && (currentUser.role === 'owner' || currentUser.role === 'admin');
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Weekly Achievement Certificates</h2>
            <p className="mt-0.5 text-sm text-slate-600">
              Celebrating the top 3 students by questions solved with downloadable PDF certificates.
            </p>
          </div>
          {canGenerate && (
            <button
              type="button"
              onClick={async () => {
                const res = await apiRequest<{ created: number }>('/api/certificates/generate', {
                  method: 'POST',
                });
                onNotify(`Generated ${res.created} certificate(s).`, 'success');
                await loadCerts();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Generate Weekly Batch
            </button>
          )}
        </div>

        {certs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <Award className="mx-auto h-10 w-10 text-amber-500" />
            <p className="mt-3 text-sm font-semibold text-slate-800">No certificates issued yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Platform Owners and School Admins can generate weekly certificates once students start solving questions.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {certs.map((c) => (
              <div
                key={c.id}
                className={`flex flex-col justify-between rounded-xl border bg-white p-5 ${
                  c.rank === 1 ? 'border-amber-300' : 'border-slate-200'
                }`}
              >
                <div>
                  <p className="text-xs font-semibold text-amber-700">
                    Rank #{c.rank} · {placeWord(c.rank)} Place
                  </p>
                  <h3 className="mt-1 text-lg font-bold text-slate-900">{c.student_name}</h3>
                  <p className="text-xs text-slate-500">{c.school_name}</p>
                  <p className="mt-2 font-mono-num text-sm font-bold text-blue-700">
                    {c.questions_solved} questions solved
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    Week of {c.week_start} – {c.week_end}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => drawCertificatePDF(c, certs)}
                  className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download PDF Certificate
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // --- LEADERBOARD (CLASS OR GLOBAL) ---
  const studentPool = users.filter((u) => {
    if (u.role !== 'student') return false;
    if (tab === 'class-leaderboard') {
      if (currentUser.class_id) return u.class_id === currentUser.class_id;
      if (currentUser.school_id) return u.school_id === currentUser.school_id;
    }
    return true;
  });

  const ranked = assignPlaces(studentPool);
  const podium = ranked.filter((s) => s.rank <= 3);
  const filtered = ranked.filter(
    (s) =>
      !search.trim() ||
      s.full_name.toLowerCase().includes(search.trim().toLowerCase()) ||
      (s.school_name || '').toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">
            {tab === 'class-leaderboard' ? 'My Class Leaderboard' : 'Global Platform Leaderboard'}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600">
            Live student rankings by Arena Score and total questions solved.
          </p>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            placeholder="Search student or school…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm"
          />
        </div>
      </div>

      {podium.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-3">
          {podium.slice(0, 3).map((s) => (
            <div
              key={s.id}
              className={`rounded-xl border bg-white p-5 text-center ${
                s.rank === 1 ? 'border-amber-300' : 'border-slate-200'
              }`}
            >
              <p className="text-xs font-semibold text-amber-700">
                #{s.rank} {s.tied ? '(tied)' : ''}
              </p>
              <h3 className="mt-1 text-lg font-bold text-slate-900">{s.full_name}</h3>
              <p className="text-xs text-slate-500">{s.school_name || 'School'}</p>
              <p className="mt-3 font-mono-num text-2xl font-bold text-blue-700">{s.score} pts</p>
              <p className="text-xs text-slate-500 tabular-nums">{s.questions_solved} solved</p>
            </div>
          ))}
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-3 py-2.5">Rank</th>
                <th className="px-3 py-2.5">Student</th>
                <th className="px-3 py-2.5">School</th>
                <th className="px-3 py-2.5">Solved</th>
                <th className="px-3 py-2.5">Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-sm text-slate-500">
                    No students ranked yet.
                  </td>
                </tr>
              ) : (
                filtered.map((s) => {
                  const isMe = s.id === currentUser.id;
                  return (
                    <tr key={s.id} className={isMe ? 'bg-blue-50/70' : 'hover:bg-slate-50'}>
                      <td className="px-3 py-2.5 font-mono-num font-bold">
                        #{s.rank}
                        {s.tied && <span className="ml-1 text-xs font-normal text-amber-700">(tied)</span>}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-slate-900">
                        {s.full_name}
                        {isMe && <span className="ml-2 text-xs font-semibold text-blue-700">(You)</span>}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-slate-600">{s.school_name || '—'}</td>
                      <td className="px-3 py-2.5 font-mono-num">{s.questions_solved}</td>
                      <td className="px-3 py-2.5 font-mono-num font-bold text-blue-700">{s.score} pts</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
