import { mountOwnerCommandPanel } from "./owner-command-panel";

// The owner command interface lives in a right-side drawer, outside the hero stage.
// Incoming customer call visuals and simulations remain owned by the call experience.
export function mountOwnerVoiceAssistant(_hero: HTMLElement, _summary: HTMLElement): void {
  mountOwnerCommandPanel();
}
