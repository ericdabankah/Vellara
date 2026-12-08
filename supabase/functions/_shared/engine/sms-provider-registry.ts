import { SmsProviderRegistry } from "./sms-provider.ts";
import { createMnotifyAdapter } from "./sms-providers/mnotify.ts";
import { createTwilioAdapter } from "./sms-providers/twilio.ts";

/**
 * Server-side registry. Provider choice remains tenant configuration; this
 * registry only determines which vetted adapters the deployment supports.
 */
export function createSmsProviderRegistry(fetcher: typeof fetch = fetch): SmsProviderRegistry {
  return new SmsProviderRegistry()
    .register(createMnotifyAdapter(fetcher))
    .register(createTwilioAdapter(fetcher));
}
