import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Code2,
  Gamepad2,
  Maximize2,
  Play,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { DeployedGame, UserProfile } from '../types';

interface GamesGalleryViewProps {
  currentUser: UserProfile;
  realtimeTick: number;
  readOnly?: boolean;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export const GamesGalleryView: React.FC<GamesGalleryViewProps> = ({
  currentUser,
  realtimeTick,
  readOnly = false,
  onNotify,
}) => {
  const [games, setGames] = useState<DeployedGame[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeGame, setActiveGame] = useState<DeployedGame | null>(null);
  const playerContainerRef = useRef<HTMLDivElement | null>(null);

  // Owner deploy form state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [inputMode, setInputMode] = useState<'file' | 'code'>('file');
  const [htmlFile, setHtmlFile] = useState<File | null>(null);
  const [htmlCode, setHtmlCode] = useState('');
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);
  const [deploying, setDeploying] = useState(false);

  const isOwner = currentUser.role === 'owner';

  useEffect(() => {
    if (!coverFile) {
      setCoverPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(coverFile);
    setCoverPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [coverFile]);

  const loadGames = useCallback(async () => {
    try {
      const res = await apiRequest<{ games: DeployedGame[] }>('/api/games');
      setGames(res.games || []);
    } catch (err: any) {
      onNotify(err.message || 'Could not load HTML games.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadGames();
  }, [loadGames, realtimeTick]);

  const handleDeploy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      onNotify('Enter a game title.', 'error');
      return;
    }
    if (inputMode === 'file' && !htmlFile) {
      onNotify('Choose an .html or .htm file to deploy.', 'error');
      return;
    }
    if (inputMode === 'code' && !htmlCode.trim()) {
      onNotify('Paste your HTML game code to deploy.', 'error');
      return;
    }

    setDeploying(true);
    try {
      const form = new FormData();
      form.append('title', title.trim());
      form.append('description', description.trim());
      if (inputMode === 'file' && htmlFile) {
        form.append('html_file', htmlFile);
      } else {
        form.append('html_code', htmlCode);
      }
      if (coverFile) {
        form.append('cover_file', coverFile);
      }
      const res = await apiRequest<{ game: DeployedGame }>('/api/games', {
        method: 'POST',
        body: form,
      });
      setTitle('');
      setDescription('');
      setHtmlFile(null);
      setHtmlCode('');
      setCoverFile(null);
      onNotify(`Deployed "${res.game.title}" to the Student Game Arcade!`, 'success');
      await loadGames();
    } catch (err: any) {
      onNotify(err.message || 'Failed to deploy HTML game.', 'error');
    } finally {
      setDeploying(false);
    }
  };

  const handleDeleteGame = async (game: DeployedGame) => {
    try {
      await apiRequest(`/api/games/${game.id}`, { method: 'DELETE' });
      if (activeGame?.id === game.id) {
        setActiveGame(null);
      }
      onNotify(`Removed "${game.title}".`, 'info');
      await loadGames();
    } catch (err: any) {
      onNotify(err.message || 'Could not remove game.', 'error');
    }
  };

  const handleFullscreen = () => {
    const el = playerContainerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else if (el.requestFullscreen) {
      el.requestFullscreen().catch(() => {});
    }
  };

  if (activeGame) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setActiveGame(null)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Gallery
            </button>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 truncate">{activeGame.title}</h2>
              <p className="text-xs text-slate-500 truncate">
                {activeGame.description || 'Deployed interactive HTML game'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleFullscreen}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            Fullscreen
          </button>
        </div>

        <div
          ref={playerContainerRef}
          className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 shadow-sm"
        >
          <iframe
            key={activeGame.id}
            src={activeGame.entry_url}
            title={activeGame.title}
            sandbox="allow-scripts allow-pointer-lock allow-forms"
            className="h-[74vh] w-full border-0 bg-white"
          />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">
          {isOwner ? 'Deploy HTML Games & Student Arcade' : 'Campfire Game Arcade'}
        </h2>
        <p className="mt-0.5 text-sm text-slate-600">
          {isOwner
            ? 'Upload or paste standalone HTML games to deploy directly on Campfire. Published games appear in every student’s Game Arcade.'
            : 'Explore educational games deployed by your school owner and click Enter & Play to launch inside Campfire.'}
        </p>
      </div>

      {isOwner && !readOnly && (
        <form
          onSubmit={handleDeploy}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900">Deploy New HTML Game</h3>
              <p className="text-xs text-slate-500">
                Upload a self-contained HTML file (index.html) or paste HTML code with an optional thumbnail image.
              </p>
            </div>
            <div className="flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setInputMode('file')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 cursor-pointer ${
                  inputMode === 'file' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                <Upload className="h-3.5 w-3.5" />
                Upload .html File
              </button>
              <button
                type="button"
                onClick={() => setInputMode('code')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 cursor-pointer ${
                  inputMode === 'code' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                <Code2 className="h-3.5 w-3.5" />
                Paste HTML
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Game Title</label>
              <input
                type="text"
                required
                placeholder="e.g. Fraction Dash"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Cover Image (optional — live index preview used if omitted)
              </label>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => setCoverFile(e.target.files?.[0] || null)}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-600"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Short Description</label>
            <input
              type="text"
              placeholder="Explain how students play or what topic this game reinforces"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          {inputMode === 'file' ? (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                HTML Game Entry File (.html / .htm)
              </label>
              <input
                type="file"
                accept=".html,.htm,text/html"
                onChange={(e) => setHtmlFile(e.target.files?.[0] || null)}
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-700"
              />
            </div>
          ) : (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                HTML Document Code (index.html)
              </label>
              <textarea
                rows={6}
                placeholder="<!doctype html><html>...</html>"
                value={htmlCode}
                onChange={(e) => setHtmlCode(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
              />
            </div>
          )}

          {coverPreviewUrl && (
            <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
              <img
                src={coverPreviewUrl}
                alt="Cover preview"
                className="h-14 w-24 rounded-lg object-cover border border-slate-200"
              />
              <span className="text-xs font-medium text-slate-600">Cover thumbnail ready</span>
            </div>
          )}

          <button
            type="submit"
            disabled={deploying}
            className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            {deploying ? 'Deploying Game…' : 'Deploy HTML Game'}
          </button>
        </form>
      )}

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          Loading deployed games…
        </div>
      ) : games.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-50 text-teal-600">
            <Gamepad2 className="h-6 w-6" />
          </div>
          <h3 className="text-base font-bold text-slate-900">No HTML games deployed yet</h3>
          <p className="text-sm text-slate-500">
            {isOwner
              ? 'Use the form above to upload your first HTML game and publish it to the student arcade.'
              : 'When the Platform Owner deploys HTML games, they will appear here ready to play.'}
          </p>
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {games.map((game) => (
            <div
              key={game.id}
              className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs transition hover:border-teal-400"
            >
              {/* Gallery Thumbnail: Uploaded Cover Image OR Live Index Page Preview */}
              <div className="relative aspect-video w-full overflow-hidden border-b border-slate-200 bg-slate-100">
                {game.cover_image_url ? (
                  <img
                    src={game.cover_image_url}
                    alt={game.title}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="relative h-full w-full overflow-hidden bg-white">
                    <iframe
                      src={game.entry_url}
                      title={`${game.title} preview`}
                      sandbox="allow-scripts"
                      loading="lazy"
                      tabIndex={-1}
                      className="pointer-events-none h-[200%] w-[200%] origin-top-left scale-50 border-0 bg-white"
                    />
                  </div>
                )}
              </div>

              <div className="flex flex-1 flex-col justify-between p-4 space-y-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900 line-clamp-1">{game.title}</h3>
                  <p className="mt-1 text-xs text-slate-600 line-clamp-2">
                    {game.description || 'Interactive HTML game deployed on Campfire.'}
                  </p>
                  <p className="mt-2 text-[11px] text-slate-400 tabular-nums">
                    {game.file_name} · {new Date(game.created_at).toLocaleDateString()}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setActiveGame(game)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Enter &amp; Play
                  </button>
                  {isOwner && !readOnly && (
                    <button
                      type="button"
                      onClick={() => handleDeleteGame(game)}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                      aria-label={`Delete ${game.title}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
