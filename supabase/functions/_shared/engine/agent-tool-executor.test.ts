import {
  executeOwnerDeskToolCalls,
  ownerDeskToolDefinitions,
  OWNER_DESK_MAX_TOOL_CALLS,
  type OwnerDeskToolContext,
} from "./agent-tool-executor.ts";
import type { ModelToolCall } from "./model-types.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const org = "11111111-1111-4111-8111-111111111111";
const propertyA = "22222222-2222-4222-8222-222222222222";
const propertyB = "33333333-3333-4333-8333-333333333333";

function context(overrides: Partial<OwnerDeskToolContext> = {}): OwnerDeskToolContext {
  return {
    organizationId: org,
    role: "owner",
    accessiblePropertyIds: null,
    properties: [
      { id: propertyA, name: "Aurelia Grand Hotel", city: "Kumasi", status: "active" },
      { id: propertyB, name: "Coastal Suites", city: "Cape Coast", status: "active" },
    ],
    knowledgeEntries: [
      { id: "fact-a", organization_id: org, property_id: null, title: "Check-in", body: "Check-in begins at 2 PM.", is_active: true },
      { id: "fact-b", organization_id: org, property_id: propertyA, title: "Breakfast", body: "Breakfast is served from 6 AM.", is_active: true },
      { id: "fact-other-tenant", organization_id: "44444444-4444-4444-8444-444444444444", property_id: null, title: "Secret", body: "Do not expose.", is_active: true },
      { id: "fact-inactive", organization_id: org, property_id: null, title: "Old policy", body: "Old check-in rule.", is_active: false },
    ],
    ...overrides,
  };
}

function call(id: string, name: string, args: unknown): ModelToolCall {
  return { id, type: "function", function: { name, arguments: typeof args === "string" ? args : JSON.stringify(args) } };
}

function data(message: { content: string }) {
  return JSON.parse(message.content);
}

Deno.test("publishes only the read-only allowlisted Owner Desk tools", () => {
  const names = ownerDeskToolDefinitions().map((tool) => tool.function.name);
  assert(names.length === 2, "Expected two tools in the initial allowlist");
  assert(names.includes("list_properties"), "Missing list_properties");
  assert(names.includes("search_business_knowledge"), "Missing search_business_knowledge");
});

Deno.test("lists only properties visible to the authenticated user", () => {
  const result = executeOwnerDeskToolCalls([call("c1", "list_properties", {})], context({
    role: "operations",
    accessiblePropertyIds: [propertyA],
  }));
  const payload = data(result.messages[0]);
  assert(result.executed === 1 && result.rejected === 0, "Expected successful read");
  assert(payload.count === 1, "Unassigned property must not be returned");
  assert(payload.properties[0].id === propertyA, "Wrong property returned");
});

Deno.test("knowledge search excludes other tenants and inactive entries", () => {
  const result = executeOwnerDeskToolCalls([
    call("c1", "search_business_knowledge", { query: "check-in" }),
  ], context());
  const payload = data(result.messages[0]);
  assert(payload.count === 1, "Expected only the matching active tenant fact");
  assert(payload.entries[0].id === "fact-a", "Wrong knowledge entry returned");
});

Deno.test("operations cannot query knowledge for an unassigned property", () => {
  const result = executeOwnerDeskToolCalls([
    call("c1", "search_business_knowledge", { query: "breakfast", property_id: propertyB }),
  ], context({ role: "operations", accessiblePropertyIds: [propertyA] }));
  assert(result.rejected === 1, "Expected property scope rejection");
  assert(data(result.messages[0]).ok === false, "Expected safe tool error");
});

Deno.test("organization and property IDs cannot be supplied as tenant overrides", () => {
  const result = executeOwnerDeskToolCalls([
    call("c1", "list_properties", { organization_id: "44444444-4444-4444-8444-444444444444" }),
  ], context());
  assert(result.rejected === 1, "Unknown tenant override must be rejected");
});

Deno.test("unknown tools and malformed JSON are rejected", () => {
  const result = executeOwnerDeskToolCalls([
    call("c1", "drop_database", {}),
    call("c2", "list_properties", "{"),
  ], context());
  assert(result.rejected === 2, "Both unsafe calls must be rejected");
  assert(result.messages.every((message) => data(message).ok === false), "Expected structured safe errors");
});

Deno.test("duplicate tool call IDs are rejected", () => {
  const result = executeOwnerDeskToolCalls([
    call("same", "list_properties", {}),
    call("same", "list_properties", {}),
  ], context());
  assert(result.executed === 1 && result.rejected === 1, "Duplicate call must not execute twice");
});

Deno.test("tool call count is bounded before execution", () => {
  const calls = Array.from({ length: OWNER_DESK_MAX_TOOL_CALLS + 1 }, (_, index) =>
    call("c" + index, "list_properties", {})
  );
  let rejected = false;
  try { executeOwnerDeskToolCalls(calls, context()); } catch { rejected = true; }
  assert(rejected, "Oversized tool batches must fail closed");
});

Deno.test("verification role cannot execute Owner Desk assistant tools", () => {
  let rejected = false;
  try { executeOwnerDeskToolCalls([call("c1", "list_properties", {})], context({ role: "verification" })); } catch { rejected = true; }
  assert(rejected, "Verification role must be denied");
});

Deno.test("invalid organization context is rejected", () => {
  let rejected = false;
  try { executeOwnerDeskToolCalls([call("c1", "list_properties", {})], context({ organizationId: "not-a-uuid" })); } catch { rejected = true; }
  assert(rejected, "Invalid organization context must fail closed");
});
