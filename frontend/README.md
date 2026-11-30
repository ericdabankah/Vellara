# VELLARA frontend

This repository is currently in an intentional frontend reset.

The previous model-created authentication UI, workspace setup screens, Owner Desk dashboard, operational pages, iframe wrappers, styling, and static HTML prototypes have been removed. The app entry point renders no screen until the owner supplies the replacement authentication panel and main dashboard prototypes.

## Local development

1. Use Node.js 22.12 or newer.
2. Run `npm install` in this directory.
3. Copy `.env.example` to `.env.local`.
4. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
5. Run `npm run dev`.

Never put a Supabase service-role or secret key in Vite variables.

## Preserved integration layer

- Supabase browser client configuration and generated database types remain in `src/lib`.
- The typed API boundary remains in `src/lib/api.ts`.
- Existing call lifecycle domain types and event reducer remain in `src/voice/call-state.ts`.
- Supabase authentication and workspace operations are retained as headless functions in `src/auth/auth-service.ts`: sign-in, account creation, magic links, email password recovery, password updates, session tracking, workspace loading/switching, module refresh, signup plan loading, and workspace creation.
- Database schema, migrations, RLS policies, SQL functions, tests, and backend contracts are untouched.

## Replacement UI rule

Do not create or restore a visual sign-in page, workspace selection screen, dashboard, fallback page, mock screen, or prototype on behalf of the owner. The only visual references for the next implementation will be the authentication panel and main dashboard prototypes supplied by the owner.
