# Texcat

Texcat is a personal notepad with a classic stationery look: warm paper colors, dark ink, and a soft burgundy accent.

## Run locally

```bash
npm install
npm run dev
```

For a production build, run:

```bash
npm run build
npm run preview
```

`npm run preview` serves the generated `dist` folder. Don't use `npx serve .` from the project root: the root `index.html` is Vite's development entry and points to `src/main.tsx`, which a static file server cannot compile. For static hosting, build the app and publish the contents of `dist`.

Use `npm run lint` to lint the application source.

## What it does

- Create and edit notes with automatic saving in the current browser.
- Search note titles, text, and labels.
- Organize notes with labels, favorites, and archive.
- Move notes to the trash, restore them, or delete them permanently.
- Select several notes to move them to the trash or delete them at once.
- Switch between light and dark themes.
- Export and import a validated JSON backup. Import merges by note ID and keeps the newer copy.
- Sign in with email to sync notes between devices. Existing device and cloud notes are merged; newer edits win, and a conflicting local version is kept in History.
- Review and restore earlier note versions. Texcat keeps a bounded local history and up to 50 cloud versions per note.
- Add interactive checklist lines from the editor. Use `Ctrl/⌘ + Shift + C` while editing a note to add an item; checklist lines use `- [ ] Task`.
- Share notes with view or edit access, an optional password, and an optional expiration date. Change access later or turn the link off.
- Use `Ctrl/⌘ + N` to create a note and `Ctrl/⌘ + K` to search.

Notes are always saved in this browser. Signing in adds cloud sync; if two devices edit different versions, the most recent copy is used and the other copy is kept in History. Sync checks regularly while the app is open. The first signed-in account is remembered on that device; switching to another account requires an explicit confirmation before its notes are merged. Texcat does not currently show live cursors or merge simultaneous typing.

## Set up share links

Sharing, accounts, cloud sync, and cloud history need a Supabase project. The app uses the browser-safe publishable key; it does not need a service-role key.

1. Create a project at [supabase.com](https://supabase.com/).
2. In the project's SQL Editor, run these migration files in this order:
   - `supabase/migrations/20260930230000_shared_notes.sql`
   - `supabase/migrations/20261001000000_accounts_history_share_controls.sql`
3. In Supabase Authentication settings, enable email/password sign-in and choose whether new accounts must confirm their email.
4. Copy `.env.example` to `.env.local`.
5. In Supabase project settings, copy the project URL and **publishable key** into `.env.local`:

   ```dotenv
   VITE_SUPABASE_URL=https://your-project.supabase.co
   VITE_SUPABASE_ANON_KEY=your-public-anon-or-publishable-key
   ```

6. In Supabase Authentication URL settings, set the production site URL and add the local development URL (`http://localhost:5173/**`) to the allowed redirect URLs. Add any Vercel preview URL you use there too.
7. Restart `npm run dev`. For a deployed site, add the same variables to its build settings and rebuild.

The public key is meant for browser use; never put a Supabase `service_role` key in a `VITE_` variable. Row-level security limits cloud notes, tombstones, and history to their signed-in owner. Share links remain available to anyone who has them unless you set a password; edit permission lets link visitors change the note. A link can be set to expire in up to one year, and turning it off stops future access.

The note owner's link-management token stays in that browser's local storage. Clearing browser data removes the ability to change or turn off that link from this device, so keep the browser data if you want to manage a shared link. Passwords for protected links are stored as server-side hashes; the password itself is not included in the link.

## Deploy to Vercel

1. Push the project to GitHub. Confirm `.env.local`, `.env.loca`, `node_modules`, `dist`, and local agent skill folders are not included.
2. Import the GitHub repository into Vercel. Use the Vite framework preset, build command `npm run build`, and output directory `dist`.
3. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Vercel's Environment Variables for the environments you will deploy (Production, and Preview if needed). Use the Supabase project URL and publishable key. These `VITE_` values are included in browser code; never use a `service_role` key.
4. Redeploy after changing environment variables. Test the production URL, email confirmation/sign-in, note sync, and a share link.
