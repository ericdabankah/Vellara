/**
 * Provider-neutral SMS boundary.
 *
 * Engine code depends only on this contract. Provider credentials and API
 * details belong inside adapters and are supplied by trusted server code.
 * Never import a vendor SDK from the receptionist engine.
 */
export type SmsProviderCode = string;

export type SmsSendRequest = {
  to: string; // E.164
  from: string; // verified sender ID / provider number
  text: string;
  idempotencyKey: string;
  statusCallbackUrl?: string;
};

export type SmsSendResult = {
  providerMessageId: string;
  acceptedAt: string;
  providerStatus?: string;
};

export type SmsProviderCredentials = Record<string, string>;

export type SmsProviderAdapter = {
  readonly code: SmsProviderCode;
  validateCredentials(credentials: SmsProviderCredentials): void;
  send(request: SmsSendRequest, credentials: SmsProviderCredentials): Promise<SmsSendResult>;
};

export class SmsProviderError extends Error {
  readonly retryable: boolean;
  readonly providerCode: string;
  readonly outcome: "rejected" | "unknown";
  constructor(
    providerCode: string,
    message: string,
    retryable: boolean,
    outcome: "rejected" | "unknown" = "rejected",
  ) {
    super(message);
    this.name = "SmsProviderError";
    this.providerCode = providerCode;
    this.retryable = retryable;
    this.outcome = outcome;
  }
}

export function assertSmsRequest(request: SmsSendRequest): void {
  if (!/^\+[1-9][0-9]{7,14}$/.test(request.to)) throw new Error("SMS recipient must be E.164.");
  if (!(/^\+[1-9][0-9]{7,14}$/.test(request.from) || /^[A-Za-z0-9 _-]{1,20}$/.test(request.from))) throw new Error("SMS sender must be an E.164 number or alphanumeric sender ID.");
  if (!request.text.trim() || request.text.length > 1600) throw new Error("SMS text must contain 1 to 1600 characters.");
  if (!/^[A-Za-z0-9._:-]{8,160}$/.test(request.idempotencyKey)) throw new Error("SMS idempotency key is invalid.");
}

/**
 * Registry is intentionally explicit. Adding a provider means implementing
 * this interface and registering it here, not changing tenant or engine code.
 */
export class SmsProviderRegistry {
  private readonly adapters = new Map<string, SmsProviderAdapter>();

  register(adapter: SmsProviderAdapter): this {
    const code = adapter.code.trim().toLowerCase();
    if (!/^[a-z][a-z0-9_-]{1,39}$/.test(code)) throw new Error("SMS provider code is invalid.");
    if (this.adapters.has(code)) throw new Error("SMS provider is already registered.");
    this.adapters.set(code, adapter);
    return this;
  }

  get(code: string): SmsProviderAdapter {
    const adapter = this.adapters.get(code.trim().toLowerCase());
    if (!adapter) throw new SmsProviderError(code, "SMS provider is not configured.", false);
    return adapter;
  }

  list(): string[] {
    return [...this.adapters.keys()].sort();
  }
}

export async function sendSms(
  registry: SmsProviderRegistry,
  providerCode: string,
  request: SmsSendRequest,
  credentials: SmsProviderCredentials,
): Promise<SmsSendResult> {
  assertSmsRequest(request);
  const adapter = registry.get(providerCode);
  adapter.validateCredentials(credentials);
  return await adapter.send(request, credentials);
}
