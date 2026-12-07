/**
 * Tenant-safe context resolution primitives.
 *
 * This module deliberately does not create a Supabase client or accept a service-role
 * client. The caller supplies a repository whose queries must use the authenticated
 * user's JWT for owner/manager/operations/verification resolution. Inbound resolution must only be called after
 * the channel adapter has verified the provider webhook signature.
 */
export type TenantRole = "owner" | "manager" | "operations" | "verification";

export type ActiveMembership = {
  organizationId: string;
  role: TenantRole;
  status: string;
};

export type BusinessContext = {
  organizationId: string;
  organizationName: string;
  businessProfile: Record<string, unknown>;
  receptionist: Record<string, unknown> | null;
  properties: Record<string, unknown>[];
  rooms: Record<string, unknown>[];
  knowledgeEntries: Record<string, unknown>[];
};

export type TenantRepository = {
  /** Must be scoped to the authenticated user and return active memberships only. */
  listActiveMemberships(userId: string): Promise<ActiveMembership[]>;
  /** Must query organization by ID with the same authenticated user's RLS session. */
  loadBusinessContext(organizationId: string): Promise<BusinessContext | null>;
  /** Must return only properties visible to this user under the organization's RLS policy. */
  listAccessiblePropertyIds(userId: string, organizationId: string): Promise<string[]>;
};

export type InboundRoute = {
  organizationId: string;
  propertyId: string | null;
  status: string;
  destination: string;
  provider: string;
  receptionistInstanceId: string;
  phoneNumberId: string;
  providerPhoneNumberRef: string | null;
};

export type InboundTenantRepository = {
  /** Exact provider + destination + optional provider-number reference lookup; reject duplicates. */
  findActiveRoute(provider: string, normalizedDestination: string, providerDestinationId?: string): Promise<InboundRoute | null>;
  /** Load the business context strictly by the route's organization ID. */
  loadBusinessContext(organizationId: string, receptionistInstanceId?: string): Promise<BusinessContext | null>;
};

export class TenantContextError extends Error {
  readonly code: "UNAUTHENTICATED" | "NO_ACTIVE_MEMBERSHIP" | "AMBIGUOUS_ORGANIZATION" |
    "FORBIDDEN" | "ROUTE_NOT_FOUND" | "INVALID_INPUT" | "CONTEXT_NOT_FOUND";
  constructor(code: TenantContextError["code"], message: string) {
    super(message);
    this.name = "TenantContextError";
    this.code = code;
  }
}

function required(value: string, field: string): string {
  const result = value.trim();
  if (!result) throw new TenantContextError("INVALID_INPUT", field + " is required.");
  return result;
}

function scopedContext(context: BusinessContext, propertyIds: string[] | null): BusinessContext {
  if (!propertyIds) return context;
  const allowed = new Set(propertyIds);
  return {
    ...context,
    properties: context.properties.filter((property) =>
      typeof property.id === "string" && allowed.has(property.id)
    ),
    rooms: context.rooms.filter((room) =>
      typeof room.property_id === "string" && allowed.has(room.property_id)
    ),
    knowledgeEntries: context.knowledgeEntries.filter((entry) =>
      entry.property_id === null ||
      (typeof entry.property_id === "string" && allowed.has(entry.property_id))
    ),
  };
}

/**
 * Resolve owner/manager/operations/verification context. A requested organization is only a selector, never
 * authorization: active membership is checked before any business data is loaded.
 */
export async function resolveUserTenantContext(args: {
  userId: string | null | undefined;
  requestedOrganizationId?: string | null;
  repository: TenantRepository;
}): Promise<{ context: BusinessContext; role: TenantRole; accessiblePropertyIds: string[] | null }> {
  if (!args.userId?.trim()) {
    throw new TenantContextError("UNAUTHENTICATED", "An authenticated user is required.");
  }
  const userId = args.userId.trim();
  const memberships = await args.repository.listActiveMemberships(userId);
  const active = memberships.filter((item) => item.status === "active");

  if (active.length === 0) {
    throw new TenantContextError("NO_ACTIVE_MEMBERSHIP", "No active business membership was found.");
  }

  const requestedId = args.requestedOrganizationId?.trim();
  let membership: ActiveMembership | undefined;

  if (requestedId) {
    membership = active.find((item) => item.organizationId === requestedId);
    if (!membership) {
      throw new TenantContextError("FORBIDDEN", "You do not have active access to this business.");
    }
  } else {
    if (active.length !== 1) {
      throw new TenantContextError("AMBIGUOUS_ORGANIZATION", "Select one of your active businesses.");
    }
    membership = active[0];
  }

  if (!["owner", "manager", "operations", "verification"].includes(membership.role)) {
    throw new TenantContextError("FORBIDDEN", "This membership role is not permitted to access the engine context.");
  }

  const context = await args.repository.loadBusinessContext(membership.organizationId);
  if (!context || context.organizationId !== membership.organizationId) {
    throw new TenantContextError("CONTEXT_NOT_FOUND", "Business context could not be loaded.");
  }

  let accessiblePropertyIds: string[] | null = null;
  if (membership.role !== "owner") {
    accessiblePropertyIds = await args.repository.listAccessiblePropertyIds(userId, membership.organizationId);
  }

  return {
    context: scopedContext(context, accessiblePropertyIds),
    role: membership.role,
    accessiblePropertyIds,
  };
}

/**
 * Resolve inbound tenant from a channel destination. Call only after webhook
 * signature verification. Never accept organizationId from the message payload.
 */
export async function resolveInboundTenantContext(args: {
  provider: string;
  destination: string;
  providerDestinationId?: string;
  webhookVerified: boolean;
  repository: InboundTenantRepository;
}): Promise<{ context: BusinessContext; route: InboundRoute }> {
  const provider = required(args.provider, "Channel provider").toLowerCase();
  const destination = required(args.destination, "Destination number");
  if (!/^\+[1-9][0-9]{7,14}$/.test(destination)) {
    throw new TenantContextError("INVALID_INPUT", "Destination must be a normalized E.164 phone number.");
  }
  if (provider !== "whatsapp" && provider !== "voice") {
    throw new TenantContextError("INVALID_INPUT", "This database currently supports whatsapp and voice routes only.");
  }
  if (!args.webhookVerified) {
    throw new TenantContextError("FORBIDDEN", "Channel webhook signature has not been verified.");
  }

  const route = await args.repository.findActiveRoute(provider, destination, args.providerDestinationId);
  if (!route || route.status !== "active" || route.provider.toLowerCase() !== provider ||
    route.destination !== destination) {
    throw new TenantContextError("ROUTE_NOT_FOUND", "No active business route matches this destination.");
  }

  const context = await args.repository.loadBusinessContext(route.organizationId, route.receptionistInstanceId);
  if (!context || context.organizationId !== route.organizationId) {
    throw new TenantContextError("CONTEXT_NOT_FOUND", "Business context could not be loaded.");
  }

  if (route.propertyId) {
    const belongsToRoute = context.properties.some((property) => property.id === route.propertyId);
    if (!belongsToRoute) {
      throw new TenantContextError("FORBIDDEN", "The channel route references a property outside its business.");
    }
  }

  return { context, route };
}
