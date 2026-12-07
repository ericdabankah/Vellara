# VELLARA tenant context primitives

This package contains pure, dependency-injected tenant resolution rules. It is not yet a deployed Supabase Edge Function or a database adapter.

## Owner/staff resolution

- Authenticate the user before calling the resolver.
- Implement `TenantRepository` using the user's Supabase JWT (not the service-role key).
- `listActiveMemberships(userId)` must return memberships filtered to that user and active status.
- An organization ID supplied by the client is only a selector. The resolver verifies active membership before loading business data.
- Multiple active memberships require an explicit organization selection.
- Staff property assignments are applied as an allow-list.

## Inbound channel resolution

- Verify the provider webhook signature in the channel adapter before calling this resolver.
- Normalize phone numbers consistently before the route lookup.
- Implement `findActiveRoute(provider, destination)` as an exact provider + destination lookup. The adapter must fail closed if duplicate active routes exist.
- Never take organization IDs from customer message bodies or webhook metadata as authorization.
- Load context only for the organization identified by the verified route.
- Validate route property ownership against the loaded organization's property list.

## Important implementation boundary

The repository interfaces are security contracts. Their Supabase implementation must use the authenticated user's JWT for owner/staff requests and must enforce organization filters in every query. Do not implement them with a broadly privileged service-role client unless a separate server-side authorization check is performed before every read.

No schema changes, production data writes, provider calls, channel sends, or deployments are performed by these pure primitives.

## Tests

Run:

```sh
deno test supabase/functions/_shared/engine
```

The tests cover membership verification, forged organization IDs, ambiguous memberships, staff property filtering, inactive memberships, webhook verification, inbound routing, mismatched organization context, and route/property ownership.
