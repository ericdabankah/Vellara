import {
  resolveInboundTenantContext,
  resolveUserTenantContext,
  TenantContextError,
  type BusinessContext,
} from "./tenant-context.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
async function rejectsCode(promise: Promise<unknown>, code: string) {
  try { await promise; } catch (error) {
    assert(error instanceof TenantContextError, "Expected TenantContextError");
    assert(error.code === code, "Expected " + code + ", received " + error.code);
    return;
  }
  throw new Error("Expected rejection: " + code);
}
function business(id: string): BusinessContext {
  return {
    organizationId: id,
    organizationName: "Business " + id,
    businessProfile: { display_name: "Business " + id },
    receptionist: null,
    properties: [{ id: id + "-property-1" }, { id: "other-property" }],
    rooms: [{ id: id + "-room-1", property_id: id + "-property-1" }],
    knowledgeEntries: [
      { id: "global-fact", property_id: null },
      { id: "assigned-fact", property_id: id + "-property-1" },
      { id: "other-fact", property_id: "other-property" },
    ],
  };
}

Deno.test("missing authenticated user is rejected before repository access", async () => {
  let reads = 0;
  await rejectsCode(resolveUserTenantContext({
    userId: null,
    repository: {
      listActiveMemberships: async () => { reads++; return []; },
      loadBusinessContext: async () => null,
      listAccessiblePropertyIds: async () => [],
    },
  }), "UNAUTHENTICATED");
  assert(reads === 0, "Unauthenticated requests must not query memberships");
});

Deno.test("owner context resolves only after active membership verification", async () => {
  let loaded = "";
  const result = await resolveUserTenantContext({
    userId: "user-a",
    repository: {
      listActiveMemberships: async () => [{ organizationId: "org-a", role: "owner", status: "active" }],
      loadBusinessContext: async (id) => { loaded = id; return business(id); },
      listAccessiblePropertyIds: async () => [],
    },
  });
  assert(loaded === "org-a", "Expected authorized organization to load");
  assert(result.context.organizationId === "org-a", "Expected org-a context");
  assert(result.accessiblePropertyIds === null, "Owner should not be property-filtered");
});

Deno.test("forged organization ID is rejected before any context query", async () => {
  let loads = 0;
  await rejectsCode(resolveUserTenantContext({
    userId: "user-a",
    requestedOrganizationId: "org-victim",
    repository: {
      listActiveMemberships: async () => [{ organizationId: "org-a", role: "owner", status: "active" }],
      loadBusinessContext: async (id) => { loads++; return business(id); },
      listAccessiblePropertyIds: async () => [],
    },
  }), "FORBIDDEN");
  assert(loads === 0, "Must not load business context for forged organization");
});

Deno.test("multiple memberships require explicit organization selection", async () => {
  await rejectsCode(resolveUserTenantContext({
    userId: "user-a",
    repository: {
      listActiveMemberships: async () => [
        { organizationId: "org-a", role: "owner", status: "active" },
        { organizationId: "org-b", role: "operations", status: "active" },
      ],
      loadBusinessContext: async (id) => business(id),
      listAccessiblePropertyIds: async () => ["org-b-property-1"],
    },
  }), "AMBIGUOUS_ORGANIZATION");
});

Deno.test("operations receives only assigned properties", async () => {
  const result = await resolveUserTenantContext({
    userId: "operations-a",
    requestedOrganizationId: "org-a",
    repository: {
      listActiveMemberships: async () => [{ organizationId: "org-a", role: "operations", status: "active" }],
      loadBusinessContext: async (id) => business(id),
      listAccessiblePropertyIds: async () => ["org-a-property-1"],
    },
  });
  assert(result.context.properties.length === 1, "Expected only assigned property");
  assert(result.context.properties[0].id === "org-a-property-1", "Expected assigned property ID");
  assert(result.context.rooms.length === 1, "Expected rooms scoped to assigned property");
  assert(result.context.knowledgeEntries.length === 2, "Expected global and assigned-property knowledge only");
});

Deno.test("member without property assignments keeps organization-level context only", async () => {
  const result = await resolveUserTenantContext({
    userId: "operations-unassigned",
    requestedOrganizationId: "org-a",
    repository: {
      listActiveMemberships: async () => [{ organizationId: "org-a", role: "operations", status: "active" }],
      loadBusinessContext: async (id) => business(id),
      listAccessiblePropertyIds: async () => [],
    },
  });
  assert(result.context.properties.length === 0, "Must not expose unassigned properties");
  assert(result.context.rooms.length === 0, "Must not expose rooms without property access");
  assert(result.context.knowledgeEntries.length === 1, "May retain organization-wide knowledge only");
});

Deno.test("inactive membership cannot resolve business context", async () => {
  await rejectsCode(resolveUserTenantContext({
    userId: "user-a",
    repository: {
      listActiveMemberships: async () => [{ organizationId: "org-a", role: "owner", status: "suspended" }],
      loadBusinessContext: async (id) => business(id),
      listAccessiblePropertyIds: async () => [],
    },
  }), "NO_ACTIVE_MEMBERSHIP");
});

Deno.test("unverified inbound webhook is rejected before route lookup", async () => {
  let lookups = 0;
  await rejectsCode(resolveInboundTenantContext({
    provider: "whatsapp",
    destination: "+233200000001",
    webhookVerified: false,
    repository: {
      findActiveRoute: async () => { lookups++; return null; },
      loadBusinessContext: async (id) => business(id),
    },
  }), "FORBIDDEN");
  assert(lookups === 0, "Must not query routes before signature verification");
});

Deno.test("inbound route maps destination to exactly one business", async () => {
  let loaded = "";
  const result = await resolveInboundTenantContext({
    provider: "whatsapp",
    destination: "+233200000001",
    webhookVerified: true,
    repository: {
      findActiveRoute: async (provider, destination) => ({
        organizationId: "org-a", propertyId: null, status: "active", provider, destination, receptionistInstanceId: "receptionist-a", phoneNumberId: "phone-a", providerPhoneNumberRef: null,
      }),
      loadBusinessContext: async (id) => { loaded = id; return business(id); },
    },
  });
  assert(loaded === "org-a", "Expected route organization to load");
  assert(result.context.organizationId === "org-a", "Expected org-a tenant context");
});

Deno.test("inbound route cannot load a context belonging to a different organization", async () => {
  await rejectsCode(resolveInboundTenantContext({
    provider: "voice",
    destination: "+233200000001",
    webhookVerified: true,
    repository: {
      findActiveRoute: async (provider, destination) => ({
        organizationId: "org-a", propertyId: null, status: "active", provider, destination, receptionistInstanceId: "receptionist-a", phoneNumberId: "phone-a", providerPhoneNumberRef: null,
      }),
      loadBusinessContext: async () => business("org-victim"),
    },
  }), "CONTEXT_NOT_FOUND");
});

Deno.test("route property must belong to the resolved business", async () => {
  await rejectsCode(resolveInboundTenantContext({
    provider: "whatsapp",
    destination: "+233200000001",
    webhookVerified: true,
    repository: {
      findActiveRoute: async (provider, destination) => ({
        organizationId: "org-a", propertyId: "org-victim-property", status: "active", provider, destination, receptionistInstanceId: "receptionist-a", phoneNumberId: "phone-a", providerPhoneNumberRef: null,
      }),
      loadBusinessContext: async (id) => business(id),
    },
  }), "FORBIDDEN");
});
