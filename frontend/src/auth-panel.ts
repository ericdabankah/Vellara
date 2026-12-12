import {
  createAccount,
  createWorkspace,
  loadAvailableSignupPlans,
  loadWorkspaces,
  requestMagicLink,
  signInWithPassword,
} from "./auth/auth-service";
import { isSupabaseConfigured } from "./lib/supabase";
import type { User } from "@supabase/supabase-js";
import { getBusinessTemplate, isBusinessType } from "./business-template-registry";

const byId = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;

const signInForm = byId<HTMLFormElement>("f");
const signupForm = byId<HTMLFormElement>("f2");
const magicLinkButton = byId<HTMLButtonElement>("ml");
const signInButton = byId<HTMLButtonElement>("go");
const signupButton = byId<HTMLButtonElement>("sgo");
const nextButton = byId<HTMLButtonElement>("next");

// Keep deployment diagnostics out of the customer-facing authentication panel.
function removePanelDiagnostics() {
  const phrases = [
    "VELLARA authentication is not configured in this deployment. Please contact support.",
    "VELLARA authentication is not configured. Set the Supabase URL and publishable key.",
    "Secure access powered by Supabase",
  ];
  document.querySelectorAll<HTMLElement>("body *").forEach((element) => {
    if (element.childElementCount !== 0) return;
    const copy = element.textContent?.replace(/\\s+/g, " ").trim() ?? "";
    if (!copy || !phrases.some((phrase) => copy.includes(phrase))) return;
    const target = element.closest<HTMLElement>(".sec, .auth-config-notice, .supabase-attribution, footer") ?? element;
    target.hidden = true;
    target.setAttribute("aria-hidden", "true");
  });
}

removePanelDiagnostics();

function showStatus(id: string, message: string, kind: "error" | "success" = "error") {
  const element = byId(id);
  element.textContent = message;
  element.dataset.kind = kind;
  element.style.display = "block";
}

function clearStatus(id: string) {
  const element = byId(id);
  element.textContent = "";
  element.style.display = "none";
  delete element.dataset.kind;
}

function setBusy(button: HTMLButtonElement, busy: boolean, idleLabel: string) {
  button.disabled = busy;
  const label = button.querySelector("span");
  if (label) label.textContent = busy ? "Please wait…" : idleLabel;
}

function redirectUrl() {
  return window.location.origin + "/";
}

function selectedPlanCode() {
  const selected = document.querySelector<HTMLInputElement>('input[name="plan"]:checked');
  return selected?.dataset.planCode ?? selected?.value.toLowerCase() ?? "";
}

function formatPlanPrice(amountMinor: number, currency: string) {
  return new Intl.NumberFormat("en-GH", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(amountMinor / 100);
}

async function syncPlanCatalogue() {
  try {
    const { plans, prices } = await loadAvailableSignupPlans();
    const host = document.querySelector<HTMLElement>(".plans");
    if (!host) throw new Error("The plan selector is unavailable.");

    const priceByPlan = new Map(prices.map((price) => [price.plan_id, price]));
    const availableCodes = new Set<string>();

    for (const plan of plans) {
      const price = priceByPlan.get(plan.id);
      if (!price) continue;
      availableCodes.add(plan.code);
      let card = Array.from(host.querySelectorAll<HTMLLabelElement>(".plan")).find((item) => {
        const input = item.querySelector<HTMLInputElement>('input[name="plan"]');
        return input?.dataset.planCode === plan.code ||
          input?.value.toLowerCase() === plan.code;
      });

      if (!card) {
        card = document.createElement("label");
        card.className = "plan";
        const input = document.createElement("input");
        input.type = "radio";
        input.name = "plan";
        const panel = document.createElement("div");
        panel.className = "pc";
        const name = document.createElement("span");
        name.className = "pn";
        const amount = document.createElement("span");
        amount.className = "pp";
        const strong = document.createElement("b");
        amount.append(strong, document.createTextNode("/month"));
        const description = document.createElement("span");
        description.className = "pd";
        panel.append(name, amount, description);
        card.append(input, panel);
        host.append(card);
      }

      const input = card.querySelector<HTMLInputElement>('input[name="plan"]')!;
      input.value = plan.name;
      input.dataset.planCode = plan.code;
      input.dataset.price = new Intl.NumberFormat("en-GH", { maximumFractionDigits: 0 })
        .format(price.amount_minor / 100);
      const name = card.querySelector<HTMLElement>(".pn");
      const amount = card.querySelector<HTMLElement>(".pp b");
      const description = card.querySelector<HTMLElement>(".pd");
      if (name) name.textContent = plan.name;
      if (amount) amount.textContent = formatPlanPrice(price.amount_minor, price.currency);
      if (description) description.textContent = plan.description;
      card.hidden = false;
    }

    host.querySelectorAll<HTMLLabelElement>(".plan").forEach((card) => {
      const input = card.querySelector<HTMLInputElement>('input[name="plan"]');
      if (input && !availableCodes.has(input.dataset.planCode ?? "")) card.hidden = true;
    });

    const availableInputs = Array.from(host.querySelectorAll<HTMLInputElement>('input[name="plan"]'))
      .filter((input) => !input.closest<HTMLLabelElement>(".plan")?.hidden);
    if (!availableInputs.length) throw new Error("No plans are currently available for signup.");

    const preferred = availableInputs.find((input) => input.dataset.planCode === "growth") ?? availableInputs[0];
    availableInputs.forEach((input) => { input.checked = input === preferred; });
    availableInputs.forEach((input) => input.addEventListener("change", updatePlanKey));
    nextButton.disabled = false;
    updatePlanKey();
    clearStatus("planserr");
  } catch (error) {
    nextButton.disabled = true;
    showStatus("planserr", error instanceof Error ? error.message : "Could not load current plans.");
  }
}

function updatePlanKey() {
  const selected = document.querySelector<HTMLInputElement>('input[name="plan"]:checked');
  if (!selected) return;
  const name = selected.value;
  const price = selected.dataset.price ?? "";
  byId("ks").textContent = "YOUR KEY";
  byId("kr").textContent = name;
  byId("kl").textContent = "GH₵" + price + " / month";
  byId("cpn").textContent = name;
  byId("cpp").textContent = price;
}

async function openWorkspace(user: User) {
  let workspaces = await loadWorkspaces(user.id);
  if (!workspaces.length) {
    const metadata = user.user_metadata ?? {};
    const name = String(metadata.business_name ?? metadata.full_name ?? metadata.name ?? "").trim();
    const businessType = String(metadata.business_type ?? "");
    if (name.length < 2 || !isBusinessType(businessType)) {
      throw new Error("Your account is signed in, but its business setup is incomplete. Return to signup or contact VELLARA support.");
    }
    await createWorkspace(name, businessType);
    workspaces = await loadWorkspaces(user.id);
  }
  if (!workspaces.length) {
    throw new Error("Your account is authenticated, but no active workspace is available yet.");
  }
  // Prefer the live VELLARA hospitality workspace over alphabetically earlier
  // development/foundation workspaces. Remembered selection is only a fallback.
  const defaultWorkspace = workspaces.find((item) =>
    item.name.trim().toLowerCase() === "vellara developer workspace"
  ) ?? workspaces.find((item) => item.businessType === "hotel");
  const rememberedWorkspaceId = window.localStorage.getItem("vellara.activeWorkspaceId");
  const rememberedWorkspace = workspaces.find((item) => item.id === rememberedWorkspaceId);
  const workspace = defaultWorkspace ?? rememberedWorkspace ?? workspaces[0];
  window.localStorage.setItem("vellara.activeWorkspaceId", workspace.id);
  const template = getBusinessTemplate(workspace.businessType);
  if (!template || template.launchState !== "live") {
    window.location.replace("/workspace-setup.html?template=" + encodeURIComponent(workspace.businessType));
    return;
  }
  byId("stage").classList.add("granted");
  byId("go").classList.add("ok");
  byId("ks").textContent = "ACCESS GRANTED";
  byId("kr").textContent = workspace.name;
  byId("kl").textContent = "Opening your desk…";
  byId("gl").textContent = "Welcome in";
  byId("ar").textContent = "✓";
  // /desk is the canonical production route mapped to desk-production.html.
  window.setTimeout(() => window.location.replace("/desk"), 850);
}


if (!isSupabaseConfigured) {
  [signInButton, signupButton, magicLinkButton, nextButton].forEach((button) => { button.disabled = true; });
} else {
  signInForm.onsubmit = async (event) => {
    event.preventDefault();
    clearStatus("err");
    const email = byId<HTMLInputElement>("em").value.trim();
    const password = byId<HTMLInputElement>("pw").value;
    if (!/^\S+@\S+\.\S+$/.test(email)) return showStatus("err", "Enter a valid email address.");
    if (password.length < 8) return showStatus("err", "Password needs at least 8 characters.");
    setBusy(signInButton, true, "Sign in");
    try {
      const result = await signInWithPassword(email, password);
      if (!result.user) throw new Error("Supabase did not return an authenticated user.");
      await openWorkspace(result.user);
    } catch (error) {
      showStatus("err", error instanceof Error ? error.message : "Sign-in failed. Check your details and try again.");
      setBusy(signInButton, false, "Sign in");
    }
  };

  signupForm.onsubmit = async (event) => {
    event.preventDefault();
    clearStatus("serr");
    const name = byId<HTMLInputElement>("sn").value.trim();
    const businessType = byId<HTMLSelectElement>("sb").value;
    const email = byId<HTMLInputElement>("se").value.trim();
    const password = byId<HTMLInputElement>("sp").value;
    const planCode = selectedPlanCode();
    if (name.length < 2) return showStatus("serr", "Enter your business or property name.");
    if (!isBusinessType(businessType)) return showStatus("serr", "Choose one of the supported business types.");
    if (!/^\S+@\S+\.\S+$/.test(email)) return showStatus("serr", "Enter a valid email address.");
    if (password.length < 8) return showStatus("serr", "Use a password with at least 8 characters.");
    if (!planCode) return showStatus("serr", "Choose an available plan before creating your account.");
    setBusy(signupButton, true, "Open my desk");
    try {
      const result = await createAccount(email, password, name, planCode, redirectUrl(), businessType);
      if (result.session && result.user) {
        await openWorkspace(result.user);
      } else {
        setBusy(signupButton, false, "Open my desk");
        byId<HTMLInputElement>("em").value = email;
        byId("v-up").classList.remove("on");
        byId("v-in").classList.add("on");
        showStatus("err", "Your account has been created. Check your email to confirm your address, then sign in here.", "success");
      }
    } catch (error) {
      showStatus("serr", error instanceof Error ? error.message : "Account creation failed. Please try again.");
      setBusy(signupButton, false, "Open my desk");
    }
  };

  magicLinkButton.onclick = async () => {
    clearStatus("err");
    const email = byId<HTMLInputElement>("em").value.trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) return showStatus("err", "Enter your email first, then request a magic link.");
    magicLinkButton.disabled = true;
    try {
      await requestMagicLink(email, redirectUrl());
      magicLinkButton.textContent = "✓ Check your inbox";
      showStatus("err", "If this email belongs to a VELLARA account, a secure sign-in link is on its way.", "success");
    } catch (error) {
      showStatus("err", error instanceof Error ? error.message : "Could not send the sign-in link.");
      magicLinkButton.disabled = false;
    }
  };

  void syncPlanCatalogue();
}
