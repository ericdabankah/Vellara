import { runOwnerDeskAgentLoop } from "./owner-desk-agent-loop.ts";
import type { ModelResult } from "./model-types.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const org = "11111111-1111-4111-8111-111111111111";
const property = "22222222-2222-4222-8222-222222222222";
const context = {
  organizationId: org,
  role: "owner" as const,
  accessiblePropertyIds: null,
  properties: [{ id: property, name: "Aurelia QA", status: "active" }],
  knowledgeEntries: [{
    id: "33333333-3333-4333-8333-333333333333",
    organization_id: org,
    property_id: property,
    category: "policy",
    title: "Check-in",
    body: "Check-in begins at 2 PM.",
    is_active: true,
  }],
};

function result(args: Partial<ModelResult> = {}): ModelResult {
  return {
    provider: "gemini",
    model: "gemini-test",
    text: "",
    tool_calls: [],
    finish_reason: "stop",
    usage: { input_tokens: null, output_tokens: null, total_tokens: null },
    fell_back: false,
    ...args,
  };
}

Deno.test("Owner Desk loop executes read-only tool and returns final model answer", async () => {
  const requests: any[] = [];
  let call = 0;
  const output = await runOwnerDeskAgentLoop({
    messages: [{ role: "user", content: "What properties are in this workspace?" }],
    context,
    complete: async (_task, request) => {
      requests.push(request);
      call++;
      if (call === 1) return result({
        finish_reason: "tool_calls",
        tool_calls: [{
          id: "call_properties",
          type: "function",
          function: { name: "list_properties", arguments: "{}" },
        }],
      });
      return result({ text: "There is one property: Aurelia QA." });
    },
  });
  assert(output.answer.includes("Aurelia QA"), "Expected model to summarize tool result");
  assert(output.toolCalls === 1 && output.rejectedToolCalls === 0, "Expected one successful read-only tool");
  assert(requests.length === 2, "Expected tool request followed by final model request");
  assert(requests[1].messages.some((message: any) => message.role === "tool" && message.tool_call_id === "call_properties"), "Expected tool result linked to call ID");
});

Deno.test("Owner Desk loop rejects unknown tools and still asks model for safe final response", async () => {
  let call = 0;
  const output = await runOwnerDeskAgentLoop({
    messages: [{ role: "user", content: "Do something unsupported." }],
    context,
    complete: async () => {
      call++;
      if (call === 1) return result({
        tool_calls: [{
          id: "call_unknown",
          type: "function",
          function: { name: "delete_booking", arguments: "{}" },
        }],
      });
      return result({ text: "I cannot perform that action." });
    },
  });
  assert(output.rejectedToolCalls === 1, "Expected unsupported tool to be rejected");
  assert(output.answer.includes("cannot perform"), "Expected safe final response");
});

Deno.test("Owner Desk loop has a bounded iteration count", async () => {
  let call = 0;
  const output = await runOwnerDeskAgentLoop({
    messages: [{ role: "user", content: "Keep calling tools." }],
    context,
    complete: async (_task, request) => {
      call++;
      if (request.tool_choice === "none") return result({ text: "I have completed the bounded lookup." });
      return result({
        tool_calls: [{
          id: "call_" + call,
          type: "function",
          function: { name: "list_properties", arguments: "{}" },
        }],
      });
    },
    maxIterations: 1,
  });
  assert(call === 2, "Expected one tool iteration and one forced tool-free final response");
  assert(output.iterations === 2, "Expected bounded finalization iteration");
});
