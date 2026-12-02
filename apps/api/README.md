# VELLARA API foundation

This is an isolated Cloudflare Worker application scaffolded on the active `vellara-preview` application baseline.

## Included in this integration slice

- Public liveness endpoint: `GET /health`.
- Supabase Auth-backed identity endpoint: `GET /v1/me`.
- Exact-origin CORS allowlist.
- Stable JSON errors, request IDs, no-store response headers.
- Provider-independent receptionist contracts and normalized event validation.
- Retell and Meta webhook signature verification helpers.
- Focused tests for the identity boundary and receptionist primitives.

## Deliberate exclusions

No Owner Desk mutations, reservation/payment endpoints, Paystack secrets, database service-role key, webhook routes, provider provisioning, or database migrations are wired in this slice. Existing guest payment Edge Functions and the current frontend remain untouched.

## Local development

Install dependencies in this directory, then run:

- `npm run typecheck`
- `npm test`
- `npm run dev`

Configure `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `WEB_ORIGINS` as local Worker secrets/variables. Never put a Supabase service-role key or provider signing secret in browser-accessible configuration.

## Integration gates

Before adding operational commands, map each command to the live schema and its existing atomic database functions. Before adding provider ingress, implement the provider connection registry and durable event inbox. Before accepting payments, settle the separate hotel settlement and VELLARA subscription billing designs.
