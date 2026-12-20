import { mountGroqOwnerVoiceAssistant } from "./groq-owner-assistant";

// Keep the desk runtime import stable while using the zero-additional-provider voice path.
export function mountOwnerVoiceAssistant(hero: HTMLElement, summary: HTMLElement): void {
  mountGroqOwnerVoiceAssistant(hero, summary);
}
