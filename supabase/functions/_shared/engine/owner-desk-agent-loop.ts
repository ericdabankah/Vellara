import { executeOwnerDeskToolCalls, ownerDeskToolDefinitions, type OwnerDeskToolContext } from "./agent-tool-executor.ts";
import type { ModelMessage, ModelRequest, ModelResult, ModelTask } from "./model-types.ts";

export const OWNER_DESK_MAX_AGENT_ITERATIONS = 3;

export type OwnerDeskModelComplete = (task: ModelTask, request: ModelRequest) => Promise<ModelResult>;

export type OwnerDeskAgentLoopResult = {
  answer: string;
  model: string;
  provider: ModelResult["provider"];
  toolCalls: number;
  rejectedToolCalls: number;
  iterations: number;
};

/**
 * Runs a bounded, read-only Owner Desk agent loop. Authentication and tenant
 * context must be resolved before this function is called. The model never
 * receives authority beyond the executor's explicit tool allowlist.
 */
export async function runOwnerDeskAgentLoop(args: {
  messages: ModelMessage[];
  context: OwnerDeskToolContext;
  complete: OwnerDeskModelComplete;
  maxIterations?: number;
  maxOutputTokens?: number;
}): Promise<OwnerDeskAgentLoopResult> {
  const maxIterations = args.maxIterations ?? OWNER_DESK_MAX_AGENT_ITERATIONS;
  if (!Number.isInteger(maxIterations) || maxIterations < 1 || maxIterations > OWNER_DESK_MAX_AGENT_ITERATIONS) {
    throw new Error("Owner Desk agent iteration limit is invalid.");
  }

  const messages = [...args.messages];
  let toolCalls = 0;
  let rejectedToolCalls = 0;
  let lastResult: ModelResult | null = null;

  for (let iteration = 1; iteration <= maxIterations; iteration++) {
    const result = await args.complete("conversation", {
      messages,
      tools: ownerDeskToolDefinitions(),
      tool_choice: "auto",
      temperature: 0.2,
      max_output_tokens: args.maxOutputTokens ?? 600,
    });
    lastResult = result;

    if (result.tool_calls.length === 0) {
      const answer = result.text.trim();
      if (!answer) throw new Error("The AI provider returned an empty response.");
      return {
        answer: answer.slice(0, 5000),
        model: result.model,
        provider: result.provider,
        toolCalls,
        rejectedToolCalls,
        iterations: iteration,
      };
    }

    messages.push({
      role: "assistant",
      content: result.text,
      tool_calls: result.tool_calls,
    });
    const execution = executeOwnerDeskToolCalls(result.tool_calls, args.context);
    messages.push(...execution.messages);
    toolCalls += execution.executed;
    rejectedToolCalls += execution.rejected;
  }

  // Do not silently return an incomplete tool-request turn as if it were final.
  // One final tool-free completion gives the model a chance to summarize results.
  const finalResult = await args.complete("conversation", {
    messages,
    tools: ownerDeskToolDefinitions(),
    tool_choice: "none",
    temperature: 0.2,
    max_output_tokens: args.maxOutputTokens ?? 600,
  });
  const answer = finalResult.text.trim();
  if (!answer || finalResult.tool_calls.length) {
    throw new Error("The assistant did not produce a final response within the tool iteration limit.");
  }
  return {
    answer: answer.slice(0, 5000),
    model: finalResult.model || lastResult?.model || "unknown",
    provider: finalResult.provider,
    toolCalls,
    rejectedToolCalls,
    iterations: maxIterations + 1,
  };
}
