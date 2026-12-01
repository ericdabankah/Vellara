# VELLARA frontend

The supplied VELLARA authenticator is served at `/` from `public/index.html`. After authentication, the approved Owner Desk is served from `public/desk.html`. The desk remains the exact owner-supplied HTML source, served without recreating its layout in React or wrapping it in an iframe.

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
- Supabase authentication and workspace operations remain as headless functions in `src/auth/auth-service.ts`: sign-in, account creation, magic links, email password recovery, password updates, session tracking, workspace loading/switching, module refresh, signup plan loading, and workspace creation.
- The supplied sign-in panel is wired by `src/auth-panel.ts` to those existing services. Plan cards load current public GHS monthly prices from the database; signup captures the business type and selected plan as account metadata. Selecting a plan does not charge or activate a subscription.
- Database schema, migrations, RLS policies, SQL functions, tests, and backend contracts are not changed by this frontend cleanup.

## Authentication redirect configuration

The authenticator sends email confirmation and magic-link callbacks to the current site origin. Set the Supabase Auth Site URL to `https://vellara-37a.pages.dev` and add `https://vellara-37a.pages.dev/**` to Redirect URLs before enabling production email flows. Keep preview builds isolated: do not configure production Supabase credentials in the Pages preview environment.

The selected plan is stored as signup preference metadata only. It does not create a subscription, charge a customer, or activate billing; those actions require the approved billing workflow.

## UI ownership rule

The supplied authenticator HTML is the visual source of truth for `/`. The approved Owner Desk HTML remains the visual source of truth for `/desk.html`. Do not add a second dashboard, React shell, fallback screen, iframe wrapper, or replacement CSS. Future work must connect the approved desk's actual controls to the existing API and authentication layer while preserving its appearance. The desk prototype still contains sample/demo content; do not represent sample values as live business data.
