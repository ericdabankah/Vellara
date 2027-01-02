import type { ModelMessage, ModelTool, ModelToolCall } from "./model-types.ts";

export type OwnerDeskToolRole = "owner" | "manager" | "operations" | "verification";

export type OwnerDeskProperty = {
  id: string;
  name?: string | null;
  city?: string | null;
  region?: string | null;
  status?: string | null;
};

export type OwnerDeskKnowledgeEntry = {
  id: string;
  organization_id: string;
  property_id: string | null;
  category?: string | null;
  title?: string | null;
  body?: string | null;
  is_active?: boolean;
};

export type OwnerDeskToolContext = {
  organizationId: string;
  role: OwnerDeskToolRole;
  accessiblePropertyIds: string[] | null;
  properties: OwnerDeskProperty[];
  knowledgeEntries: OwnerDeskKnowledgeEntry[];
};

export type OwnerDeskToolExecution = {
  messages: ModelMessage[];
  executed: number;
  rejected: number;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_TOOL_CALLS = 4;
const MAX_ARGUMENT_LENGTH = 4096;

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseArguments(raw: string): Record<string, unknown> {
  if (typeof raw !== "string" || raw.length > MAX_ARGUMENT_LENGTH) {
    throw new Error("Tool arguments are missing or too large.");
  }
  const parsed: unknown = JSON.parse(raw);
  if (!object(parsed)) throw new Error("Tool arguments must be a JSON object.");
  return parsed;
}

function rejectUnknownKeys(args: Record<string, unknown>, allowed: string[]) {
  if (Object.keys(args).some((key) => !allowed.includes(key))) {
    throw new Error("Tool arguments contain unsupported fields.");
  }
}

function propertyAllowed(context: OwnerDeskToolContext, propertyId: string): boolean {
  if (!UUID.test(propertyId)) return false;
  if (!context.properties.some((property) => property.id === propertyId)) return false;
  return context.accessiblePropertyIds === null || context.accessiblePropertyIds.includes(propertyId);
}

function toolError(call: ModelToolCall, message: string): ModelMessage {
  return {
    role: "tool",
    name: call.function.name || "unknown_tool",
    tool_call_id: call.id,
    content: JSON.stringify({ ok: false, error: message }),
  };
}

export function ownerDeskToolDefinitions(): ModelTool[] {
  return [
    {
      type: "function",
      function: {
        name: "list_properties",
        description: "List active properties visible in the authenticated Owner Desk workspace. Use this before property-specific questions when the property is unclear.",
        parameters: {
          type: "object",
          properties: { property_id: { type: "string", description: "Optional property UUID to return one property." } },
          additionalProperties: false,
        },
      },
    },
    {
      type: "function",
      function: {
        name: "search_business_knowledge",
        description: "Search active owner-provided business knowledge visible to the authenticated workspace and property scope. This is informational only.",
        parameters: {
          type: "object",
          properties: {
            query: { type: "string", minLength: 2, maxLength: 200 },
            property_id: { type: "string", description: "Optional property UUID. Only accessible properties are allowed." },
          },
          required: ["query"],
          additionalProperties: false,
        },
      },
    },
  ];
}

/**
 * Executes only the small, read-only Owner Desk allowlist.
 * Tenant identity and access scope are supplied by the authenticated server
 * handler, never by model-generated arguments. This module performs no I/O.
 */
export function executeOwnerDeskToolCalls(
  calls: ModelToolCall[],
  context: OwnerDeskToolContext,
): OwnerDeskToolExecution {
  if (!UUID.test(context.organizationId)) throw new Error("A verified organization context is required.");
  if (!["owner", "manager", "operations"].includes(context.role)) {
    throw new Error("This role cannot execute Owner Desk assistant tools.");
  }
  if (calls.length > MAX_TOOL_CALLS) {
    throw new Error("The assistant requested too many tools in one turn.");
  }

  const messages: ModelMessage[] = [];
  const seenIds = new Set<string>();
  let executed = 0;
  let rejected = 0;

  for (const call of calls) {
    if (!call.id || call.id.length > 128 || seenIds.has(call.id)) {
      rejected++;
      messages.push(toolError(call, "Tool call ID is invalid or duplicated."));
      continue;
    }
    seenIds.add(call.id);

    try {
      const args = parseArguments(call.function.arguments);
      if (call.function.name === "list_properties") {
        rejectUnknownKeys(args, ["property_id"]);
        if (args.property_id !== undefined &&
            (typeof args.property_id !== "string" || !propertyAllowed(context, args.property_id))) {
          throw new Error("That property is not available in your current workspace scope.");
        }
        const properties = context.properties
          .filter((property) => !args.property_id || property.id === args.property_id)
          .filter((property) => context.accessiblePropertyIds === null ||
            context.accessiblePropertyIds.includes(property.id))
          .filter((property) => property.status === undefined || property.status === "active")
          .slice(0, 50)
          .map((property) => ({
            id: property.id,
            name: property.name ?? "Unnamed property",
            city: property.city ?? null,
            region: property.region ?? null,
          }));
        messages.push({
          role: "tool",
          name: call.function.name,
          tool_call_id: call.id,
          content: JSON.stringify({ ok: true, count: properties.length, properties }),
        });
        executed++;
        continue;
      }

      if (call.function.name === "search_business_knowledge") {
        rejectUnknownKeys(args, ["query", "property_id"]);
        const query = typeof args.query === "string" ? args.query.trim() : "";
        if (query.length < 2 || query.length > 200) throw new Error("A search query between 2 and 200 characters is required.");
        if (args.property_id !== undefined &&
            (typeof args.property_id !== "string" || !propertyAllowed(context, args.property_id))) {
          throw new Error("That property is not available in your current workspace scope.");
        }
        const terms = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
        const entries = context.knowledgeEntries
          .filter((entry) => entry.organization_id === context.organizationId)
          .filter((entry) => entry.is_active !== false)
          .filter((entry) => entry.property_id === null ||
            (typeof entry.property_id === "string" && propertyAllowed(context, entry.property_id)))
          .filter((entry) => !args.property_id || entry.property_id === null || entry.property_id === args.property_id)
          .map((entry) => ({
            entry,
            text: [entry.category, entry.title, entry.body].filter(Boolean).join(" ").toLocaleLowerCase(),
          }))
          .filter(({ text }) => terms.some((term) => text.includes(term)))
          .slice(0, 5)
          .map(({ entry }) => ({
            id: entry.id,
            category: entry.category ?? null,
            title: entry.title ?? null,
            content: (entry.body ?? "").slice(0, 2000),
            property_id: entry.property_id,
          }));
        messages.push({
          role: "tool",
          name: call.function.name,
          tool_call_id: call.id,
          content: JSON.stringify({ ok: true, count: entries.length, entries }),
        });
        executed++;
        continue;
      }

      throw new Error("This tool is not enabled for the Owner Desk assistant.");
    } catch (error) {
      rejected++;
      messages.push(toolError(call, error instanceof Error ? error.message : "Tool execution was rejected."));
    }
  }

  return { messages, executed, rejected };
}

export const OWNER_DESK_MAX_TOOL_CALLS = MAX_TOOL_CALLS;
