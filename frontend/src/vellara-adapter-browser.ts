import { adapter, initialize } from "./vellara-adapter";

declare global {
  interface Window {
    dispatchEvent(event: Event): boolean;
  }
}

initialize()
  .then(() => {
    window.dispatchEvent(new CustomEvent("vellara:adapter-ready", {
      detail: { adapter }
    }));
  })
  .catch((error: unknown) => {
    window.dispatchEvent(new CustomEvent("vellara:adapter-error", {
      detail: error instanceof Error ? error : new Error("VELLARA adapter initialization failed.")
    }));
  });
