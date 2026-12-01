# Texcat project guidance

## Product direction

Texcat is an Indonesian personal notepad for quickly writing, finding, organizing,
and sharing notes. Its reference is Memo Notepad, but it should remain its own
product and visual identity. The desired experience is calm, classic, clear, and
easy for a broad audience: useful first, warm rather than sterile, distinctive
without decoration for decoration's sake. Avoid generic AI-looking layouts,
marketing copy, unnecessary cards, exaggerated effects, or turning the app into
a complex document suite.

The interface language is Indonesian. Use everyday words, short labels, and
direct error messages. Preserve the existing classic stationery direction:
warm ivory paper, dark brown ink, muted burgundy accents, lined-paper editor,
serif note typography, simple sans-serif controls, and light/dark themes. Extend
the current tokens and components rather than introducing a competing palette
or visual system. Texcat's cat identity should stay integrated with the
stationery mark and used sparingly, never as repeated cartoon decoration.

## Main user flow

The primary surface is a three-pane desktop workspace: navigation/search,
filtered note list, and a paper-like editor. On smaller screens the list and
editor become separate views. Users create a note, type into its title/body,
and expect autosave; they can then search, categorize, favorite, archive,
restore, delete, export/import, inspect history, or share it. A shared URL opens
a focused note page for a visitor with view or edit access.

Notes remain local by default. Supabase accounts add multi-device sync; sharing
also uses Supabase but is separate from signing in. Do not silently upload local
notes, overwrite local data, or merge into a different signed-in account
without preserving the current safeguards and explaining the action. Simultaneous
edits use last-updated-wins; retain the losing content in history where the
existing flow supports it.

## Features and data conventions

- Notes are plain text with `id`, `title`, `body`, `tag`, `createdAt`,
  `updatedAt`, `favorite`, `archived`, and `deleted` fields.
- Browser persistence uses local storage. Keep local-only use working when
  Supabase is unavailable.
- Checklists are plain-text Markdown-style lines (`- [ ] task` / `- [x] task`)
  rendered as interactive checkboxes; do not introduce a separate editor format
  without a migration plan.
- Backups are versioned, validated JSON. Imports merge by ID and timestamp;
  reject invalid files atomically and never replace all existing notes silently.
- Local and cloud note history is bounded. Restoring an old version should save
  the current content as a recoverable version before changing the note.
- Share links support view/edit permission, optional password, optional expiry,
  and revocation. Passwords must remain server-side as hashes. Never expose a
  `service_role` key in browser code.
- Keyboard shortcuts: `Ctrl/⌘ + N` creates a note, `Ctrl/⌘ + K` focuses search,
  and `Ctrl/⌘ + Shift + C` adds a checklist line while the note editor is active.

## Technology and important files

- React + TypeScript + Vite; Supabase JS for auth, cloud notes, history, and
  shared links; Lucide icons; handwritten CSS rather than Tailwind/shadcn.
- `src/App.tsx`: workspace, account, editor, sharing, and visitor-page flows.
- `src/App.css` and `src/index.css`: responsive layout and classic theme tokens.
- `src/lib/noteData.ts`: note validation, backup, merge, history, checklist
  helpers.
- `src/lib/cloudNotes.ts`: owner-scoped sync and cloud history.
- `src/lib/sharedNotes.ts`: share-link RPC client and browser-side metadata.
- `supabase/migrations/20260930230000_shared_notes.sql`: original shared-note
  schema and RPCs.
- `supabase/migrations/20261001000000_accounts_history_share_controls.sql`:
  account-owned notes/history and updated link security RPCs. Check whether each
  migration has actually been applied before relying on its database features.
- `README.md`: local run, Supabase setup, features, and deployment notes.

The account auth UI uses Supabase email/password. Configure email authentication
and redirect URLs in the Supabase dashboard. Public browser configuration is
`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (including a publishable key).
Local `.env.local` is private and ignored by Git; do not read its values into
logs, documentation, commits, or responses.

## Development rules

- Read the current implementation and existing changes before editing; preserve
  the user's local work and secrets.
- Make scoped changes that preserve the classic note-taking flow. Prefer
  extracting cohesive components/helpers from the large `App.tsx` when work
  touches multiple unrelated flows; do not perform a broad rewrite just for
  style.
- Validate user-visible Indonesian copy, keyboard access, focus states, dark
  theme, and mobile layouts when changing UI.
- Run `npm run build` and `npm run lint`. Add/run focused tests for parsing,
  sync/merge, checklist, permissions, and history behavior.
- `npx serve .` is not a valid way to serve the Vite source. Use `npm run dev`,
  or `npm run build` followed by `npm run preview`; deploy the generated `dist`
  directory on Vercel.
- Before making GitHub/deployment claims, inspect the current Git status,
  tracked files, remote, and Vercel/Supabase state. A local file or migration
  does not prove it has been pushed, deployed, or applied.

## Local agent guidance

Use project-local agent guidance only when it matches the task. Skill packages
and their lockfile are intentionally kept local and must not be committed.
Follow the project's existing plain-CSS approach; do not add a new visual
effect or dependency merely because optional guidance suggests one.
