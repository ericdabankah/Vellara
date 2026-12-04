import { esc } from "./format";

export type DeskPage = "calls" | "guests" | "bookings" | "frontdesk" | "properties" | "settings";
export interface PageDef { label: string; eyebrow: string; railTab: string; tabs: Array<{ id: string; label: string }> }
export const PAGES: Record<DeskPage, PageDef> = {
  calls: { label: "Calls", eyebrow: "Front desk", railTab: "calls", tabs: [{ id: "log", label: "Call log" }, { id: "missed", label: "Missed" }, { id: "insights", label: "Insights" }] },
  properties: { label: "Properties", eyebrow: "Portfolio", railTab: "properties", tabs: [{ id: "portfolio", label: "Portfolio" }, { id: "rooms", label: "Rooms" }] },
  settings: { label: "Settings", eyebrow: "Control", railTab: "settings", tabs: [{ id: "receptionist", label: "Receptionist" }, { id: "voice", label: "Voice and language" }, { id: "numbers", label: "Numbers" }, { id: "business", label: "Business" }, { id: "handover", label: "Handover and hours" }] },
  guests: { label: "Guests", eyebrow: "Relationships", railTab: "inbox", tabs: [{ id: "directory", label: "Directory" }, { id: "segments", label: "Segments" }, { id: "value", label: "Value" }] },
  bookings: { label: "Bookings", eyebrow: "Reservations and revenue", railTab: "bookings", tabs: [{ id: "timeline", label: "Timeline" }, { id: "walkin", label: "Walk-in booking" }, { id: "all", label: "All bookings" }, { id: "revenue", label: "Revenue" }] },
  frontdesk: { label: "Front Desk", eyebrow: "Operations", railTab: "frontdesk", tabs: [{ id: "checkin", label: "Check-in" }, { id: "checkout", label: "Check-out" }, { id: "receipts", label: "Receipts" }, { id: "activity", label: "Activity" }] },
};
export const isDeskPage = (v: string): v is DeskPage => v in PAGES;

export function parseHash(hash = window.location.hash): { page: string; tab: string } {
  const m = /^#([a-z]+)(?:\/([a-z0-9-]+))?/.exec(hash);
  return { page: m?.[1] ?? "", tab: m?.[2] ?? "" };
}
/** The tab named in the URL if it belongs to this page, otherwise the page's first tab. */
export function currentTab(page: DeskPage): string {
  const r = parseHash();
  return r.page === page && PAGES[page].tabs.some((t) => t.id === r.tab) ? r.tab : PAGES[page].tabs[0].id;
}
export function writeHash(page: DeskPage, tab: string): void {
  const next = `#${page}/${tab}`;
  if (window.location.hash !== next) window.history.replaceState(null, "", next);
}
/** Console has no hash; leaving a desk page for the Console clears it. */
export function clearDeskHash(): void {
  if (isDeskPage(parseHash().page)) window.history.replaceState(null, "", window.location.pathname + window.location.search);
}

export function tabBar(page: DeskPage, active: string): string {
  return `<div class="dk-tabs" role="tablist" aria-label="${esc(PAGES[page].label)} sections">${PAGES[page].tabs
    .map((t) => `<button type="button" role="tab" id="dk-tab-${page}-${t.id}" data-dk-tab="${t.id}" aria-selected="${t.id === active}" tabindex="${t.id === active ? 0 : -1}" class="${t.id === active ? "a" : ""}">${esc(t.label)}</button>`).join("")}</div>`;
}
/** Click and arrow-key handling for a tab bar rendered by tabBar(). */
export function bindTabs(root: HTMLElement, select: (tab: string) => void): void {
  root.querySelectorAll<HTMLButtonElement>("[data-dk-tab]").forEach((button) => {
    button.addEventListener("click", () => select(button.dataset.dkTab || ""));
    button.addEventListener("keydown", (event) => {
      const tabs = [...root.querySelectorAll<HTMLButtonElement>("[data-dk-tab]")];
      const i = tabs.indexOf(button);
      const next = event.key === "ArrowRight" ? tabs[(i + 1) % tabs.length] : event.key === "ArrowLeft" ? tabs[(i - 1 + tabs.length) % tabs.length] : event.key === "Home" ? tabs[0] : event.key === "End" ? tabs[tabs.length - 1] : null;
      if (next) { event.preventDefault(); next.focus(); select(next.dataset.dkTab || ""); }
    });
  });
}

/** Go to another desk page and tab through the real rail button, so the sidebar highlight stays right. */
export function navigate(page: DeskPage, tab?: string): void {
  writeHash(page, tab ?? PAGES[page].tabs[0].id);
  const rail = document.querySelector<HTMLElement>(`[data-desk-tab="${PAGES[page].railTab}"]`);
  if (rail && !rail.classList.contains("on")) rail.click();
  else (window as unknown as { VP?: { go(k: string): void } }).VP?.go(page);
}
/** Re-render the current page after the URL hash was edited or followed. */
export function applyHash(): void {
  const { page } = parseHash();
  if (isDeskPage(page)) navigate(page, currentTab(page));
}