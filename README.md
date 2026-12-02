# Campfire

AI-powered school & classroom management platform built with React, TypeScript, Tailwind CSS, Express, live HTTP polling, Gemini AI (`@google/genai`), and Supabase-ready PostgreSQL architecture.

## Key Capabilities
- **5-Role Access Control**: Owner, Admin, Teacher, Student, and Parent with server-verified password hashing (`scrypt`) and session authentication.
- **Multi-Subject Curriculum**: Owner and Admins can add/remove subjects, assign Subject Teachers, and divide subjects into topics.
- **Real-Time Attendance Tracking**: Live classroom roll-call synced via live polling to students, parents, teachers, and school admins.
- **Automated Grade Reporting & Diagnostics**: Quiz markbooks, topic accuracy analysis, automated rule-based diagnosis, AI narrative report card summaries, and printable PDF/Excel reports.
- **AI Hints & AI Grading**: Progressive Socratic hints for students and rubric-aware AI grading for workings and open-ended responses (server-side `@google/genai`).
- **Course Materials & Virtual Lessons**: Upload PDF and PPT/PPTX resources, build interactive slide lessons with concept checks, and link live Zoom, Microsoft Teams, or Google Classroom sessions.
- **Interactive Practice & Challenges**: Interactive SVG Protractor & calibrated CM Ruler overlay, 1v1 real-time duels with Steal Opportunity, 3×3 Crossword Race & Solo Crossword, Earned Feed, Weekly PDF Certificates, and Class/Global Leaderboards.
- **Real-Time Parent-Teacher Messaging**: Live messaging inbox with unread indicators.

## GitHub & Supabase Deployment
1. Push this repository to GitHub.
2. Create a Supabase project and execute `supabase/schema.sql` in the Supabase SQL Editor.
3. Configure environment variables (see `.env.example`):
   - `GEMINI_API_KEY`
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `OWNER_PASSCODE` (optional server passcode for Platform Owner access)
4. Install and build:
   ```bash
   npm install
   npm run build
   npm start
   ```
