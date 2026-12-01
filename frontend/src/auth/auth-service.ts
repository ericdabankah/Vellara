import type { Session } from "@supabase/supabase-js";
import { isSupabaseConfigured, supabase } from "../lib/supabase";

export type Workspace = {
  id: string;
  name: string;
  businessType: string;
  role: string;
};

export type SignupPlan = {
  id: string;
  code: string;
  name: string;
  description: string;
  is_available_for_purchase: boolean;
  display_order: number;
};

export type SignupPrice = {
  id: string;
  plan_id: string;
  currency: string;
  billing_interval: string;
  amount_minor: number;
};

type MembershipRow = { organization_id: string; role: string; status: string };
type OrganizationRow = { id: string; name: string; status: string };
type BusinessProfileRow = { organization_id: string; business_type: string; display_name: string };
type OrganizationModuleRow = { organization_id: string; module_key: string };

function client() {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error("VELLARA authentication is not configured. Set the Supabase URL and publishable key.");
  }
  return supabase;
}

export async function getCurrentSession(): Promise<Session | null> {
  const { data, error } = await client().auth.getSession();
  if (error) throw error;
  return data.session;
}

export function subscribeToAuthState(
  callback: (event: string, session: Session | null) => void,
): () => void {
  const { data } = client().auth.onAuthStateChange((event, session) => callback(event, session));
  return () => data.subscription.unsubscribe();
}

export async function signInWithPassword(email: string, password: string) {
  const { data, error } = await client().auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) throw error;
  return data;
}

export async function createAccount(
  email: string,
  password: string,
  fullName: string,
  selectedPlanCode?: string | null,
  emailRedirectTo?: string,
  businessType?: string,
) {
  const options = {
    data: {
      full_name: fullName.trim(),
      selected_plan_code: selectedPlanCode ?? null,
      business_type: businessType ?? null,
    },
    ...(emailRedirectTo ? { emailRedirectTo } : {}),
  };
  const { data, error } = await client().auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options,
  });
  if (error) throw error;
  return data;
}

export async function requestMagicLink(email: string, emailRedirectTo?: string) {
  const { error } = await client().auth.signInWithOtp({
    email: email.trim().toLowerCase(),
    options: {
      shouldCreateUser: false,
      ...(emailRedirectTo ? { emailRedirectTo } : {}),
    },
  });
  if (error) throw error;
}

export async function requestPasswordReset(email: string, redirectTo?: string) {
  const { error } = await client().auth.resetPasswordForEmail(
    email.trim().toLowerCase(),
    redirectTo ? { redirectTo } : undefined,
  );
  if (error) throw error;
}

export async function updateRecoveredPassword(password: string) {
  if (password.length < 8) throw new Error("Use at least 8 characters.");
  const { data, error } = await client().auth.updateUser({ password });
  if (error) throw error;
  return data;
}

export async function signOut() {
  const { error } = await client().auth.signOut();
  if (error) throw error;
}

export async function loadAvailableSignupPlans(): Promise<{
  plans: SignupPlan[];
  prices: SignupPrice[];
}> {
  const db = client();
  const [plansResult, pricesResult] = await Promise.all([
    db.from("subscription_plans")
      .select("id,code,name,description,is_available_for_purchase,display_order")
      .eq("is_listed", true)
      .eq("is_available_for_purchase", true)
      .order("display_order", { ascending: true }),
    db.from("subscription_prices").select("id,plan_id,currency,billing_interval,amount_minor")
      .eq("is_active", true)
      .eq("currency", "GHS")
      .eq("billing_interval", "monthly"),
  ]);
  if (plansResult.error) throw plansResult.error;
  if (pricesResult.error) throw pricesResult.error;

  const prices = (pricesResult.data ?? []) as SignupPrice[];
  const pricedPlanIds = new Set(prices.map((price) => price.plan_id));
  const plans = ((plansResult.data ?? []) as SignupPlan[])
    .filter((plan) => plan.is_available_for_purchase && pricedPlanIds.has(plan.id));
  return { plans, prices };
}

export async function loadWorkspaces(userId: string): Promise<Workspace[]> {
  const db = client();
  const membershipResult = await db.from("organization_memberships")
    .select("organization_id,role,status")
    .eq("user_id", userId)
    .eq("status", "active");
  if (membershipResult.error) throw membershipResult.error;

  const memberships = (membershipResult.data ?? []) as MembershipRow[];
  if (memberships.length === 0) return [];

  const organizationIds = memberships.map((membership) => membership.organization_id);
  const organizationResult = await db.from("organizations")
    .select("id,name,status")
    .in("id", organizationIds)
    .eq("status", "active");
  if (organizationResult.error) throw organizationResult.error;

  const organizations = (organizationResult.data ?? []) as OrganizationRow[];
  if (organizations.length === 0) return [];

  const activeIds = organizations.map((organization) => organization.id);
  const [businessResult, moduleResult] = await Promise.all([
    db.from("business_profiles")
      .select("organization_id,business_type,display_name")
      .in("organization_id", activeIds),
    db.from("organization_modules")
      .select("organization_id,module_key")
      .in("organization_id", activeIds)
      .eq("is_enabled", true),
  ]);
  if (businessResult.error) throw businessResult.error;

  const modulesByOrganization = new Map<string, string[]>();
  if (!moduleResult.error) {
    for (const module of (moduleResult.data ?? []) as OrganizationModuleRow[]) {
      const current = modulesByOrganization.get(module.organization_id) ?? [];
      current.push(module.module_key);
      modulesByOrganization.set(module.organization_id, current);
    }
  }

  const businessByOrganization = new Map(
    ((businessResult.data ?? []) as BusinessProfileRow[])
      .map((business) => [business.organization_id, business]),
  );
  const membershipByOrganization = new Map(
    memberships.map((membership) => [membership.organization_id, membership]),
  );

  return organizations.map((organization) => {
    const business = businessByOrganization.get(organization.id);
    const membership = membershipByOrganization.get(organization.id);
    const moduleNames = (modulesByOrganization.get(organization.id) ?? [])
      .map((key) => key === "hospitality" ? "Hospitality" : key === "real_estate" ? "Real estate" : key);
    return {
      id: organization.id,
      name: business?.display_name || organization.name,
      businessType: moduleResult.error
        ? business?.business_type || "workspace"
        : moduleNames.join(" + ") || "No modules enabled",
      role: membership?.role || "member",
    };
  }).sort((left, right) => left.name.localeCompare(right.name));
}

export async function refreshWorkspaceModules(workspaces: Workspace[]): Promise<Workspace[]> {
  if (workspaces.length === 0) return [];
  const result = await client().from("organization_modules")
    .select("organization_id,module_key")
    .in("organization_id", workspaces.map((workspace) => workspace.id))
    .eq("is_enabled", true);
  if (result.error) throw result.error;

  const modulesByOrganization = new Map<string, string[]>();
  for (const module of (result.data ?? []) as OrganizationModuleRow[]) {
    const current = modulesByOrganization.get(module.organization_id) ?? [];
    current.push(module.module_key);
    modulesByOrganization.set(module.organization_id, current);
  }

  return workspaces.map((workspace) => ({
    ...workspace,
    businessType: (modulesByOrganization.get(workspace.id) ?? [])
      .map((key) => key === "hospitality" ? "Hospitality" : key === "real_estate" ? "Real estate" : key)
      .join(" + ") || "No modules enabled",
  }));
}

export async function createWorkspace(
  name: string,
  businessType: string,
  timezone = "Africa/Accra",
  currency = "GHS",
) {
  const { data, error } = await client().rpc("create_organization", {
    p_name: name.trim(),
    p_business_type: businessType,
    p_timezone: timezone,
    p_currency: currency,
  });
  if (error) throw error;
  if (!data) throw new Error("The workspace could not be created.");
  return data;
}

export function selectWorkspace(workspaces: Workspace[], workspaceId: string): Workspace | null {
  return workspaces.find((workspace) => workspace.id === workspaceId) ?? null;
}
