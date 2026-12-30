# VELLARA Phase Zero Authenticated Edge Function Review

**Date:** 2026-12-29  
**Project:** Supabase `iztktfglrvdpnwtvefdw`  
**Method:** Read-only deployed source and RLS policy inspection. No production function, policy, schema, or data changes.

## 1. Inventory

All 17 deployed Edge Functions were reported ACTIVE. Eleven were configured with `verify_jwt=true` and six with `verify_jwt=false`. The six public/provider-facing exceptions were reviewed separately in `PHASE_ZERO_EDGE_FUNCTION_AUTH_REVIEW_2026-12-29.md`.

## 2. Authenticated owner/staff endpoints

Source inspection found explicit bearer-token validation and `auth.getUser()` checks in the following higher-impact endpoints:

- `checkout-payment-start`: loads the reservation, resolves its organization, checks active membership and allowed role, and checks property assignment for non-owner staff before creating a Paystack payment.
- `checkout-payment-status`: resolves the payment reference, checks active membership and property assignment, then independently verifies the Paystack transaction and compares reference, amount, and currency before applying payment.
- `checkout-verify`: validates the bearer session, resolves the pass token and associated reservation, checks matching organization/property, then checks active membership and staff property assignment before allowing staff verification.
- `issue-guest-pass`: resolves the reservation and checks active organization membership and allowed role, including property assignment for non-owner staff, before calling the pass-issuance RPC.
- `checkout-complete`: validates session, reservation, membership/role, property assignment, checkout confirmations and idempotency key before calling the checkout finalization RPC.
- `receipt-link-issue`: validates session, receipt organization membership, role and property assignment before issuing a random capability token whose hash is stored.
- `checkout-manager-review`: validates session and reservation membership/role/property assignment before creating a room review.
- `engine-delivery-recovery` and `engine-delivery-recovery-queue`: validate the user session; recovery RPCs enforce owner/manager tenant authorization, and the queue endpoint checks active owner/manager membership before service-role queries.

These are static source findings, not live signed-JWT attack tests.

## 3. RLS-backed endpoints

- `receptionist-ai-reply` creates its Supabase client with the caller's publishable key and bearer JWT, validates the user with `auth.getUser()`, scopes conversation operations by organization, and additionally restricts existing owner-desk conversations to `created_by = auth.user.id`. The database policies require active organization/property role checks for creating conversations and owner-desk creator scoping for reads/updates.
- `receptionist-knowledge-context` uses the caller's JWT-bound client and `auth.getUser()`; receptionist and knowledge queries include organization filters. RLS policies require active organization membership, with property-role checks for property-specific knowledge.
- `receptionist-voice` validates a signed-in user but does not read tenant records or accept an organization identifier. It provides transcription and text-to-speech. The inspected source has input-size limits, but no application-level per-user rate limit was identified. This is an abuse/cost-control follow-up, not a cross-tenant data leak finding.

## 4. Important limitation

The available connected Supabase operations expose deployed function source and database queries, but no direct Edge Function invocation operation was available in this review. Therefore we did not execute invalid-token, wrong-tenant, cross-tenant reservation, payment, receipt, guest-pass, or storage HTTP requests using real signed user sessions.

Do not mark these endpoints penetration-tested. Source review plus database RLS simulations provide useful evidence, but do not replace signed-JWT API tests.

## 5. Findings and next tests

Positive source-level controls were identified for the payment, guest-pass, checkout, receipt, delivery recovery, receptionist conversation, and knowledge-context paths.

Outstanding:
1. Execute a real signed-JWT negative test matrix for both test accounts against the high-impact endpoints.
2. Verify storage object read/upload denial across the two workspaces using real sessions.
3. Add or verify per-user/per-IP rate limits and spending caps for the voice transcription/TTS endpoint.
4. Run provider signature-negative and webhook replay tests for Paystack and Meta.
5. Keep actual payment/booking E2E tests in a controlled test environment. Do not create real charges or guest bookings in the internal QA tenant.

**Phase status:** Phase Zero remains OPEN. Phase One is NOT authorized. No production changes were made in this review.
