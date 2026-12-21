import { supabase } from "./lib/supabase";

type PropertyDraft = {
  name: string; type: string; loc: string; price: number; cap: number; beds: number;
  baths: number; size: number; desc: string; avail: boolean; am: string[]; imgs: File[];
};
type APanel = { value: () => PropertyDraft; onPublish?: (input: PropertyDraft) => Promise<void> };
type VPApi = { setData?: (data: Record<string, unknown>) => void; go?: (page: string) => void };
declare global {
  interface Window { APanel?: APanel; VP?: VPApi; }
}

let mounted = false;

export function mountDeskPropertyDialog(): void {
  if (mounted) return;
  let attempts = 0;
  const install = () => {
    const dialog = document.getElementById("apdlg") as HTMLDialogElement | null;
    const publishButton = document.getElementById("pb") as HTMLButtonElement | null;
    const draftButton = document.getElementById("dr") as HTMLButtonElement | null;
    if (!dialog || !publishButton || !window.APanel) {
      if (attempts++ < 30) window.setTimeout(install, 100);
      return;
    }
    mounted = true;
    const byId = (id: string) => document.getElementById(id);
    const status = byId("st");
    const nameInput = byId("nm") as HTMLInputElement | null;
    const priceInput = byId("pr") as HTMLInputElement | null;
    const nameError = byId("e-nm");
    const priceError = byId("e-pr");
    const success = byId("ok");

    if (draftButton) {
      draftButton.disabled = true;
      draftButton.textContent = "Draft unavailable";
      draftButton.title = "Draft saving is not connected to a backend.";
    }

    const publish = async (input: PropertyDraft) => {
      const adapter = (window as any).VellaraAdapter;
      if (!adapter?.properties?.create) throw new Error("The secure property service is not connected.");
      const created = await adapter.properties.create(input);
      if (!created?.ok) throw new Error(created?.why || "Property could not be published.");

      let refreshNotice = "";
      try {
        const fresh = await adapter.vp.load();
        if (!fresh?.ok) throw new Error(fresh?.why || "Portfolio refresh failed.");
        const workspaceId = localStorage.getItem("vellara.activeWorkspaceId") || "";
        if (supabase) {
          const media = await supabase.from("property_media")
            .select("property_id,storage_path,is_cover,display_order")
            .eq("organization_id", workspaceId)
            .is("room_id", null)
            .is("real_estate_unit_id", null)
            .order("display_order", { ascending: true })
            .limit(500);
          if (!media.error) {
            const covers = new Map<string, string>();
            (media.data || []).slice()
              .sort((a, b) => Number(Boolean(b.is_cover)) - Number(Boolean(a.is_cover)) || Number(a.display_order || 0) - Number(b.display_order || 0))
              .forEach(item => { if (!covers.has(String(item.property_id || ""))) covers.set(String(item.property_id || ""), String(item.storage_path || "")); });
            fresh.props = (fresh.props || []).map((property: unknown[]) => {
              const id = String(property[9] || "");
              return [...property.slice(0, 10), covers.get(id) || String(property[10] || "")];
            });
          } else {
            refreshNotice = " Photo previews will refresh when the portfolio reloads.";
          }
        } else {
          refreshNotice = " Photo previews will refresh when the portfolio reloads.";
        }
        window.VP?.setData?.(fresh);
        window.VP?.go?.("properties");
      } catch (error) {
        console.warn("Property was saved, but the portfolio refresh needs another attempt.", error);
        refreshNotice = " Reopen Properties to refresh the portfolio.";
      }
      if (status) status.textContent = "Property published." + refreshNotice;
      success?.classList.add("on");
    };

    window.APanel.onPublish = publish;
    publishButton.addEventListener("click", async event => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (nameError) nameError.textContent = "";
      if (priceError) priceError.textContent = "";
      nameInput?.classList.remove("bad");
      priceInput?.classList.remove("bad");
      const input = window.APanel?.value();
      if (!input) return;
      let valid = true;
      if (!input.name.trim()) { nameInput?.classList.add("bad"); if (nameError) nameError.textContent = "Give the property a name."; valid = false; }
      if (!(Number(input.price) > 0)) { priceInput?.classList.add("bad"); if (priceError) priceError.textContent = "Add a price per night."; valid = false; }
      if (!(Number(input.cap) > 0)) { if (status) status.textContent = "Set guest capacity before publishing."; valid = false; }
      if (!valid) return;
      publishButton.disabled = true;
      const previous = publishButton.textContent || "Publish property";
      publishButton.textContent = "Publishing…";
      if (status) status.textContent = "Saving property and photos…";
      success?.classList.remove("on");
      try {
        await publish(input);
        publishButton.textContent = "Published";
      } catch (error) {
        if (status) status.textContent = error instanceof Error ? error.message : "Property could not be published.";
        publishButton.disabled = false;
        publishButton.textContent = previous;
      }
    }, true);

    document.addEventListener("click", event => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const trigger = target.closest("[data-add-property]");
      if (!trigger) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (!dialog.open) dialog.showModal();
    }, true);
  };
  install();
}
