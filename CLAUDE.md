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
- Screen code lives in `src/<screen>/` (e.g. `src/track/`).
- No backend yet: data comes from `src/data/fakeData.ts` and nothing is saved.

## Status

- Built: Track screen (goal step + running timer).
- Not built: Home, Surprise, Finish, Saved, Recap, Log, First day; Supabase,
  sign-in, saving.

## Commands

- `npm run dev`: start the local dev server
- `npm run build`: type-check and build
- `npm run lint`: lint
