export type ModelProvider = "cerebras" | "gemini";
export type ModelTask = "fast" | "conversation";

export type ModelRole = "system" | "user" | "assistant" | "tool";
export type ModelMessage = {
  role: ModelRole;
  content: string;
  name?: string;
  tool_call_id?: string;
  tool_calls?: ModelToolCall[];
};

export type ModelTool = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export type ModelToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type ModelRequest = {
  messages: ModelMessage[];
  tools?: ModelTool[];
  tool_choice?: "auto" | "none" | "required";
  temperature?: number;
  max_output_tokens?: number;
  response_format?: { type: "json_object" };
  metadata?: Record<string, string>;
};

export type ModelResult = {
  provider: ModelProvider;
  model: string;
  text: string;
  tool_calls: ModelToolCall[];
  finish_reason: string | null;
  usage: {
    input_tokens: number | null;
    output_tokens: number | null;
    total_tokens: number | null;
  };
  fell_back: boolean;
};

export type ModelStreamEvent =
  | { type: "text_delta"; text: string; provider: ModelProvider; model: string }
  | { type: "tool_call_delta"; index: number; id?: string; name?: string; arguments_delta?: string }
  | { type: "completed"; result: ModelResult };

export type ProviderConfig = {
  provider: ModelProvider;
  apiKey: string;
  model: string;
  baseUrl: string;
};

export class ModelProviderError extends Error {
  readonly provider: ModelProvider;
  readonly status: number | null;
  readonly retryable: boolean;
  readonly details: string;

  constructor(args: {
    provider: ModelProvider;
    message: string;
    status?: number | null;
    retryable?: boolean;
    details?: string;
  }) {
    super(args.message);
    this.name = "ModelProviderError";
    this.provider = args.provider;
    this.status = args.status ?? null;
    this.retryable = args.retryable ?? false;
    this.details = args.details ?? "";
  }
}
