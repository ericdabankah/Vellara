import { boundRoomTypes, buildStructuredSources, renderStructuredContext, resolveConversationPropertyId } from "../_shared/hotel-knowledge-read-model.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

Deno.test("organization-only retrieval includes organization facts but no property inventory", () => {
  const sources = buildStructuredSources({
    organizationId: "org-a",
    businessProfile: {
      display_name: "Example Hotel Group",
      currency: "GHS",
      updated_at: "2027-01-01T00:00:00Z",
    },
    property: null,
    roomTypes: [],
  });

  assert(sources.length === 2, "Expected only the two present organization facts.");
  assert(sources.every((source) => source.source_kind === "organization"), "Property facts must not appear without a selected property.");
  assert(sources.every((source) => source.property_id === null), "Organization facts must have null property scope.");
});

Deno.test("selected-property retrieval scopes property and room types to that property", () => {
  const sources = buildStructuredSources({
    organizationId: "org-a",
    businessProfile: { display_name: "Example Hotel Group" },
    property: {
      id: "property-a",
      name: "Aurelia QA",
      city: "Kumasi",
      updated_at: "2027-01-01T00:00:00Z",
    },
    roomTypes: [{
      id: "room-type-a",
      property_id: "property-a",
      name: "Standard",
      default_capacity: 2,
      default_nightly_rate_minor: 15000,
      updated_at: "2027-01-01T00:00:00Z",
    }],
  });

  assert(sources.some((source) => source.source_kind === "property" && source.property_id === "property-a"), "Selected property source missing.");
  assert(sources.some((source) => source.source_kind === "room_type" && source.property_id === "property-a"), "Selected property's room type source missing.");
  assert(sources.every((source) => source.property_id === null || source.property_id === "property-a"), "A different property scope leaked into the result.");
});

Deno.test("structured context retains source identity and does not expose room notes or media paths", () => {
  const sources = buildStructuredSources({
    organizationId: "org-a",
    businessProfile: null,
    property: { id: "property-a", name: "Aurelia QA" },
    roomTypes: [{ id: "type-a", property_id: "property-a", name: "Deluxe", default_capacity: 3 }],
  });
  const rendered = renderStructuredContext(sources);

  assert(sources.every((source) => source.source_id.length > 0), "Every fact must retain a source ID.");
  assert(sources.every((source) => source.visibility === "owner_context"), "Sources must be marked as private owner context.");
  assert(rendered.includes("Selected property [name]: Aurelia QA"), "Property fact was not rendered.");
  assert(rendered.includes("Room type: Deluxe [default_capacity]: 3"), "Room type fact was not rendered.");
  assert(!rendered.includes("storage_path") && !rendered.includes("notes"), "Internal room notes or storage paths must not be rendered.");
});


Deno.test("existing owner conversation keeps its original property scope when a follow-up omits property_id", () => {
  const result = resolveConversationPropertyId("property-a", null);
  assert(result.ok && result.propertyId === "property-a", "Follow-up must inherit the conversation property.");
});

Deno.test("existing owner conversation rejects a changed or newly injected property scope", () => {
  assert(!resolveConversationPropertyId("property-a", "property-b").ok, "A conversation must not switch to another property.");
  assert(!resolveConversationPropertyId(null, "property-a").ok, "An unscoped conversation must not gain a property scope midstream.");
  const unscoped = resolveConversationPropertyId(null, null);
  assert(unscoped.ok && unscoped.propertyId === null, "An unscoped conversation must remain unscoped.");
});


Deno.test("room type retrieval is bounded and reports truncation", () => {
  const rows = Array.from({ length: 101 }, (_, index) => ({ id: index }));
  const bounded = boundRoomTypes(rows, 100);
  assert(bounded.rows.length === 100, "At most 100 room types should enter owner context.");
  assert(bounded.truncated, "The caller must be told when additional room types exist.");
  const complete = boundRoomTypes(rows.slice(0, 100), 100);
  assert(!complete.truncated, "Exactly 100 rows should not be marked truncated.");
});
