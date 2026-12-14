# Contributing

Thank you for helping to improve EyesOnRoad.

## Setup

    npm install
    npm run dev

Node.js 22 or newer is required. Copy `.env.example` to `.env` to enable accounts and sync.

## Before you open a pull request

    npm run typecheck
    npm test
    npm run build

Run `npm run test:e2e` if you changed the camera setup, routing or the dashboard entry points.

## Guidelines

- TypeScript strict mode. Avoid `any`. Keep modules small and focused.
- Pure logic goes in modules that can be unit tested without a browser. Add tests with each behaviour change.
- Build DOM with the helpers in `src/ui/dom.ts` and assign dynamic text through `textContent`. Never insert data with `innerHTML`.
- Do not add inline styles. The Content Security Policy blocks them. Use classes and the design tokens in `src/styles/tokens.css`.
- Never store, log or transmit video frames. Anything leaving the device must be an event or a summary figure.
- Schema changes are new numbered files in `supabase/migrations`. Every table needs row level security.
- Write documentation and interface text in plain, formal English. Do not use emoji.

## Commits

Use Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `build:`, `ci:`, `style:`, `perf:`, `chore:`). Keep each commit to one concern with a short, factual message.

## Reporting problems

Open an issue with the device, browser, operating system and steps to reproduce. Do not attach images of drivers. Report vulnerabilities privately as described in `docs/SECURITY.md`.
