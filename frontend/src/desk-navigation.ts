type NavItem = { tab: string; label: string };

const primaryItems: NavItem[] = [
  { tab: "command", label: "Console" },
  { tab: "calls", label: "Calls" },
  { tab: "inbox", label: "Guests" },
  { tab: "bookings", label: "Bookings" },
  { tab: "frontdesk", label: "Front Desk" },
  { tab: "properties", label: "Properties" },
  { tab: "settings", label: "Settings" },
];

const operationItems = primaryItems.filter(item =>
  ["inbox", "bookings", "frontdesk"].includes(item.tab),
);

const layoutItems = [
  ["dock", "Dock", "Floating bar at the bottom"],
  ["sidebar", "Sidebar", "Icons down the left"],
  ["ops", "Operations", "Grouped menu"],
  ["slim", "Slim", "Core items only"],
] as const;

const iconFor = (nav: HTMLElement, tab: string): string =>
  nav.querySelector<HTMLButtonElement>(`button[data-desk-tab="${tab}"] svg`)?.outerHTML || "";

export function mountDeskNavigation(nav: HTMLElement): void {
  if (document.getElementById("dock")) return;

  const sourceButton = (tab: string) =>
    nav.querySelector<HTMLButtonElement>(`button[data-desk-tab="${tab}"]`);

  const activate = (tab: string) => sourceButton(tab)?.click();
  const makeNavButton = (item: NavItem, className = "") => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.targetTab = item.tab;
    button.setAttribute("aria-label", item.label);
    button.title = item.label;
    if (className) button.className = className;
    button.innerHTML = iconFor(nav, item.tab);
    const label = document.createElement("span");
    label.textContent = item.label;
    button.append(label);
    button.addEventListener("click", () => activate(item.tab));
    return button;
  };

  // Restore the approved floating navigation, while routing every item into
  // the same live navigation buttons used by the production desk runtime.
  const dock = document.createElement("nav");
  dock.id = "dock";
  dock.setAttribute("aria-label", "Sections");
  primaryItems.forEach((item, index) => {
    if (index === 2 || index === 5) {
      const separator = document.createElement("i");
      separator.setAttribute("aria-hidden", "true");
      dock.append(separator);
    }
    dock.append(makeNavButton(item));
  });
  document.body.append(dock);

  const operationsButton = document.createElement("button");
  operationsButton.id = "opbtn";
  operationsButton.type = "button";
  operationsButton.title = "Operations";
  operationsButton.setAttribute("aria-label", "Operations");
  operationsButton.setAttribute("aria-haspopup", "menu");
  operationsButton.setAttribute("aria-expanded", "false");
  operationsButton.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></svg>';
  const propertiesButton = sourceButton("properties");
  if (propertiesButton) nav.insertBefore(operationsButton, propertiesButton);
  else nav.append(operationsButton);

  const operationsMenu = document.createElement("div");
  operationsMenu.id = "opm";
  operationsMenu.setAttribute("role", "menu");
  const menuHeading = document.createElement("small");
  menuHeading.textContent = "Operations";
  operationsMenu.append(menuHeading);
  operationItems.forEach(item => {
    const button = makeNavButton(item);
    button.setAttribute("role", "menuitem");
    operationsMenu.append(button);
  });
  document.body.append(operationsMenu);

  const closeOperations = () => {
    operationsMenu.classList.remove("on");
    operationsButton.setAttribute("aria-expanded", "false");
  };
  operationsButton.addEventListener("click", event => {
    event.stopPropagation();
    if (operationsMenu.classList.contains("on")) {
      closeOperations();
      return;
    }
    const rect = operationsButton.getBoundingClientRect();
    const menuWidth = 222;
    const menuHeight = operationsMenu.offsetHeight || 190;
    operationsMenu.style.left = `${Math.min(window.innerWidth - menuWidth - 12, Math.max(12, rect.right + 14))}px`;
    const top = rect.top + menuHeight > window.innerHeight - 12
      ? Math.max(12, rect.bottom - menuHeight)
      : Math.max(12, rect.top - 8);
    operationsMenu.style.top = `${top}px`;
    operationsMenu.classList.add("on");
    operationsButton.setAttribute("aria-expanded", "true");
  });
  operationsMenu.addEventListener("click", event => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLButtonElement>("button[data-target-tab]");
    if (!button) return;
    activate(button.dataset.targetTab || "");
    closeOperations();
  });
  document.addEventListener("click", event => {
    const target = event.target;
    if (target instanceof Node && !operationsMenu.contains(target) && target !== operationsButton) closeOperations();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") closeOperations();
  });

  const topTools = document.querySelector<HTMLElement>(".top .tr, .tr");
  const slim = document.createElement("div");
  slim.id = "sx";
  operationItems.filter(item => item.tab !== "bookings")
    .concat([{ tab: "settings", label: "Settings" }])
    .forEach(item => slim.append(makeNavButton(item)));
  if (topTools) topTools.insertBefore(slim, topTools.firstChild);

  const layoutSwitcher = document.createElement("div");
  layoutSwitcher.className = "lw";
  layoutSwitcher.innerHTML = '<button class="pill ico" type="button" aria-label="Change layout" aria-haspopup="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/></svg></button><div class="lm"><div></div></div>';
  const layoutMenu = layoutSwitcher.querySelector<HTMLElement>(".lm > div");
  if (layoutMenu) {
    layoutItems.forEach(([key, label, description]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.layout = key;
      const title = document.createElement("b");
      title.textContent = label;
      const detail = document.createElement("small");
      detail.textContent = description;
      button.append(title, detail);
      layoutMenu.append(button);
    });
  }
  if (topTools) topTools.insertBefore(layoutSwitcher, slim);

  const setLayout = (layout: string) => {
    document.body.dataset.nav = layout;
    layoutMenu?.querySelectorAll<HTMLButtonElement>("button[data-layout]").forEach(button => {
      button.classList.toggle("a", button.dataset.layout === layout);
    });
    closeOperations();
    window.scrollTo(0, 0);
  };
  layoutSwitcher.addEventListener("click", event => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const choice = target.closest<HTMLButtonElement>("button[data-layout]");
    if (choice?.dataset.layout) {
      setLayout(choice.dataset.layout);
      layoutSwitcher.classList.add("shut");
      layoutSwitcher.classList.remove("open");
      return;
    }
    if (target.closest("button[aria-label='Change layout']")) {
      layoutSwitcher.classList.toggle("open");
    }
  });
  layoutSwitcher.addEventListener("mouseleave", () => layoutSwitcher.classList.remove("shut", "open"));
  document.addEventListener("click", event => {
    const target = event.target;
    if (target instanceof Node && !layoutSwitcher.contains(target)) layoutSwitcher.classList.remove("open");
  });

  const syncActiveState = () => {
    const syncGroup = (container: HTMLElement) => {
      container.querySelectorAll<HTMLButtonElement>("button[data-target-tab]").forEach(button => {
        const active = sourceButton(button.dataset.targetTab || "")?.classList.contains("on") || false;
        button.classList.toggle("on", active);
        if (active) button.setAttribute("aria-current", "page");
        else button.removeAttribute("aria-current");
      });
    };
    syncGroup(dock);
    syncGroup(slim);
    syncGroup(operationsMenu);
    operationsButton.classList.toggle("on", operationItems.some(item => sourceButton(item.tab)?.classList.contains("on")));
  };
  nav.addEventListener("click", () => window.requestAnimationFrame(syncActiveState));
  new MutationObserver(syncActiveState).observe(nav, {
    subtree: true,
    attributes: true,
    attributeFilter: ["class", "aria-current"],
  });
  const layoutFix = document.createElement("style");
  layoutFix.textContent = `
    body[data-nav="ops"] .rail button[data-desk-tab="inbox"],
    body[data-nav="ops"] .rail button[data-desk-tab="bookings"],
    body[data-nav="ops"] .rail button[data-desk-tab="frontdesk"] { display:none !important; }
    body[data-nav="slim"] .rail button[data-desk-tab="inbox"],
    body[data-nav="slim"] .rail button[data-desk-tab="frontdesk"],
    body[data-nav="slim"] .rail button[data-desk-tab="settings"] { display:none !important; }
  `;
  document.head.append(layoutFix);

  syncActiveState();
  setLayout("dock");
}
