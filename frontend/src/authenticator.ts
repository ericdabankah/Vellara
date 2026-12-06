import {
  createAccount,
  createWorkspace,
  getCurrentSession,
  loadAvailableSignupPlans,
  loadWorkspaces,
  requestMagicLink,
  requestPasswordReset,
  signInWithPassword,
  subscribeToAuthState,
  updateRecoveredPassword,
} from "./auth/auth-service";
import { isSupabaseConfigured } from "./lib/supabase";

type Plan = Awaited<ReturnType<typeof loadAvailableSignupPlans>>["plans"][number];
type Price = Awaited<ReturnType<typeof loadAvailableSignupPlans>>["prices"][number];
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const views: Record<string, HTMLElement> = {
  in: $("v-in"), plan: $("v-plan"), up: $("v-up"), forgot: $("v-forgot"), recovery: $("v-recovery"),
};
const planHost = $("plans-list");
const nextButton = $("next") as HTMLButtonElement;
let plans: Plan[] = [];
let prices: Price[] = [];
let isBusy = false;

const validEmail = (value: string) => /^\S+@\S+\.\S+$/.test(value.trim());
const redirectUrl = () => window.location.origin + "/";

function status(id: string, message: string, kind: "error" | "success" | "info" = "error") {
  const target = $(id);
  target.textContent = message;
  target.dataset.kind = kind;
  target.style.display = "block";
}
function clearStatus(id: string) {
  const target = $(id);
  target.textContent = "";
  target.style.display = "none";
  delete target.dataset.kind;
}
function busy(button: HTMLButtonElement, value: boolean, label: string) {
  isBusy = value;
  button.disabled = value;
  const text = button.querySelector("span");
  if (text) text.textContent = value ? "Please wait…" : label;
}
function show(view: string) {
  Object.entries(views).forEach(([key, element]) => element.classList.toggle("on", key === view));
  if (view === "plan" || view === "up") updatePlanKey();
  if (view === "forgot") {
    const currentEmail = ($("em") as HTMLInputElement).value.trim();
    if (currentEmail) ($("fem") as HTMLInputElement).value = currentEmail;
  }
}
function setKey(top: string, title: string, footer: string) {
  $("ks").textContent = top;
  $("kr").textContent = title;
  $("kl").textContent = footer;
}
function selectedPlan() {
  const checked = document.querySelector<HTMLInputElement>('input[name="plan"]:checked');
  return plans.find((plan) => plan.code === checked?.value) ?? null;
}
function priceFor(planId: string) {
  return prices.find((price) => price.plan_id === planId) ?? null;
}
function formatPrice(price: Price | null) {
  if (!price) return "Price unavailable";
  return new Intl.NumberFormat("en-GH", {
    style: "currency", currency: "GHS", maximumFractionDigits: 0,
  }).format(Number(price.amount_minor) / 100);
}
function updatePlanKey() {
  const plan = selectedPlan();
  if (!plan) return;
  const price = priceFor(plan.id);
  const label = formatPrice(price);
  setKey("YOUR KEY", plan.name, label + " / month");
  $("cpn").textContent = plan.name;
  $("cpp").textContent = label.replace(/^GH₵\s?/, "");
}
function renderPlans() {
  planHost.replaceChildren();
  plans.forEach((plan) => {
    const price = priceFor(plan.id);
    const label = document.createElement("label");
    label.className = "plan";
    const input = document.createElement("input");
    input.type = "radio";
    input.name = "plan";
    input.value = plan.code;
    input.checked = plan.code === "growth" || (!plans.some((item) => item.code === "growth") && plan === plans[0]);
    input.addEventListener("change", updatePlanKey);
    const card = document.createElement("div");
    card.className = "pc";
    if (plan.code === "growth") {
      const badge = document.createElement("i");
      badge.className = "badge";
      badge.textContent = "Most popular";
      card.append(badge);
    }
    const name = document.createElement("span");
    name.className = "pn";
    name.textContent = plan.name;
    const amount = document.createElement("span");
    amount.className = "pp";
    const amountStrong = document.createElement("b");
    amountStrong.textContent = formatPrice(price);
    amount.append(amountStrong, document.createTextNode("/month"));
    const description = document.createElement("span");
    description.className = "pd";
    description.textContent = plan.description || "A secure VELLARA workspace for your business";
    card.append(name, amount, description);
    label.append(input, card);
    label.addEventListener("pointermove", (event) => {
      const bounds = label.getBoundingClientRect();
      label.style.setProperty("--px", (event.clientX - bounds.left) + "px");
      label.style.setProperty("--py", (event.clientY - bounds.top) + "px");
    });
    planHost.append(label);
  });
  nextButton.disabled = plans.length === 0;
  if (plans.length) updatePlanKey();
}
async function loadPlans() {
  try {
    const result = await loadAvailableSignupPlans();
    plans = result.plans;
    prices = result.prices;
    if (!plans.length) {
      status("plans-error", "New account plans are not currently available. Please contact VELLARA support.", "info");
      nextButton.disabled = true;
      return;
    }
    renderPlans();
  } catch (error) {
    status("plans-error", error instanceof Error ? error.message : "Could not load available plans.", "error");
    nextButton.disabled = true;
  }
}
function grantAndOpen(workspaceName: string) {
  $("stage").classList.add("granted");
  $("go").classList.add("ok");
  setKey("ACCESS GRANTED", workspaceName, "Opening your desk…");
  $("gl").textContent = "Welcome in";
  $("ar").textContent = "✓";
  window.setTimeout(() => window.location.replace("/desk.html"), 850);
}
async function openWorkspace(user: { id: string; user_metadata?: Record<string, unknown> }) {
  let workspaces = await loadWorkspaces(user.id);
  if (!workspaces.length) {
    const metadata = user.user_metadata ?? {};
    const name = String(metadata.business_name ?? metadata.full_name ?? metadata.name ?? "").trim();
    const businessType = String(metadata.business_type ?? "");
    const supportedBusinessTypes = ["hotel", "real_estate", "restaurant", "retail", "beauty", "appointments", "company"];
    if (!name || !supportedBusinessTypes.includes(businessType)) {
      throw new Error("Your account is signed in, but it has no active VELLARA workspace. Ask your workspace owner for an invitation or complete account setup.");
    }
    await createWorkspace(name, businessType);
    workspaces = await loadWorkspaces(user.id);
  }
  if (!workspaces.length) throw new Error("Your account is authenticated, but no active workspace is available yet.");
  // The owner login should always open the VELLARA hospitality test desk first.
  // Workspace switching remains available inside the Desk; alphabetical ordering
  // must never make Dark Dev the accidental default on sign-in.
  const defaultWorkspace = workspaces.find((item) => item.name.trim().toLowerCase() === "vellara developer workspace")
    ?? workspaces.find((item) => item.businessType === "hotel");
  const rememberedWorkspaceId = window.localStorage.getItem("vellara.activeWorkspaceId");
  const rememberedWorkspace = workspaces.find((item) => item.id === rememberedWorkspaceId);
  // Sign-in always opens the VELLARA test workspace when it exists. The active
  // workspace preference is used only for accounts without that default.
  const workspace = defaultWorkspace ?? rememberedWorkspace ?? workspaces[0];
  window.localStorage.setItem("vellara.activeWorkspaceId", workspace.id);
  grantAndOpen(workspace.name);
}
async function handleExistingSession() {
  try {
    const session = await getCurrentSession();
    if (session?.user) await openWorkspace(session.user);
  } catch (error) {
    status("err", error instanceof Error ? error.message : "Could not open your VELLARA workspace.", "error");
  }
}

document.querySelectorAll<HTMLElement>("[data-go]").forEach((link) => {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    const destination = (link as HTMLElement).dataset.go;
    if (destination && views[destination]) show(destination);
  });
});
document.querySelectorAll<HTMLButtonElement>("[data-eye]").forEach((button) => {
  button.addEventListener("click", () => {
    const input = $(button.dataset.eye ?? "") as HTMLInputElement;
    const reveal = input.type === "password";
    input.type = reveal ? "text" : "password";
    button.textContent = reveal ? "HIDE" : "SHOW";
  });
});
$("next").addEventListener("click", () => {
  if (!selectedPlan()) return status("plans-error", "Choose an available plan to continue.", "info");
  show("up");
});
$("f").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (isBusy) return;
  clearStatus("err");
  const email = ($("em") as HTMLInputElement).value.trim();
  const password = ($("pw") as HTMLInputElement).value;
  if (!validEmail(email)) return status("err", "Enter a valid email address.");
  if (password.length < 8) return status("err", "Password needs at least 8 characters.");
  const button = $("go") as HTMLButtonElement;
  busy(button, true, "Sign in");
  try {
    const result = await signInWithPassword(email, password);
    if (!result.user) throw new Error("Supabase did not return an authenticated user.");
    await openWorkspace(result.user);
  } catch (error) {
    status("err", error instanceof Error ? error.message : "Sign-in failed. Check your details and try again.");
    busy(button, false, "Sign in");
  }
});
$("ml").addEventListener("click", async () => {
  if (isBusy) return;
  clearStatus("err");
  const email = ($("em") as HTMLInputElement).value.trim();
  if (!validEmail(email)) return status("err", "Enter your account email first, then request a magic link.");
  const button = $("ml") as HTMLButtonElement;
  button.disabled = true;
  try {
    await requestMagicLink(email, redirectUrl());
    button.textContent = "✓ Check your inbox";
    status("err", "If this email belongs to a VELLARA account, a secure sign-in link is on its way.", "success");
  } catch (error) {
    status("err", error instanceof Error ? error.message : "Could not send the sign-in link.");
    button.disabled = false;
  }
});
$("f2").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (isBusy) return;
  clearStatus("serr");
  const name = ($("sn") as HTMLInputElement).value.trim();
  const businessType = ($("sb") as HTMLSelectElement).value;
  const email = ($("se") as HTMLInputElement).value.trim();
  const password = ($("sp") as HTMLInputElement).value;
  const plan = selectedPlan();
  if (name.length < 2) return status("serr", "Enter your business name.");
  if (!["hotel", "real_estate", "restaurant", "retail", "beauty", "appointments"].includes(businessType)) return status("serr", "Choose a supported business type.");
  if (!validEmail(email)) return status("serr", "Enter a valid email address.");
  if (password.length < 8) return status("serr", "Use a password with at least 8 characters.");
  if (!plan) return status("serr", "Choose an available plan before creating your account.");
  const button = $("sgo") as HTMLButtonElement;
  busy(button, true, "Create my account");
  try {
    const result = await createAccount(email, password, name, plan.code, redirectUrl(), businessType);
    if (result.session && result.user) {
      await openWorkspace(result.user);
    } else {
      busy(button, false, "Create my account");
      status("serr", "Your account request is saved. Check your email to confirm the address, then return here and sign in. Your workspace will be created after confirmation.", "success");
      ($("em") as HTMLInputElement).value = email;
      show("in");
      status("err", "Check your inbox to confirm your VELLARA account. You can sign in here after confirming.", "success");
    }
  } catch (error) {
    status("serr", error instanceof Error ? error.message : "Account creation failed. Please try again.");
    busy(button, false, "Create my account");
  }
});
$("fforgot").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (isBusy) return;
  clearStatus("ferr");
  const email = ($("fem") as HTMLInputElement).value.trim();
  if (!validEmail(email)) return status("ferr", "Enter a valid email address.");
  const button = $("fgo") as HTMLButtonElement;
  busy(button, true, "Send reset link");
  try {
    await requestPasswordReset(email, redirectUrl());
    status("ferr", "If this email belongs to a VELLARA account, a password reset link has been sent.", "success");
  } catch (error) {
    status("ferr", error instanceof Error ? error.message : "Could not send the password reset email.");
  } finally {
    busy(button, false, "Send reset link");
  }
});
$("frecovery").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (isBusy) return;
  clearStatus("rerr");
  const password = ($("rpw") as HTMLInputElement).value;
  if (password.length < 8) return status("rerr", "Use a password with at least 8 characters.");
  const button = $("rgo") as HTMLButtonElement;
  busy(button, true, "Update password");
  try {
    await updateRecoveredPassword(password);
    const session = await getCurrentSession();
    if (!session?.user) throw new Error("Password updated. Sign in again to open your workspace.");
    status("rerr", "Password updated. Opening your desk…", "success");
    await openWorkspace(session.user);
  } catch (error) {
    status("rerr", error instanceof Error ? error.message : "Could not update your password.");
    busy(button, false, "Update password");
  }
});

if (!isSupabaseConfigured) {
  status("err", "VELLARA authentication is not configured in this deployment. Set the Supabase URL and publishable key.", "error");
  (document.querySelectorAll("form button, .magic, #next") as NodeListOf<HTMLButtonElement>).forEach((button) => button.disabled = true);
} else {
  subscribeToAuthState((event) => {
    if (event === "PASSWORD_RECOVERY") show("recovery");
  });
  const isRecovery = new URLSearchParams(window.location.hash.slice(1)).get("type") === "recovery";
  if (isRecovery) show("recovery");
  else void handleExistingSession();
  void loadPlans();
}

// Original VELLARA access-card motion, reduced-motion aware.
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const words = ["always open.", "never asleep.", "always answering.", "always yours."];
let wordIndex = 0;
if (!reduceMotion) {
  window.setInterval(() => {
    const rotating = $("rot");
    rotating.classList.add("out");
    window.setTimeout(() => {
      wordIndex = (wordIndex + 1) % words.length;
      rotating.textContent = words[wordIndex];
      rotating.classList.remove("out");
    }, 380);
  }, 2800);
  const keys = $("keys");
  const key = $("key");
  const go = $("go");
  keys.addEventListener("pointermove", (event) => {
    const bounds = keys.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    keys.style.setProperty("--mx", x + "px");
    keys.style.setProperty("--my", y + "px");
    key.style.setProperty("--ry", ((x / bounds.width - 0.5) * 18) + "deg");
    key.style.setProperty("--rx", (-(y / bounds.height - 0.5) * 14) + "deg");
  });
  keys.addEventListener("pointerleave", () => {
    key.style.setProperty("--ry", "0deg");
    key.style.setProperty("--rx", "0deg");
  });
  document.addEventListener("pointermove", (event) => {
    const ghost = $("ghost").style;
    ghost.setProperty("--gx", ((event.clientX / window.innerWidth - 0.5) * -30) + "px");
    ghost.setProperty("--gy", ((event.clientY / window.innerHeight - 0.5) * -20) + "px");
  });
  go.addEventListener("pointermove", (event) => {
    const bounds = go.getBoundingClientRect();
    go.style.transform = `translate(${(event.clientX - bounds.left - bounds.width / 2) * 0.04}px,${(event.clientY - bounds.top - bounds.height / 2) * 0.12 - 2}px)`;
  });
  go.addEventListener("pointerleave", () => go.style.transform = "");
}
