import { loadDeskData, loadSetupData } from "./deskApi";
import type { DeskData, SetupData } from "./types";

let cached: { at: number; promise: Promise<DeskData> } | null = null;
let pendingSelection: { page: string; id: string } | null = null;

/** Shared by Guests, Bookings and Front Desk so switching pages does not refetch everything. */
export function getData(force = false): Promise<DeskData> {
  if (!force && cached && Date.now() - cached.at < 30_000) return cached.promise;
  const promise = loadDeskData();
  cached = { at: Date.now(), promise };
  promise.catch(() => { if (cached?.promise === promise) cached = null; });
  return promise;
}
let setupCached: { at: number; promise: Promise<SetupData> } | null = null;
/** Workspace records for Calls, Properties and Settings. */
export function getSetup(force = false): Promise<SetupData> {
  if (!force && setupCached && Date.now() - setupCached.at < 30_000) return setupCached.promise;
  const promise = loadSetupData();
  setupCached = { at: Date.now(), promise };
  promise.catch(() => { if (setupCached?.promise === promise) setupCached = null; });
  return promise;
}
export const getBoth = () => Promise.all([getSetup(), getData()]).then(([setup, desk]) => ({ setup, desk }));
export const invalidate = () => { cached = null; setupCached = null; };
export const selectOnArrival = (page: string, id: string) => { pendingSelection = { page, id }; };
export function takeSelection(page: string): string {
  if (pendingSelection?.page !== page) return "";
  const id = pendingSelection.id; pendingSelection = null; return id;
}

/** Anything outside the desk pages that changes data (e.g. the guest registration dialog) fires this. */
if (typeof window !== "undefined") window.addEventListener("vellara:data-changed", invalidate);