# Worklog

A focus tracker web app. React + TypeScript + Vite.

## Read these first, every session

1. **SPEC.md**: product rules and data model.
2. **tokens.css**: design tokens (fonts, colors, spacing, blob palettes).
3. **design/*.html**: the screens. Design-component files (HTML + CSS with
   `{{ }}` template syntax and a small logic class at the bottom). Use them
   for exact layout, text and styles. **Their wording wins over SPEC.md.**

Never delete or overwrite SPEC.md, tokens.css or anything in design/.

## Known issue

The root `tokens.css` is currently a copy of SPEC.md, not CSS. Until the real
file is restored, the working tokens live in `src/styles/tokens.css` (values
copied from the Track designs). When the real tokens.css comes back, merge the
two into one source and update this note.

## Working with the user

The user is learning. Explain each command in one plain line before running it.

## Conventions

- Components never hard-code a color, size or font; use a CSS variable from
  the tokens.
- Screens live in `src/screens/`, one `.tsx` + `.css` each. Shared pieces
  (header, blobs, calendar, bars) live in `src/components/`.
- **All fake data is in `src/fakeData.ts`.** Screens read it through
  `useStore()` (`src/useStore.ts`); `src/store.tsx` holds in-memory changes
  and resets on refresh. To add a database, replace fakeData + store.
- Hours, streaks and achievements are calculated in `src/lib/stats.ts`,
  never stored (SPEC.md rule).
- No login, saving or database yet.

## Status

- Built (fake data): Home, First-Day, Track (goal + running), Finish, Saved,
  Recap, Surprise, Log. Routes are in `src/App.tsx`.
- First-Day shows on Home while there are no sessions.
- Dev-only switch (bottom-left, `npm run dev` only) flips between
  "Has data" and "Empty".
- Not built: Supabase, Google sign-in, saving, Log Edit/Delete,
  Connect GitHub, question sync.

## Commands

- `npm run dev`: start the local dev server
- `npm run build`: type-check and build
- `npm run lint`: lint
