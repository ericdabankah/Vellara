import { SmsProviderError, type SmsProviderAdapter, type SmsProviderCredentials, type SmsSendRequest, type SmsSendResult } from "../sms-provider.ts";

function credential(credentials: SmsProviderCredentials, key: string): string {
  const value = credentials[key]?.trim();
  if (!value) throw new SmsProviderError("twilio", "Twilio credentials are incomplete.", false);
  return value;
}

type TwilioMessageResponse = { sid?: string; status?: string; message?: string; code?: number };

export function createTwilioAdapter(fetcher: typeof fetch = fetch): SmsProviderAdapter {
  return {
    code: "twilio",
    validateCredentials(credentials) {
      credential(credentials, "account_sid");
      credential(credentials, "auth_token");
    },
    async send(request: SmsSendRequest, credentials: SmsProviderCredentials): Promise<SmsSendResult> {
      const accountSid = credential(credentials, "account_sid");
      const authToken = credential(credentials, "auth_token");
      if (!/^AC[0-9a-f]{32}$/i.test(accountSid)) {
        throw new SmsProviderError("twilio", "Twilio Account SID format is invalid.", false);
      }
      const body = new URLSearchParams({
        To: request.to,
        From: request.from,
        Body: request.text,
      });
      if (request.statusCallbackUrl) {
        let callback: URL;
        try { callback = new URL(request.statusCallbackUrl); }
        catch { throw new SmsProviderError('twilio', 'Twilio status callback URL is invalid.', false); }
        if (callback.protocol !== 'https:') throw new SmsProviderError('twilio', 'Twilio status callback must use HTTPS.', false);
        body.set('StatusCallback', callback.toString());
      }
      const basic = btoa(accountSid + ":" + authToken);
      let response: Response;
      try {
        response = await fetcher(
          "https://api.twilio.com/2010-04-01/Accounts/" + encodeURIComponent(accountSid) + "/Messages.json",
          {
            method: "POST",
            headers: {
              "Authorization": "Basic " + basic,
              "Content-Type": "application/x-www-form-urlencoded",
              "Accept": "application/json",
            },
            body,
            signal: AbortSignal.timeout(15000),
          },
        );
      } catch {
        // A timeout after provider acceptance is ambiguous; do not blindly resend.
        throw new SmsProviderError("twilio", "Twilio send outcome is unknown after a network failure; reconcile before retrying.", false, "unknown");
      }

      let payload: TwilioMessageResponse;
      try {
        payload = await response.json();
      } catch {
        throw new SmsProviderError("twilio", "Twilio returned an unreadable response.", response.status === 429 || response.status >= 500);
      }
      if (!response.ok) {
        const retryable = response.status === 429 || response.status >= 500;
        throw new SmsProviderError("twilio", payload.message || "Twilio rejected the SMS request.", retryable);
      }
      if (!payload.sid) {
        throw new SmsProviderError("twilio", "Twilio response did not include a message SID.", false);
      }
      return {
        providerMessageId: payload.sid,
        acceptedAt: new Date().toISOString(),
        providerStatus: payload.status || "accepted",
      };
    },
  };
}
