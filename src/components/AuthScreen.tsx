import React, { useState } from 'react';
import { BookOpen, CheckCircle2, GraduationCap, ShieldCheck, Sparkles, Users } from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api';
import type { UserProfile } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthScreenProps {
  needsOwnerSetup: boolean;
  onAuthenticated: (user: UserProfile) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

type AuthTab = 'student' | 'staff' | 'teacher-signup' | 'parent-signup';

export const AuthScreen: React.FC<AuthScreenProps> = ({
  needsOwnerSetup,
  onAuthenticated,
  onNotify,
}) => {
  const [tab, setTab] = useState<AuthTab>('student');
  const [busy, setBusy] = useState(false);

  // First-run Owner claim (only displayed when ?owner=1 or #owner-setup is used)
  const showOwnerSetup =
    needsOwnerSetup &&
    typeof window !== 'undefined' &&
    (window.location.hash === '#owner-setup' ||
      new URLSearchParams(window.location.search).get('owner') === '1');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');

  // Student login
  const [studentUsername, setStudentUsername] = useState('');
  const [studentPassword, setStudentPassword] = useState('');

  // Staff / Parent login
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');

  // Teacher signup
  const [teacherName, setTeacherName] = useState('');
  const [teacherSchool, setTeacherSchool] = useState('');
  const [teacherEmail, setTeacherEmail] = useState('');
  const [teacherPassword, setTeacherPassword] = useState('');

  // Parent signup
  const [parentName, setParentName] = useState('');
  const [parentEmail, setParentEmail] = useState('');
  const [parentPassword, setParentPassword] = useState('');
  const [parentChildUsername, setParentChildUsername] = useState('');

  const handleClaimOwner = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/claim-owner', {
        method: 'POST',
        body: JSON.stringify({
          full_name: ownerName,
          email: ownerEmail,
          password: ownerPassword,
        }),
      });
      setAuthToken(res.token);
      onNotify('Welcome! Platform Owner account initialized.', 'success');
      onAuthenticated(res.user);
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleStudentLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'student',
          username: studentUsername,
          password: studentPassword,
        }),
      });
      setAuthToken(res.token);
      onNotify('Welcome back! Ready to learn.', 'success');
      onAuthenticated(res.user);
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleStaffLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'staff',
          email: staffEmail,
          password: staffPassword,
        }),
      });
      setAuthToken(res.token);
      onNotify(`Signed in as ${res.user.full_name}`, 'success');
      onAuthenticated(res.user);
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleTeacherSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/register-teacher', {
        method: 'POST',
        body: JSON.stringify({
          full_name: teacherName,
          school_name: teacherSchool,
          email: teacherEmail,
          password: teacherPassword,
        }),
      });
      setAuthToken(res.token);
      onNotify('Teacher workspace created with a 30-day free trial!', 'success');
      onAuthenticated(res.user);
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleParentSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/register-parent', {
        method: 'POST',
        body: JSON.stringify({
          full_name: parentName,
          email: parentEmail,
          password: parentPassword,
          student_username: parentChildUsername,
        }),
      });
      setAuthToken(res.token);
      onNotify('Parent account created!', 'success');
      onAuthenticated(res.user);
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="math-grid-bg min-h-screen px-4 py-8 lg:px-10 lg:py-12">
      <div className="mx-auto grid grid-cols-1 max-w-6xl items-stretch gap-8 lg:grid-cols-12">
        {/* Left Welcoming Hero */}
        <section className="flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm min-w-0 lg:col-span-7">
          <div className="relative h-56 w-full overflow-hidden bg-slate-900 sm:h-64">
            <img
              src="/src/assets/images/hero_math_classroom_1796152402694.jpg"
              alt="Cheerful sunlit school classroom with students learning math"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0F2942]/90 via-[#0F2942]/45 to-transparent" />
            <div className="absolute bottom-5 left-6 right-6 flex items-end justify-between gap-3 text-white">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src="/icon.svg"
                  alt="Campfire app icon"
                  className="h-11 w-11 rounded-xl border border-white/25 bg-white/10 shadow-md shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold tracking-wide text-amber-300 truncate">
                    Primary &amp; Lower Secondary · Multi-Subject School Hub
                  </p>
                  <h1 className="mt-0.5 text-balance text-2xl font-bold tracking-tight sm:text-3xl">
                    Campfire
                  </h1>
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-1 flex-col justify-between p-6 sm:p-8">
            <div>
              <p className="text-base leading-relaxed text-slate-600">
                A cheerful, welcoming classroom workspace uniting real-time attendance, automated grade reports, AI hints and grading, interactive PDF/PPT lessons, virtual classes, and competitive visual math challenges.
              </p>

              <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex items-center gap-2 font-semibold text-slate-900">
                    <ShieldCheck className="h-4 w-4 text-blue-700" />
                    Role-Based Portals
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    Dedicated secure workspaces for School Admins, Teachers, Students, and Parents.
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex items-center gap-2 font-semibold text-slate-900">
                    <Sparkles className="h-4 w-4 text-amber-600" />
                    AI Hints &amp; AI Grading
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    Gentle Socratic hints for students and rubric-aware AI grading and report card narratives.
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex items-center gap-2 font-semibold text-slate-900">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    Live Attendance &amp; Reports
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    Real-time roll-call synced to parents and admins alongside printable PDF &amp; Excel grade reports.
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex items-center gap-2 font-semibold text-slate-900">
                    <BookOpen className="h-4 w-4 text-blue-700" />
                    Virtual Lessons &amp; Challenges
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    PDF/PPT decks, Zoom/Teams/Google Classroom links, Protractor/Ruler tools, 1v1 duels &amp; Crossword Race.
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 text-xs text-slate-500">
              <span>Installable on Android, iOS, Mac &amp; Windows</span>
              <PWAInstallButton />
            </div>
          </div>
        </section>

        {/* Right Auth Card */}
        <section className="flex flex-col justify-center rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8 lg:col-span-5">
          {showOwnerSetup && (
            <div className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-amber-900">
                <Users className="h-4 w-4" />
                First-Run Setup: Claim Platform Owner
              </div>
              <p className="mt-1 text-xs text-amber-800">
                Create the initial Platform Owner account to manage schools, admins, teachers, and subjects.
              </p>
              <form onSubmit={handleClaimOwner} className="mt-3 space-y-2.5">
                <input
                  type="text"
                  required
                  placeholder="Owner Full Name"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
                <input
                  type="email"
                  required
                  placeholder="Owner Email"
                  value={ownerEmail}
                  onChange={(e) => setOwnerEmail(e.target.value)}
                  className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="Choose Password (min 6 chars)"
                  value={ownerPassword}
                  onChange={(e) => setOwnerPassword(e.target.value)}
                  className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-lg bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-amber-700 disabled:opacity-50"
                >
                  {busy ? 'Creating Owner…' : 'Claim Platform Owner'}
                </button>
              </form>
            </div>
          )}

          {/* Segmented Role Tabs */}
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1 sm:grid-cols-4">
            <button
              type="button"
              onClick={() => setTab('student')}
              className={`rounded-lg px-2 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                tab === 'student' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Student
            </button>
            <button
              type="button"
              onClick={() => setTab('staff')}
              className={`rounded-lg px-2 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                tab === 'staff' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Staff / Parent
            </button>
            <button
              type="button"
              onClick={() => setTab('teacher-signup')}
              className={`rounded-lg px-2 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                tab === 'teacher-signup'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Teacher Join
            </button>
            <button
              type="button"
              onClick={() => setTab('parent-signup')}
              className={`rounded-lg px-2 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                tab === 'parent-signup'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Parent Join
            </button>
          </div>

          {tab === 'student' && (
            <form onSubmit={handleStudentLogin} className="mt-6 space-y-4">
              <div>
                <h2 className="text-xl font-bold text-slate-900">Student Sign In</h2>
                <p className="mt-0.5 text-sm text-slate-500">
                  Use the username and password provided by your teacher.
                </p>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Username</label>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  placeholder="e.g. ahmad.s5"
                  value={studentUsername}
                  onChange={(e) => setStudentUsername(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Password</label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={studentPassword}
                  onChange={(e) => setStudentPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50"
              >
                <GraduationCap className="h-4 w-4" />
                {busy ? 'Signing in…' : 'Start Learning'}
              </button>
            </form>
          )}

          {tab === 'staff' && (
            <form onSubmit={handleStaffLogin} className="mt-6 space-y-4">
              <div>
                <h2 className="text-xl font-bold text-slate-900">Staff &amp; Parent Sign In</h2>
                <p className="mt-0.5 text-sm text-slate-500">
                  Sign in with your registered email address and password.
                </p>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Email</label>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="name@school.edu"
                  value={staffEmail}
                  onChange={(e) => setStaffEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Password</label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={staffPassword}
                  onChange={(e) => setStaffPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50"
              >
                {busy ? 'Signing in…' : 'Sign In'}
              </button>
            </form>
          )}

          {tab === 'teacher-signup' && (
            <form onSubmit={handleTeacherSignup} className="mt-6 space-y-3.5">
              <div>
                <h2 className="text-xl font-bold text-slate-900">Teacher Registration</h2>
                <p className="mt-0.5 text-sm text-amber-700">
                  Includes a 30-day free trial for your classrooms.
                </p>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Full Name</label>
                <input
                  type="text"
                  required
                  value={teacherName}
                  onChange={(e) => setTeacherName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">School Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Oakridge International Academy"
                  value={teacherSchool}
                  onChange={(e) => setTeacherSchool(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Email</label>
                <input
                  type="email"
                  required
                  value={teacherEmail}
                  onChange={(e) => setTeacherEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Password (min 6)</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={teacherPassword}
                  onChange={(e) => setTeacherPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-amber-700 disabled:opacity-50"
              >
                {busy ? 'Creating Workspace…' : 'Start 30-Day Free Trial'}
              </button>
            </form>
          )}

          {tab === 'parent-signup' && (
            <form onSubmit={handleParentSignup} className="mt-6 space-y-3.5">
              <div>
                <h2 className="text-xl font-bold text-slate-900">Parent Portal Sign Up</h2>
                <p className="mt-0.5 text-sm text-slate-500">
                  Track your child&apos;s live attendance, grades, and message teachers directly.
                </p>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Parent Full Name</label>
                <input
                  type="text"
                  required
                  value={parentName}
                  onChange={(e) => setParentName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Email</label>
                <input
                  type="email"
                  required
                  value={parentEmail}
                  onChange={(e) => setParentEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Password (min 6)</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={parentPassword}
                  onChange={(e) => setParentPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Child&apos;s Student Username (optional, can link later)
                </label>
                <input
                  type="text"
                  placeholder="e.g. ahmad.s5"
                  value={parentChildUsername}
                  onChange={(e) => setParentChildUsername(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50"
              >
                {busy ? 'Creating Parent Account…' : 'Create Parent Account'}
              </button>
            </form>
          )}
        </section>
      </div>
    </div>
  );
};
