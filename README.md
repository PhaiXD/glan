# GLAN — Guided Learning AI Notebook

A personal, iPad-first self-learning web app combining:
- **NotebookLM-style 3-panel UI** (Sources + Learning Roadmap · Socratic Tutor Chat · Studio with Quiz, Flashcards, Notes, and Whiteboard)
- **Astra AI-style guided Socratic tutoring** with **server-enforced mastery gatekeeping** (independent evaluator + hidden rubric + answer leak guard)
- **Interactive shared Whiteboard** (Excalidraw with Apple Pencil support, live AI drawing/formulas/plots, and PNG submission to the multimodal grader)
- **English & Thai** UI and tutor support

## Local Development

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local` and fill in:
   - `GEMINI_API_KEY` — from Google AI Studio
   - `APP_PASSCODE_SHA256` — SHA-256 hex of your personal passcode
   - `SESSION_SECRET` — any random 32+ character hex string
3. Start the dev server:
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).
4. Run unit tests:
   ```bash
   npm test
   ```

## Online Deployment (Vercel + Turso + Vercel Blob)

1. Push this repository to GitHub and import it into **Vercel**.
2. Create a free database on **Turso** and set `DATABASE_URL` (`libsql://...`) and `DATABASE_AUTH_TOKEN` in Vercel Environment Variables.
3. Enable **Vercel Blob** storage in your Vercel project (`BLOB_READ_WRITE_TOKEN` is added automatically).
4. Add `GEMINI_API_KEY` (use a fresh key!), `APP_PASSCODE_SHA256`, and `SESSION_SECRET` in Vercel Environment Variables.
5. Deploy, open the URL in iPad Safari, and tap **Share → Add to Home Screen** for full-screen app mode.
