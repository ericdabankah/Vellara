import type { SupabaseClient } from "npm:@supabase/supabase-js@2.57.0";
import type {
  ActiveMembership,
  BusinessContext,
  InboundRoute,
  InboundTenantRepository,
  TenantRepository,
} from "./tenant-context.ts";

type DbClient = SupabaseClient<any, "public", any>;

type DbError = { message?: string } | null;

type InboundRouteRow = {
  organization_id: string;
  phone_number_id: string;
  receptionist_instance_id: string;
  channel: string;
  is_enabled: boolean;
};

type InboundChannelRow = {
  organization_id: string;
  phone_number_id: string;
  provider_phone_number_ref: string | null;
};

function failOnError(error: DbError, operation: string): void {
  if (error) throw new Error("Tenant repository " + operation + " failed: " + (error.message ?? "database error"));
}

function asSingle<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

async function loadBusinessContext(
  client: DbClient,
  organizationId: string,
  receptionistInstanceId?: string,
): Promise<BusinessContext | null> {
  const organizationQuery = client
    .from("organizations")
    .select("id,name,status")
    .eq("id", organizationId)
    .eq("status", "active")
    .maybeSingle();

  const profileQuery = client
    .from("business_profiles")
    .select("*")
    .eq("organization_id", organizationId)
    .maybeSingle();

  let receptionistQuery = client
    .from("receptionist_instances")
    .select("id,organization_id,display_name,description,status,greeting,language_code,timezone,configuration")
    .eq("organization_id", organizationId)
    .eq("status", "active");

  if (receptionistInstanceId) {
    receptionistQuery = receptionistQuery.eq("id", receptionistInstanceId);
  } else {
    receptionistQuery = receptionistQuery.order("updated_at", { ascending: false }).limit(1);
  }

  const propertiesQuery = client
    .from("properties")
    .select("*")
    .eq("organization_id", organizationId);

  const roomsQuery = client
    .from("rooms")
    .select("*")
    .eq("organization_id", organizationId);

  const knowledgeQuery = client
    .from("receptionist_knowledge_entries")
    .select("id,organization_id,property_id,category,title,body,source_type,metadata,tags,updated_at")
    .eq("organization_id", organizationId)
    .eq("is_active", true)
    .order("updated_at", { ascending: false });

  const [organizationResult, profileResult, receptionistResult, propertiesResult, roomsResult, knowledgeResult] =
    await Promise.all([
      organizationQuery,
      profileQuery,
      receptionistQuery,
      propertiesQuery,
      roomsQuery,
      knowledgeQuery,
    ]);

  failOnError(organizationResult.error, "organization lookup");
  failOnError(profileResult.error, "business profile lookup");
  failOnError(receptionistResult.error, "receptionist lookup");
  failOnError(propertiesResult.error, "property lookup");
  failOnError(roomsResult.error, "room inventory lookup");
  failOnError(knowledgeResult.error, "knowledge lookup");

  const organization = organizationResult.data;
  const profile = profileResult.data;
  if (!organization || !profile) return null;

  const receptionist = asSingle(receptionistResult.data);
  if (receptionistInstanceId && !receptionist) return null;

  return {
    organizationId: organization.id,
    organizationName: organization.name,
    businessProfile: profile,
    receptionist: receptionist,
    properties: propertiesResult.data ?? [],
    rooms: roomsResult.data ?? [],
    knowledgeEntries: knowledgeResult.data ?? [],
  };
}

/**
 * Authenticated repository. The supplied client MUST be created with the
 * user's verified access token and a publishable/anon key, never a service key.
 * RLS is intentionally relied on for property and property-scoped knowledge rows.
 */
export function createUserTenantRepository(client: DbClient): TenantRepository {
  return {
    async listActiveMemberships(userId: string): Promise<ActiveMembership[]> {
      const { data, error } = await client
        .from("organization_memberships")
        .select("organization_id,role,status")
        .eq("user_id", userId)
        .eq("status", "active");
      failOnError(error, "membership lookup");
      return (data ?? []).map((row: Record<string, string>) => ({
        organizationId: row.organization_id,
        role: row.role as ActiveMembership["role"],
        status: row.status,
      }));
    },

    async loadBusinessContext(organizationId: string): Promise<BusinessContext | null> {
      return await loadBusinessContext(client, organizationId);
    },

    /**
     * Query properties through RLS instead of reading property_staff_assignments
     * directly. That table is intentionally not readable by operations/verification
     * members; properties RLS already applies has_property_role + active assignments.
     */
    async listAccessiblePropertyIds(_userId: string, organizationId: string): Promise<string[]> {
      const { data, error } = await client
        .from("properties")
        .select("id")
        .eq("organization_id", organizationId);
      failOnError(error, "RLS-scoped property access lookup");
      return (data ?? []).map((row: { id: string }) => row.id);
    },
  };
}

/**
 * Privileged inbound repository. Construct this only inside a server-side
 * channel adapter after authenticating the provider webhook. Never expose the
 * service-role client or this repository to browser code.
 */
export function createInboundTenantRepository(serviceClient: DbClient): InboundTenantRepository {
  return {
    async findActiveRoute(provider: string, normalizedDestination: string, providerDestinationId?: string): Promise<InboundRoute | null> {
      const { data, error } = await serviceClient
        .from("receptionist_number_routes")
        .select([
          "organization_id",
          "phone_number_id",
          "receptionist_instance_id",
          "channel",
          "priority",
          "is_enabled",
          "organization_phone_numbers!inner(phone_e164,status,verification_status)",
          "receptionist_instances!inner(id,status)",
        ].join(","))
        .eq("channel", provider)
        .eq("is_enabled", true)
        .eq("organization_phone_numbers.phone_e164", normalizedDestination)
        .eq("organization_phone_numbers.status", "active")
        .eq("organization_phone_numbers.verification_status", "verified")
        .eq("receptionist_instances.status", "active")
        .order("priority", { ascending: true });

      failOnError(error, "inbound route lookup");
      const rows = (data ?? []) as unknown as InboundRouteRow[];
      if (rows.length === 0) return null;

      // phone_number_channels references organization_phone_numbers, not routes.
      // Resolve it separately rather than assuming a PostgREST relationship exists.
      const phoneNumberIds = [...new Set(rows.map((row) => row.phone_number_id))];
      let channelQuery = serviceClient
        .from("phone_number_channels")
        .select("organization_id,phone_number_id,provider_phone_number_ref")
        .eq("channel", provider)
        .eq("status", "active")
        .in("phone_number_id", phoneNumberIds);
      if (providerDestinationId) {
        channelQuery = channelQuery.eq("provider_phone_number_ref", providerDestinationId);
      }
      const { data: channelData, error: channelError } = await channelQuery;
      failOnError(channelError, "inbound channel binding lookup");
      const channels = (channelData ?? []) as InboundChannelRow[];
      const channelKey = (organizationId: string, phoneNumberId: string) =>
        organizationId + ":" + phoneNumberId;
      const activeChannelKeys = new Set(channels.map((row) => channelKey(row.organization_id, row.phone_number_id)));
      const matchedRows = rows.filter((row) => activeChannelKeys.has(channelKey(row.organization_id, row.phone_number_id)));
      if (matchedRows.length === 0) return null;

      const activeRows: InboundRouteRow[] = [];
      for (const row of matchedRows) {
        const { data: organization, error: organizationError } = await serviceClient
          .from("organizations")
          .select("id")
          .eq("id", row.organization_id)
          .eq("status", "active")
          .maybeSingle();
        failOnError(organizationError, "inbound organization status lookup");
        if (organization) activeRows.push(row);
      }
      if (activeRows.length === 0) return null;

      const organizationIds = new Set(activeRows.map((row) => row.organization_id));
      if (organizationIds.size !== 1) {
        throw new Error("Ambiguous active inbound route: destination maps to multiple businesses.");
      }

      const selected = activeRows[0];
      const selectedChannel = channels.find((row) =>
        row.organization_id === selected.organization_id &&
        row.phone_number_id === selected.phone_number_id
      );
      return {
        organizationId: selected.organization_id,
        propertyId: null,
        status: selected.is_enabled ? "active" : "disabled",
        destination: normalizedDestination,
        provider: selected.channel,
        receptionistInstanceId: selected.receptionist_instance_id,
        phoneNumberId: selected.phone_number_id,
        providerPhoneNumberRef: selectedChannel?.provider_phone_number_ref ?? null,
      };
    },

    async loadBusinessContext(
      organizationId: string,
      receptionistInstanceId?: string,
    ): Promise<BusinessContext | null> {
      return await loadBusinessContext(serviceClient, organizationId, receptionistInstanceId);
    },
  };
}
