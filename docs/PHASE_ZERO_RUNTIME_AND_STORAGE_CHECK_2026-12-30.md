# VELLARA Phase Zero Runtime and Storage Check

**Date:** 2026-12-30  
**Project:** Supabase `iztktfglrvdpnwtvefdw`  
**Method:** Read-only log inspection and database catalog queries. No schema, policy, function, bucket, or data changes.

## 1. Recent runtime evidence

The Supabase unified log stream contained activity in the last 24 hours, including authenticated REST requests from the second test account to its own workspace. The inspected requests carried an authenticated JWT subject matching the second account and returned HTTP 200 for queries filtered to `VELLARA Isolation QA Workspace` (`83c8934a-4e7e-48ab-8ace-788b36c13223`).

This is useful evidence that the browser session was authenticated and that the second workspace was being queried. It does not prove that a forged cross-tenant request is denied; the earlier SQL role simulations remain the evidence for that specific denial.

No Edge Function invocations were found in the inspected last-24-hour request-log query. Therefore the logs do not provide runtime evidence for invalid-token or cross-tenant calls to the authenticated Edge Functions.

## 2. Storage inventory and policies

The `property-assets` bucket remains private. The database query found zero stored objects in the project at the time of inspection. Consequently there is no existing object with which to perform a meaningful real-user read/denial comparison.

The `storage.objects` policy definitions were re-read:
- INSERT is restricted to authenticated users, the `property-assets` bucket, a strict organization/property/object UUID path and approved image extensions; the organization/property must resolve to an active property and the user must have owner, manager, or operations property role.
- SELECT uses the same bucket and strict path structure, and requires owner, manager, operations, or verification property role.
- UPDATE requires owner, manager, or operations property role and repeats the path/bucket checks in both USING and WITH CHECK.
- No DELETE policy was present.

The storage policies look appropriately scoped at source level. No live signed-user upload/read/denial test was possible through the connected toolset, and there are currently no stored objects to test against. Do not mark storage end-to-end verified.

## 3. Voice endpoint cost-abuse review

The deployed `receptionist-voice` source validates a signed-in user, limits audio upload size to 24 MiB, limits speech text to 200 characters, restricts voice names and applies upstream timeouts. No application-level per-user request quota, per-IP throttle, or durable usage counter was identified in the inspected source.

This is a cost-abuse hardening gap to address before broad production exposure. No code or production setting was changed. A safe implementation should enforce limits server-side and should not trust client-supplied user or organization identifiers.

## 4. Tooling limitation

The available connected Supabase tools provide database SQL, logs, and Edge Function source retrieval/deployment, but do not expose a direct Edge Function invocation or storage object upload/download action. We therefore did not execute real signed-session HTTP negative tests in this pass.

## 5. Status and next gate

- Second account's authenticated browser access to its own workspace: owner-confirmed, with matching authenticated REST log evidence.
- Cross-tenant SQL read/write simulations: passed for the specific previously tested organization/property paths.
- Storage policy source review: positive; end-to-end verification blocked by zero objects and missing direct signed-session storage action.
- Authenticated Edge Function source review: positive controls identified; runtime negative tests still blocked.
- Voice API: add server-side rate/usage limits before wider exposure.
- Provider webhook signature/replay tests and full booking/payment E2E tests remain outstanding.

**Phase Zero remains OPEN. Phase One is NOT authorized.** No production changes were made during this check.
