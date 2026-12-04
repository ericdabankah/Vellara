import { esc } from "./format";
import { invalidate, getData } from "./store";
import { currentTab, bindTabs, navigate, PAGES, tabBar, writeHash, isDeskPage } from "./route";
import type { DeskPage } from "./route";
import { ensureDeskStyles } from "./styles";
import { mapDeskError } from "./logic";
import type { DeskData } from "./types";
import { activeWorkspaceId } from "./deskApi";

export const skeleton = () => `<div class="dk-skel" role="status" aria-label="Loading"><i></i><i></i></div>`;
export const empty = (title: string, text: string) => `<div class="dk-empty"><b>${esc(title)}</b>${esc(text)}</div>`;
export const errorCard = (message: string) =>
  `<div class="dk-note bad" role="alert">${esc(message)} <button type="button" class="btn o" data-dk-retry style="margin-left:10px;min-height:32px">Try again</button></div>`;

/** Notes shown above a data page when a table failed to load or hit its row limit. */
export function dataNotes(data: { errors: Record<string, string>; truncated: string[] }, tables: string[]): string {
  const bad = tables.filter((t) => data.errors[t]).map((t) => `${t.replaceAll("_", " ")} (${data.errors[t]})`);
  const cut = tables.filter((t) => data.truncated.includes(t)).map((t) => t.replaceAll("_", " "));
  return (bad.length ? `<div class="dk-note bad" role="alert">Some data could not be loaded: ${esc(bad.join("; "))}. Figures that depend on it may be incomplete.</div>` : "")
    + (cut.length ? `<div class="dk-note">Showing the most recent records for ${esc(cut.join(", "))}. Older records are not included in these totals.</div>` : "");
}

export function toast(message: string): void {
  let node = document.getElementById("dk-toast");
  if (!node) { node = document.createElement("div"); node.id = "dk-toast"; node.className = "dk-toast"; node.setAttribute("role", "status"); document.body.append(node); }
  node.textContent = message; node.classList.add("on");
  window.clearTimeout((node as unknown as { _t?: number })._t);
  (node as unknown as { _t?: number })._t = window.setTimeout(() => node?.classList.remove("on"), 3200);
}

export interface PageSpec<T = DeskData> {
  page: DeskPage;
  sub: (tab: string) => string;
  actions?: (tab: string) => string;
  /** Tabs that embed an existing live runtime return false and receive data === null. */
  needsData?: (tab: string) => boolean;
  load?: () => Promise<T>;
  render: (tab: string, body: HTMLElement, data: T | null, refresh: () => void) => void;
}

/** One shell for Guests, Bookings and Front Desk: header, rounded tab bar, URL-synced tab, loading and error states. */
export function mountDeskPage<T = DeskData>(el: HTMLElement, spec: PageSpec<T>, focusTab = false): void {
  ensureDeskStyles();
  const { page } = spec, def = PAGES[page], tab = currentTab(page);
  writeHash(page, tab);
  el.innerHTML = `<div class="dk" data-dk-page="${page}"><div class="vp-h"><div><em>${esc(def.eyebrow)}</em><h1 class="serif">${esc(def.label)}</h1><p>${esc(spec.sub(tab))}</p></div><div class="dk-actions">${spec.actions?.(tab) ?? ""}</div></div>${tabBar(page, tab)}<div class="dk-body" data-dk-body></div></div>`;
  const body = el.querySelector<HTMLElement>("[data-dk-body]") as HTMLElement;
  bindTabs(el, (next) => { writeHash(page, next); mountDeskPage(el, spec, true); });
  const activeTab = el.querySelector<HTMLElement>("[data-dk-tab].a");
  activeTab?.scrollIntoView?.({ inline: "center", block: "nearest" });
  if (focusTab) activeTab?.focus();
  el.querySelectorAll<HTMLElement>("[data-dk-nav]").forEach((node) => node.addEventListener("click", () => {
    const [p, t] = String(node.dataset.dkNav).split("/");
    if (isDeskPage(p)) navigate(p, t);
  }));
  const refresh = () => { invalidate(); mountDeskPage(el, spec); };
  if (spec.needsData && !spec.needsData(tab)) { spec.render(tab, body, null, refresh); return; }
  body.innerHTML = skeleton();
  const requestedWorkspace = activeWorkspaceId();
  ((spec.load ?? getData) as () => Promise<T>)().then((data) => {
    if (!body.isConnected) return;
    const loadedWorkspace = (data as { organizationId?: string } | null)?.organizationId;
    if (requestedWorkspace !== activeWorkspaceId() || (loadedWorkspace && loadedWorkspace !== activeWorkspaceId())) { mountDeskPage(el, spec); return; }
    body.onclick = null; body.oninput = null; body.onchange = null;
    spec.render(tab, body, data, refresh);  }).catch((error: unknown) => {
    if (!body.isConnected) return;
    body.innerHTML = errorCard(mapDeskError(error, "This page could not be loaded."));
    body.querySelector("[data-dk-retry]")?.addEventListener("click", refresh);
  });
}

/** Keep the caret in the search box when a list re-renders while typing. */
export function keepFocus(body: HTMLElement, selector: string, paint: () => void): void {
  const active = document.activeElement as HTMLInputElement | null;
  const had = active && body.contains(active) && active.matches(selector);
  const pos = had ? active.selectionStart : null;
  paint();
  if (had) { const next = body.querySelector<HTMLInputElement>(selector); next?.focus(); if (next && pos !== null) next.setSelectionRange(pos, pos); }
}