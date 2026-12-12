---
name: vellara-project
description: Project-specific working guide for VELLARA. Use whenever planning, auditing, coding, reviewing, testing or deploying the VELLARA product.
---

# VELLARA Project Skill

## Mandatory first step
Before doing VELLARA work, read:
- `docs/VELLARA_PRODUCT_BLUEPRINT.md` for product vision, goals, requirements, architecture, delivery phases and acceptance gates.
- The current repository state, relevant code and open pull requests. The blueprint's implementation snapshot is historical and must be revalidated.

## Product identity
VELLARA is a multi-tenant business communications and operations platform built around an AI receptionist. It connects voice, WhatsApp, SMS, business-specific desk templates, mini-websites, bookings, payment verification, receipts and human escalation.

## Working principles
1. Treat the product blueprint as the requirements baseline, not proof that features exist.
2. Distinguish **implemented**, **partially implemented**, **missing**, **blocked** and **not verified**. Always cite code paths, migrations, tests, CI runs or production observations as evidence.
3. The database is the source of truth. The desk, mini-site and AI receptionist must use canonical, current business data.
4. Enforce tenant isolation in database policies and backend authorization. Frontend filtering is never sufficient.
5. Keep provider credentials server-side. Verify webhook signatures and use idempotency for callbacks and external side effects.
6. Do not treat a frontend payment success state or customer claim as proof of payment. Verify with the provider backend-to-backend.
7. Do not blindly retry ambiguous sends or payments. Reconcile first or route to audited manual review.
8. AI actions must be tenant-scoped and permissioned. Escalate uncertain, sensitive or approval-required actions to a human.
9. Build one complete hospitality journey before expanding to more verticals.
10. Prefer small, reviewable branches and pull requests. Run relevant CI and inspect diffs before recommending merge.

## Safety and release gates
- Never overwrite protected production receptionist functions without an explicit reviewed migration plan.
- Never apply production migrations, deploy Edge Functions, change secrets, activate providers, or merge a release merely because the user says "proceed" after a review step. Obtain explicit authorization for the specific production action.
- Keep production, staging and development credentials separate.
- Do not claim production readiness from CI alone. Verify browser flows, tenant security, provider behavior, payment reconciliation, backup/restore and rollback.
- Never put credentials, guest/customer PII or private exports in Git.
- Treat backups accurately: a table JSON export is not a full database backup; require restore testing.
- Preserve existing desk design unless the user explicitly requests UI changes. Avoid sample/placeholder data in production.

## Known repository and continuity snapshot
- GitHub repository: `ericdabankah/Vellara`.
- Stack: Cloudflare, GitHub and Supabase.
- Supabase project ID: `iztktfglrvdpnwtvefdw`.
- PR #55 release candidate base commit: `83e781b6c12063278bf27fc0e6b5d0549e3d7cbc`.
- PR #56 (`fix/delivery-reliability-hardening`) was last known open and draft, head `905bf53dd105a2d25a04ceebf15abef972fa9ea5`; recheck current state and CI before relying on it.
- PR #56 includes WhatsApp atomic event claiming, persisted outbound reply intent, delivery status correlation, MNotify unknown-send reconciliation and audited manual SMS resolution.
- Earlier CI passed on an intermediate PR #56 commit; latest head results were pending at the last recorded check.
- WhatsApp/SMS migrations and channel Edge Functions were not yet promoted to production at last verified review. Recheck live state.
- MTN Unicom SIP Trunk direct connectivity to a customer-owned AI voice application is not confirmed.
- Paystack was previously selected for payment work, but MTN options are being considered. Revalidate the decision and actual secrets.
- Voice quality was judged too robotic and needs a dedicated evaluation.
- Production receptionist functions are protected. Do not overwrite casually.

## How to resume work in a new session
1. Read this skill and `docs/VELLARA_PRODUCT_BLUEPRINT.md`.
2. Inspect repository branches, current default/feature branch, open PRs and latest workflow runs. Do not rely on remembered SHA values without checking.
3. Inspect relevant migrations, RLS policies, Edge Functions, frontend code and tests.
4. Check the current Supabase project state and deployed function list before proposing production changes.
5. Create or update a requirements-to-implementation matrix with evidence and test status.
6. State exactly what is verified, what remains uncertain and the safest next action.
7. Keep unrelated tracks separate: product requirements, backend reliability, voice provider investigation, payment-provider decision and UI work.

## Expected response style for project work
Be direct and technically rigorous. Challenge assumptions, identify failure modes and explain trade-offs. Do not agree just to be agreeable. Avoid claiming that work is complete until the code, tests or production state prove it. End with one concrete next action.
