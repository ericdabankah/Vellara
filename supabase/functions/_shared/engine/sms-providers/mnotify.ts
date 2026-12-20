import { SmsProviderError, type SmsProviderAdapter, type SmsProviderCredentials, type SmsSendRequest, type SmsSendResult } from "../sms-provider.ts";

type MnotifyResponse = {
  status?: string;
  code?: string | number;
  message?: string;
  summary?: { _id?: string; message_id?: string; total_sent?: number; total_rejected?: number };
};

function required(credentials: SmsProviderCredentials, key: string): string {
  const value = credentials[key]?.trim();
  if (!value) throw new SmsProviderError("mnotify", "MNotify credentials are incomplete.", false);
  return value;
}

function localGhanaNumber(e164: string): string {
  if (!/^\+233[0-9]{9}$/.test(e164)) {
    throw new SmsProviderError("mnotify", "MNotify quick SMS currently supports Ghana E.164 numbers (+233) only. Select a provider that supports this destination.", false);
  }
  return "0" + e164.slice(4);
}

export function createMnotifyAdapter(fetcher: typeof fetch = fetch): SmsProviderAdapter {
  return {
    code: "mnotify",
    validateCredentials(credentials) {
      required(credentials, "api_key");
    },
    async send(request: SmsSendRequest, credentials: SmsProviderCredentials): Promise<SmsSendResult> {
      const apiKey = required(credentials, "api_key");
      if (request.from.length > 11) {
        throw new SmsProviderError("mnotify", "MNotify sender IDs must be 11 characters or fewer.", false);
      }
      const recipient = localGhanaNumber(request.to);
      const url = new URL("https://api.mnotify.com/api/sms/quick");
      // The documented BMS API accepts the API key as a query parameter.
      // Never log this URL: it contains the tenant's provider secret.
      url.searchParams.set("key", apiKey);
      let response: Response;
      try {
        response = await fetcher(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", "Accept": "application/json" },
          body: JSON.stringify({
            recipient: [recipient],
            sender: request.from,
            message: request.text,
            is_schedule: false,
            schedule_date: "",
          }),
          signal: AbortSignal.timeout(15000),
        });
      } catch {
        // A network timeout can happen after the provider accepted the campaign.
        // Do not automatically retry an ambiguous send and risk duplicate SMS.
        throw new SmsProviderError("mnotify", "MNotify send outcome is unknown after a network failure; reconcile before retrying.", false, "unknown");
      }

      let payload: MnotifyResponse;
      try {
        payload = await response.json();
      } catch {
        throw new SmsProviderError("mnotify", "MNotify returned an unreadable response.", response.status === 429 || response.status >= 500);
      }

      if (!response.ok) {
        const retryable = response.status === 429 || response.status >= 500;
        throw new SmsProviderError("mnotify", payload.message || "MNotify rejected the SMS request.", retryable);
      }
      if (payload.status?.toLowerCase() !== "success" || String(payload.code ?? "") !== "2000") {
        throw new SmsProviderError("mnotify", payload.message || "MNotify did not accept the SMS request.", false);
      }
      const id = payload.summary?._id || payload.summary?.message_id;
      if (!id) {
        throw new SmsProviderError("mnotify", "MNotify accepted the request but returned no campaign reference; reconcile before retrying.", false);
      }
      return {
        providerMessageId: String(id),
        acceptedAt: new Date().toISOString(),
        providerStatus: "accepted",
      };
    },
  };
}
