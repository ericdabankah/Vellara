export type KnowledgeSourceKind = "organization" | "property" | "room_type" | "knowledge_entry";

export interface KnowledgeSource {
  source_kind: KnowledgeSourceKind;
  source_id: string;
  organization_id: string;
  property_id: string | null;
  field_key: string;
  value: unknown;
  updated_at: string | null;
  visibility: "owner_context";
  source_label: string;
}

type DataRow = Record<string, unknown>;

function present(value: unknown): boolean {
  return value !== null && value !== undefined && value !== "";
}

function add(
  sources: KnowledgeSource[],
  kind: KnowledgeSourceKind,
  sourceId: string,
  organizationId: string,
  propertyId: string | null,
  fieldKey: string,
  value: unknown,
  updatedAt: unknown,
  label: string,
): void {
  if (!present(value)) return;
  sources.push({
    source_kind: kind,
    source_id: sourceId,
    organization_id: organizationId,
    property_id: propertyId,
    field_key: fieldKey,
    value,
    updated_at: typeof updatedAt === "string" ? updatedAt : null,
    visibility: "owner_context",
    source_label: label,
  });
}

export function buildStructuredSources(input: {
  organizationId: string;
  businessProfile: DataRow | null;
  property: DataRow | null;
  roomTypes: DataRow[];
}): KnowledgeSource[] {
  const sources: KnowledgeSource[] = [];
  const { organizationId, businessProfile, property, roomTypes } = input;

  if (businessProfile) {
    const id = organizationId;
    for (const field of ["display_name", "description", "country_code", "timezone", "currency"]) {
      add(sources, "organization", id, organizationId, null, field, businessProfile[field], businessProfile.updated_at, "Business profile");
    }
  }

  if (property) {
    const id = String(property.id);
    const propertyFields = [
      "name", "description", "address_line_1", "address_line_2", "city",
      "region", "postal_code", "country_code", "timezone_override",
      "currency_override", "amenities",
    ];
    for (const field of propertyFields) {
      add(sources, "property", id, organizationId, id, field, property[field], property.updated_at, "Selected property");
    }
  }

  for (const roomType of roomTypes) {
    const id = String(roomType.id);
    const roomTypeFields = [
      "name", "description", "default_capacity", "bed_configuration",
      "amenities", "default_nightly_rate_minor",
    ];
    for (const field of roomTypeFields) {
      add(sources, "room_type", id, organizationId, String(roomType.property_id), field, roomType[field], roomType.updated_at, "Room type: " + String(roomType.name || id));
    }
  }

  return sources;
}

export function boundRoomTypes<T>(rows: T[], limit = 100): { rows: T[]; truncated: boolean } {
  return {
    rows: rows.slice(0, limit),
    truncated: rows.length > limit,
  };
}

export function resolveConversationPropertyId(
  existingPropertyId: string | null,
  requestedPropertyId: string | null,
): { ok: true; propertyId: string | null } | { ok: false } {
  if (requestedPropertyId !== null && requestedPropertyId !== existingPropertyId) {
    return { ok: false };
  }
  return { ok: true, propertyId: existingPropertyId };
}

export function renderStructuredContext(sources: KnowledgeSource[]): string {
  const lines: string[] = [];
  for (const source of sources) {
    const value = typeof source.value === "string"
      ? source.value
      : JSON.stringify(source.value);
    lines.push(source.source_label + " [" + source.field_key + "]: " + value);
  }
  return lines.join("\n");
}
