# VELLARA Engine R1: Business Context and Request Contract

Status: implementation branch, not deployed.
Branch: `engine-r1-business-context`
Base: `vellara-preview`

## Purpose

R1 establishes a trusted workspace context for authenticated dashboard requests. It does not yet accept voice-provider or WhatsApp-provider webhooks. Those channels must be authenticated by their own adapters before they can call internal orchestration.

## Security boundary

- The caller must provide a Supabase access token.
- The function validates the token with Supabase Auth `getUser()`; it never trusts a user ID supplied in JSON.
- Workspace selection is resolved from active `organization_memberships`.
- A caller-supplied `organization_id` is only a selector. It is not proof of access.
- Property access is restricted to active workspace managers (owner, manager, admin) or an active row in `property_staff_assignments`.
- All privileged reads are server-side and return an allowlisted set of fields. Receptionist `configuration` and secrets are deliberately excluded.
- The service-role key is never returned to the caller.
- No database schema changes are part of R1.

## Endpoint

Supabase Edge Function: `engine-context`

Method: `POST`

Authentication: `Authorization: Bearer <Supabase access token>`

Request:

```json
{
  "organization_id": "optional UUID",
  "property_id": "optional UUID"
}
```

The endpoint does not accept a client-selected channel, role, user ID, permission list, receptionist ID, or arbitrary payload. The authenticated dashboard channel is assigned server-side.

## Success response

```json
{
  "request_id": "server-generated UUID",
  "success": true,
  "status": "resolved",
  "context": {
    "channel": "dashboard",
    "user": { "id": "authenticated user UUID" },
    "membership": {
      "role": "active membership role",
      "organization_id": "workspace UUID"
    },
    "organization": { "id": "UUID", "name": "Workspace", "status": "active" },
    "business": {},
    "property": null,
    "properties": [],
    "receptionists": [],
    "locale": {
      "timezone": "Africa/Accra",
      "currency": "GHS",
      "country_code": "GH"
    }
  }
}
```

## Workspace selection

If the user has multiple active memberships and no workspace is supplied, the endpoint returns HTTP 409 with `WORKSPACE_SELECTION_REQUIRED` and a safe list of accessible workspace IDs, names and roles.

## Error contract

Errors use:
```json
{
  "request_id": "server-generated UUID",
  "success": false,
  "error": { "code": "STABLE_ERROR_CODE", "message": "Safe user-facing message" }
}
```

Expected codes include `AUTH_REQUIRED`, `INVALID_SESSION`, `NO_ACTIVE_WORKSPACE`, `WORKSPACE_SELECTION_REQUIRED`, `WORKSPACE_ACCESS_DENIED`, `PROPERTY_NOT_FOUND`, `PROPERTY_ACCESS_DENIED`, `INVALID_JSON`, and `CONTEXT_LOOKUP_FAILED`.

## Existing database dependencies verified for this implementation

- `organizations(id, name, status)`
- `organization_memberships(organization_id, user_id, role, status)`
- `business_profiles(organization_id, business_type, display_name, description, contact_email, contact_phone_e164, website_url, country_code, timezone, currency, city, region)`
- `properties(id, organization_id, vertical, name, property_type, listing_type, status, city, region, timezone_override, currency_override)`
- `property_staff_assignments(organization_id, property_id, user_id, revoked_at)`
- `receptionist_instances(id, organization_id, display_name, description, status, greeting, language_code, timezone, configuration)`

## Explicitly out of scope

- Voice and WhatsApp inbound identity resolution. Provider signatures and number-routing rules must be implemented in their respective gateways; callers must never be able to impersonate a provider by sending `channel: "voice"`.
- AI calls or tool execution.
- Booking, payment, subscription or receipt mutations.
- New tables, policies or database migrations.
- Deployment to Supabase or Cloudflare.

## R1 acceptance tests

1. No Authorization header returns 401.
2. Invalid/expired JWT returns 401.
3. A user without active memberships returns 403.
4. A user with one active membership resolves it without a client-supplied organization ID.
5. A user with multiple active memberships receives 409 and only their accessible workspace choices.
6. Supplying another user's organization ID returns 403.
7. A manager can resolve a property belonging to their workspace.
8. A property from another workspace returns 404, without disclosing its owner.
9. A staff member can resolve only assigned properties.
10. A staff member cannot resolve an unassigned property.
11. Receptionist secrets/configuration are not exposed.
12. Every response contains a server-generated request ID.

## Next R1.1 work

Add provider-authenticated number resolution for Retell and WhatsApp after the provider webhook contracts and signing mechanisms are verified. Then introduce a shared internal context resolver used by both provider adapters and the dashboard endpoint.
