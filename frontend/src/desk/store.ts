import { activeWorkspaceId, loadCallPageData, loadDeskData, loadSetupData } from "./deskApi";
import type { DeskData, SetupData } from "./types";

let cached: { workspaceId: string; at: number; promise: Promise<DeskData> } | null = null;
let pendingSelection: { page: string; id: string } | null = null;

/** Shared by Guests, Bookings and Front Desk so switching pages does not refetch everything. */
export function getData(force = false): Promise<DeskData> {
  const workspaceId = activeWorkspaceId();
  if (!force && cached && cached.workspaceId === workspaceId && Date.now() - cached.at < 30_000) return cached.promise;
  const promise = loadDeskData();
  cached = { workspaceId, at: Date.now(), promise };
  promise.catch(() => { if (cached?.promise === promise) cached = null; });
  return promise;
}
let setupCached: { workspaceId: string; at: number; promise: Promise<SetupData> } | null = null;
/** Workspace records for Calls, Properties and Settings. */
export function getSetup(force = false): Promise<SetupData> {
  const workspaceId = activeWorkspaceId();
  if (!force && setupCached && setupCached.workspaceId === workspaceId && Date.now() - setupCached.at < 30_000) return setupCached.promise;
  const promise = loadSetupData();
  setupCached = { workspaceId, at: Date.now(), promise };
  promise.catch(() => { if (setupCached?.promise === promise) setupCached = null; });
  return promise;
}
export const getBoth = () => Promise.all([getSetup(), getData()]).then(([setup, desk]) => ({ setup, desk }));
let callPageCache: { workspaceId: string; at: number; promise: ReturnType<typeof loadCallPageData> } | null = null;
export function getCallPageData(force = false) {
  const workspaceId = activeWorkspaceId();
  if (!force && callPageCache && callPageCache.workspaceId === workspaceId && Date.now() - callPageCache.at < 30_000) return callPageCache.promise;
  const promise = loadCallPageData();
  callPageCache = { workspaceId, at: Date.now(), promise };
  promise.catch(() => { if (callPageCache?.promise === promise) callPageCache = null; });
  return promise;
}
export const invalidate = () => { cached = null; setupCached = null; callPageCache = null; };
export const selectOnArrival = (page: string, id: string) => { pendingSelection = { page, id }; };
export function takeSelection(page: string): string {
  if (pendingSelection?.page !== page) return "";
  const id = pendingSelection.id; pendingSelection = null; return id;
}

/** Anything outside the desk pages that changes data (e.g. the guest registration dialog) fires this. */
if (typeof window !== "undefined") {
  window.addEventListener("vellara:data-changed", invalidate);
  window.addEventListener("storage", (event) => { if (event.key === "vellara.activeWorkspaceId") invalidate(); });
}