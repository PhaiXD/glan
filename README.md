# GLAN — Guided Learning AI Notebook

A local-first, iPad-first self-learning web app combining:
- **NotebookLM-style 3-panel UI** (Sources + Learning Roadmap · Socratic Tutor Chat · Studio with Quiz, Flashcards, Notes, and Whiteboard)
- **Astra AI-style guided Socratic tutoring** with **server-enforced mastery gatekeeping** (AES-256-GCM sealed hidden rubrics + independent evaluator + answer leak guard)
- **Interactive shared Whiteboard** (Excalidraw with Apple Pencil support, live AI drawings/formulas/plots, and PNG submission to the multimodal grader)
- **0 ms Local-First Storage (IndexedDB) + Private Google Drive Sync** (`appDataFolder` — each user owns their own notebooks and Gemini API key in their own Google Drive, zero database needed!)
- **English & Thai** UI and tutor support

## Local Development

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local` and optionally set `NEXT_PUBLIC_GOOGLE_CLIENT_ID` for Google Drive sync.
3. Run the dev server:
   ```bash
   npm run dev
   ```
4. Open [http://localhost:3000](http://localhost:3000), tap **Settings (⚙)**, and paste your Gemini API key.

## Deploy on Vercel (Zero Database Needed!)

1. Push to GitHub and import into **Vercel** (`vercel.json` pins serverless functions to `sin1` Singapore).
2. Add **1 Environment Variable** in Vercel:
   - `NEXT_PUBLIC_GOOGLE_CLIENT_ID` = your Google OAuth 2.0 Web Client ID
   - *(Optional)* `SEAL_SECRET` = any random 32-char string for encrypting hidden Socratic check answers
3. In Google Cloud Console → OAuth 2.0 Client ID:
   - Enable **Google Drive API**
   - Add your Vercel URL (e.g. `https://glanonline.vercel.app`) to **Authorised JavaScript origins**
   - Add yourself (and any friends) under OAuth consent screen → **Test users**
4. Open your live URL on iPad Safari → **Settings (⚙)** → paste your Gemini API key & connect Google Drive → **Share → Add to Home Screen**!
