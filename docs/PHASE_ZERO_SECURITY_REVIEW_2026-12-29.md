# VELLARA Phase Zero Security Review Addendum

**Date:** 2026-12-29  
**Project:** Supabase `iztktfglrvdpnwtvefdw`  
**Status:** Read-only inspection. No schema, policy, grant, storage, function, or data changes were made.

This addendum records the Phase Zero checks performed after the owner confirmed the second-account preview and public catalog browser checks.

## 1. Browser verification confirmed by owner

- Signed in as the independent account `ericdabankah23@gmail.com`, the owner confirmed that the current preview opens **VELLARA Isolation QA Workspace**.
- The owner also confirmed the Aurelia public catalog response is empty. This is the expected result because the Aurelia QA property is deliberately unavailable and must not be guest-bookable.
- These are owner-reported browser results. They are not signed-JWT API penetration tests.

## 2. Private-schema RLS tables and ordinary client privileges

Read-only catalog inspection found these private-schema tables have RLS enabled and no policies:

- `private.whatsapp_booking_session_events`
- `private.whatsapp_booking_sessions`
- `private.whatsapp_reservation_requests`

The `anon` and `authenticated` roles have no SELECT, INSERT, UPDATE, or DELETE table privileges on these three tables. This supports the interpretation that they are server-only tables, not exposed for direct client access.

## 3. Storage review

The `property-assets` bucket is **private**, with a 20 MiB file-size limit and allowed MIME types JPEG, PNG, WebP, and AVIF.

The inspected `storage.objects` policies are:
- SELECT: authenticated users with the appropriate owner/manager/operations/verification property role, scoped by the organization/property path.
- INSERT: authenticated users with owner/manager/operations property role, scoped to the property path and allowed image extensions.
- UPDATE: same property-path and role scoping.
- No DELETE policy was present in the inspected policy list.

Although the underlying storage tables show table-level grants to anon/authenticated, RLS policies remain the row-level gate. The bucket being private and the scoped policies are positive findings. A real signed-user upload/read/denial test was not performed, so storage isolation is not declared end-to-end verified.

## 4. SECURITY DEFINER function/grant review

A read-only catalog query enumerated SECURITY DEFINER functions in public/private schemas and checked EXECUTE privileges:

- No inspected SECURITY DEFINER function was executable by `anon`.
- Only these inspected private functions were executable by `authenticated`: `private.create_organization`, `private.create_walkin_booking`, `private.has_organization_role`, `private.has_property_role`, `private.is_organization_member`, and `private.manage_reservation_lifecycle`.
- The inspected private functions use an empty search path.
- The three role-check helpers resolve the caller through `auth.uid()` and check active membership/role.
- `private.create_walkin_booking` checks authentication, organization membership, allowed role, property assignment for non-owners, room/property/org relationship, room availability/capacity/date conflicts, and relies on the deployed walk-in property trigger to reject unavailable properties.
- `private.manage_reservation_lifecycle` checks authentication, reservation existence, active organization membership, allowed role, and property assignment for non-owners before performing lifecycle actions.
- `private.create_organization` requires an authenticated user and validates business name/type, currency format, and timezone before creating the organization and owner membership.

Other inspected SECURITY DEFINER functions in public schema were not executable by anon or authenticated. This review is a static definition/grant inspection, not a full adversarial RPC test suite.

## 5. Phase Zero remaining gaps

- The public catalog browser response was confirmed empty by the owner, closing the previously blocked manual response check.
- The second-account workspace selection was confirmed by the owner.
- Cross-tenant SELECT and UPDATE denial simulations previously passed for the specific tested organization/property paths, but were database-role simulations, not signed-JWT direct API tests.
- Storage object upload/read/denial has not been tested end-to-end with real user sessions.
- Edge Function auth and tenant-scoping review remains to be completed across the full deployed function inventory.
- WhatsApp, SMS, phone, and real payment end-to-end flows remain unverified.
- Leaked-password protection remains unavailable on the current Supabase plan; do not claim it is enabled.
- Supabase advisor findings remain: 50 unindexed foreign keys, 35 unused indexes, and 10 RLS-enabled tables without policies. No advisor remediation was made.

**Phase status:** Phase Zero remains OPEN. Phase One is NOT authorized. Do not start Phase One until remaining Phase Zero checks are reviewed, tested where possible, and the owner explicitly approves the gate.
