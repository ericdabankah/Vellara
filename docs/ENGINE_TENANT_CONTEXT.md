# VELLARA tenant context

This module resolves business context for authenticated owner/manager/operations/verification users and verified inbound channel traffic. It is not a deployed Edge Function and does not change the production schema.

## Live schema alignment

The adapter uses the existing VELLARA tables:

- `organizations` and `organization_memberships`
- `business_profiles`
- `properties` and `rooms`
- `receptionist_instances`
- `receptionist_knowledge_entries`
- `receptionist_number_routes`
- `organization_phone_numbers` and `phone_number_channels`
- `property_staff_assignments` indirectly through the existing `properties` RLS policy

The membership role enum is `owner`, `manager`, `operations`, `verification`; membership status `active` is required. The resolver rejects roles outside this enum. Non-owner property visibility is restricted to the property IDs visible through the user's RLS-scoped `properties` query. This is intentional: the assignment table's own SELECT policy is restricted to owner/manager, while `private.has_property_role` applies active assignments to property reads.

## Authenticated owner and team context

1. Verify the bearer token with Supabase Auth before creating the user-scoped client.
2. Create the client with the publishable/anon key and the verified user's bearer token. Never use a service-role key here.
3. Pass that client to `createUserTenantRepository`.
4. Call `resolveUserTenantContext` with the verified Auth user ID and, when the user belongs to multiple organizations, the organization they selected.
5. Every organization, profile, receptionist, property, room and knowledge query includes the selected organization ID. RLS further limits property-scoped records, including rooms and property-specific knowledge entries. The resolver applies a second allow-list filter to properties, rooms and knowledge entries as defense in depth.

The organization ID supplied by the frontend is a selector, not authorization. The resolver checks active membership before loading the business context. Multiple active memberships require explicit selection.

## Verified inbound channel context

1. Verify the provider webhook signature before constructing or calling the inbound repository.
2. Normalize the destination number to E.164.
3. Construct `createInboundTenantRepository` with a server-only privileged Supabase client.
4. Call `resolveInboundTenantContext` with `webhookVerified: true`, the channel and exact destination.
5. Route resolution requires an enabled route, active verified phone number, active channel connection, active receptionist instance and active organization.
6. The route's receptionist instance is loaded by both its ID and organization ID. Customer-supplied organization IDs are never used for routing.

The database now permits `whatsapp`, `voice`, and `sms` channel routes. SMS provider selection is tenant-scoped and resolves through the provider-neutral adapter contract; no SMS webhook or provider credentials are enabled by this schema change alone.

**Critical:** the service-role client and inbound repository must remain inside server-side code. Do not expose them to browser bundles or accept a client-controlled `webhookVerified` flag as proof. Only the webhook adapter's cryptographic verification result may set that flag.

## Tests

Run:

```sh
deno test supabase/functions/_shared/engine
```

Unit tests cover active membership, forged organization selection, ambiguous memberships, operations property scoping, inactive membership, invalid webhook signature, inbound routing, mismatched organization context, and route/property ownership. These are unit tests, not a substitute for integration tests against two real authenticated business accounts.
