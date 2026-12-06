import { mountLiveOwnerVoiceAssistant } from "./live-owner-assistant";

// Keep the desk runtime import stable while replacing the legacy chained voice pipeline.
export function mountOwnerVoiceAssistant(hero: HTMLElement, summary: HTMLElement): void {
  mountLiveOwnerVoiceAssistant(hero, summary);
}
