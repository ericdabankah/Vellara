# VELLARA Phase Zero Edge Function Authentication Review

**Date:** 2026-12-29  
**Project:** `iztktfglrvdpnwtvefdw`  
**Method:** Read-only deployed function inventory and source inspection. No function was changed or redeployed.

## 1. Deployed inventory snapshot

The project currently reports 17 ACTIVE Edge Functions. Functions configured with `verify_jwt=false` were specifically reviewed because they do not rely on Supabase's gateway JWT check and must enforce their own access model or intentionally serve public data.

## 2. Functions with verify_jwt=false

- **`receipt-verify` v4:** Public receipt-link verification uses a supplied 64-character hexadecimal token, hashes it with SHA-256, and looks up the stored token hash. It rejects missing, revoked, locked, or expired links before returning receipt snapshot data. This is a capability-token endpoint, not an authenticated owner endpoint. The source inspection did not establish rate-limit behaviour or a live token abuse test.
- **`engine-sms-reconcile` v1:** Requires a bearer value matching server-side `SMS_WORKER_SECRET` using a constant-time comparison before using the service-role client. It also requires the server-side credential encryption key. The secret value was not read or exposed. Live scheduler/worker invocation was not tested.
- **`engine-whatsapp-webhook` v2:** Source imports the Meta webhook raw-body signature verification helper and tenant-resolution logic. It is intended to authenticate Meta webhook requests by signature and resolve the inbound phone-number channel to tenant context. Live Meta webhook delivery and signature-negative tests remain unverified.
- **`paystack-webhook` v4:** Prior source inspection established Paystack signature verification and a server-side transaction verification call before applying payment through the database RPC. Live provider webhook tests remain unverified.
- **`public-property-catalog` v5:** Intentionally public GET endpoint. It accepts a validated organization UUID and returns only properties whose status is active and `is_available=true`; the deployed source was read back after rollout. Owner-specific metadata is conditional on a valid bearer session. The owner confirmed the Aurelia response has an empty properties array. No live raw HTTP response or adversarial query test was captured by the execution environment.

## 3. JWT-protected functions

The remaining deployed functions were reported with `verify_jwt=true` by the Supabase function inventory. This includes the receptionist AI/voice, checkout, guest-pass, receipt-link issuance, knowledge-context, manager-review, and delivery-recovery queue/recovery functions.

Source inspection of the delivery recovery endpoints showed explicit bearer validation and `auth.getUser()` session validation before privileged service-role reads or RPC calls. The queue endpoint additionally checks active owner/manager membership for the requested organization before returning tenant-scoped records. These are positive source-level findings, not live signed-JWT abuse-test results.

## 4. Phase Zero interpretation

No obvious unauthenticated service-role access path was identified in the reviewed `verify_jwt=false` function sources:
- worker secret for SMS reconciliation;
- provider signature validation for Meta WhatsApp and Paystack;
- unguessable, hashed capability token for public receipt verification;
- intentionally public, filtered property catalog.

This is not a complete penetration test. Outstanding evidence includes invalid-signature requests, missing/wrong worker-secret requests, cross-tenant signed-JWT requests to authenticated functions, receipt-token brute-force/rate-limit behaviour, and live provider callbacks.

**Phase status:** Phase Zero remains OPEN. Phase One is NOT authorized. Do not change function auth settings or deploy changes as part of this review without explicit owner approval.
