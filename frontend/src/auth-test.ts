import { supabase } from "./lib/supabase";

const form = document.querySelector<HTMLFormElement>("#auth-form");
const emailInput = document.querySelector<HTMLInputElement>("#email");
const passwordInput = document.querySelector<HTMLInputElement>("#password");
const submitButton = document.querySelector<HTMLButtonElement>("#submit");
const statusPanel = document.querySelector<HTMLElement>("#status");
const signOutButton = document.querySelector<HTMLButtonElement>("#sign-out");
const deskLink = document.querySelector<HTMLAnchorElement>("#desk-link");

function showStatus(message: string, kind: "info" | "success" | "error" = "info") {
  if (!statusPanel) return;
  statusPanel.textContent = message;
  statusPanel.dataset.kind = kind;
  statusPanel.hidden = false;
}

function setBusy(busy: boolean) {
  if (submitButton) {
    submitButton.disabled = busy;
    submitButton.textContent = busy ? "Checking…" : "Sign in to test workspace";
  }
}

async function inspectSession() {
  if (!supabase) {
    showStatus("Supabase is not configured in this preview build. Check the VITE_SUPABASE_URL and publishable key environment variables.", "error");
    return;
  }

  const { data, error } = await supabase.auth.getSession();
  if (error) {
    showStatus("Could not read the browser session: " + error.message, "error");
    return;
  }

  if (!data.session?.user) {
    if (signOutButton) signOutButton.hidden = true;
    showStatus("No browser session is active. Sign in with the existing VELLARA owner account to test the connection.", "info");
    return;
  }

  if (signOutButton) signOutButton.hidden = false;
  const user = data.session.user;
  const membership = await supabase.from("organization_memberships")
    .select("organization_id, role, status")
    .eq("user_id", user.id)
    .eq("status", "active");

  if (membership.error) {
    showStatus("Authentication succeeded, but the membership query was blocked: " + membership.error.message, "error");
    return;
  }

  const orgIds = (membership.data || []).map((row) => row.organization_id);
  if (!orgIds.length) {
    showStatus("Authentication succeeded for this account, but it has no active VELLARA workspace membership.", "error");
    return;
  }

  const organizations = await supabase.from("organizations")
    .select("id, name, status")
    .in("id", orgIds)
    .eq("status", "active");

  if (organizations.error) {
    showStatus("Authentication succeeded, but reading the workspace was blocked: " + organizations.error.message, "error");
    return;
  }

  const organization = organizations.data?.[0];
  if (!organization) {
    showStatus("Authentication succeeded, but no active organization was visible to this account.", "error");
    return;
  }

  const business = await supabase.from("business_profiles")
    .select("display_name")
    .eq("organization_id", organization.id)
    .maybeSingle();

  if (business.error) {
    showStatus("Authentication and organization access succeeded, but the business profile query failed: " + business.error.message, "error");
    return;
  }

  showStatus(
    "SUCCESS: Browser session is active. Owner membership is visible. Workspace: " +
    organization.name +
    ". Business profile: " +
    (business.data?.display_name || "not set") +
    ". You can now open the desk in this same browser.",
    "success"
  );
}

if (form && emailInput && passwordInput) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!supabase) {
      showStatus("Supabase is not configured in this preview build.", "error");
      return;
    }

    const email = emailInput.value.trim();
    const password = passwordInput.value;
    if (!email || !password) {
      showStatus("Enter the owner account email and password.", "error");
      return;
    }

    setBusy(true);
    showStatus("Authenticating with Supabase…");
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        showStatus("Sign-in failed: " + error.message, "error");
        return;
      }
      passwordInput.value = "";
      await inspectSession();
    } catch (error) {
      showStatus("Sign-in could not complete. " + (error instanceof Error ? error.message : "Unknown error."), "error");
    } finally {
      setBusy(false);
    }
  });
}

signOutButton?.addEventListener("click", async () => {
  if (!supabase) return;
  signOutButton.disabled = true;
  const { error } = await supabase.auth.signOut();
  signOutButton.disabled = false;
  if (error) {
    showStatus("Sign-out failed: " + error.message, "error");
    return;
  }
  showStatus("Signed out. The desk will return to its signed-out empty state.", "info");
  if (signOutButton) signOutButton.hidden = true;
});

void inspectSession();
