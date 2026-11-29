import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { LockKeyhole } from "lucide-react";
import { isSupabaseConfigured, supabase } from "../lib/supabase";

const DEVELOPER_TEST_EMAIL = "kquayet@gmail.com";

type Workspace = {
  id: string;
  name: string;
  businessType: string;
  role: string;
};

type RenderProps = {
  workspace: Workspace;
  workspaces: Workspace[];
  onWorkspaceChange: (workspaceId: string) => void;
  signOut: () => Promise<void>;
  refreshWorkspaceModules: () => Promise<void>;
};

type Props = {
  children: (props: RenderProps) => ReactNode;
};

type MembershipRow = {
  organization_id: string;
  role: string;
  status: string;
};

type OrganizationRow = {
  id: string;
  name: string;
  status: string;
};

type BusinessProfileRow = {
  organization_id: string;
  business_type: string;
  display_name: string;
};

type OrganizationModuleRow = {
  organization_id: string;
  module_key: string;
};

type SignupPlan = { id: string; code: string; name: string; description: string; is_available_for_purchase: boolean; display_order: number };
type SignupPrice = { id: string; plan_id: string; currency: string; billing_interval: string; amount_minor: number };

export default function AuthGate({ children }: Props) {
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const selectedWorkspaceId = useRef<string | null>(null);
  const developerProvisioning = useRef<{ userId: string; promise: Promise<void> } | null>(null);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [mode, setMode] = useState<"signin" | "plans" | "signup">("signin");
  const [signupPlans, setSignupPlans] = useState<SignupPlan[]>([]);
  const [signupPrices, setSignupPrices] = useState<SignupPrice[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState("");
  const [plansLoading, setPlansLoading] = useState(false);
  const [plansError, setPlansError] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [businessName, setBusinessName] = useState("");
  const [businessType, setBusinessType] = useState("hotel");
  const [notice, setNotice] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    if (!supabase || mode !== "plans") return;
    const client = supabase;
    let active = true;
    setPlansLoading(true);
    const loadPlans = async (showLoading: boolean) => {
      if (showLoading) setPlansLoading(true);
      setPlansError("");
      try {
        const [plansResult, pricesResult] = await Promise.all([
          client.from("subscription_plans").select("id,code,name,description,is_available_for_purchase,display_order").eq("is_listed", true).eq("is_available_for_purchase", true).order("display_order", { ascending: true }),
          client.from("subscription_prices").select("id,plan_id,currency,billing_interval,amount_minor").eq("is_active", true),
        ]);
        if (!active) return;
        if (plansResult.error || pricesResult.error) {
          setPlansError("We couldn't load current plans and pricing. Please try again.");
          if (showLoading) { setSignupPlans([]); setSignupPrices([]); }
        } else {
          const prices = (pricesResult.data ?? []) as SignupPrice[];
          const pricePlanIds = new Set(prices.map((price) => price.plan_id));
          const availablePlans = ((plansResult.data ?? []) as SignupPlan[]).filter((plan) => plan.is_available_for_purchase && pricePlanIds.has(plan.id));
          setSignupPlans(availablePlans);
          setSignupPrices(prices);
          setSelectedPlanId((selected) => availablePlans.some((plan) => plan.id === selected) ? selected : (availablePlans.find((plan) => plan.code === "growth") ?? availablePlans[0])?.id ?? "");
        }
      } catch {
        if (active) setPlansError("We couldn't load current plans and pricing. Please try again.");
      } finally {
        if (active && showLoading) setPlansLoading(false);
      }
    };
    void loadPlans(true);
    const refreshInterval = window.setInterval(() => void loadPlans(false), 60000);
    return () => { active = false; window.clearInterval(refreshInterval); };
  }, [mode]);

  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false);
      return;
    }

    let mounted = true;
    supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return;
      if (error) setErrorMessage(error.message);
      setSession(data.session);
      setAuthLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === "PASSWORD_RECOVERY") setRecoveryMode(true);
      if (event === "SIGNED_OUT") setRecoveryMode(false);
      setSession(nextSession);
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") {
        setWorkspace(null);
        setWorkspaces([]);
        selectedWorkspaceId.current = null;
      }
      setErrorMessage("");
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const loadWorkspace = useCallback(async () => {
    if (!supabase || !session?.user.id) return;
    setWorkspaceLoading(true);
    setErrorMessage("");

    const membershipResult = await supabase
      .from("organization_memberships")
      .select("organization_id, role, status")
      .eq("user_id", session.user.id)
      .eq("status", "active");

    if (membershipResult.error) {
      setErrorMessage(membershipResult.error.message);
      setWorkspaceLoading(false);
      return;
    }

    let memberships = (membershipResult.data ?? []) as MembershipRow[];
    if (
      memberships.length === 0 &&
      session.user.email?.trim().toLowerCase() === DEVELOPER_TEST_EMAIL &&
      session.user.email_confirmed_at
    ) {
      // Give the verified developer account one real, empty tenant so it can
      // enter the live Owner Desk without routing through the prototype.
      let provisioning = developerProvisioning.current;
      if (!provisioning || provisioning.userId !== session.user.id) {
        const promise = (async () => {
          const { error } = await supabase.rpc("create_organization", {
            p_name: "VELLARA Developer Workspace",
            p_business_type: "hotel",
            p_timezone: "Africa/Accra",
            p_currency: "GHS",
          });
          if (error) throw new Error(error.message);
        })();
        provisioning = { userId: session.user.id, promise };
        developerProvisioning.current = provisioning;
      }
      try {
        await provisioning.promise;
      } catch (error) {
        if (developerProvisioning.current?.userId === session.user.id) developerProvisioning.current = null;
        setErrorMessage(error instanceof Error ? error.message : "We couldn't prepare your developer workspace.");
        setWorkspaceLoading(false);
        return;
      }
      const refreshedMemberships = await supabase
        .from("organization_memberships")
        .select("organization_id, role, status")
        .eq("user_id", session.user.id)
        .eq("status", "active");
      if (refreshedMemberships.error) {
        setErrorMessage(refreshedMemberships.error.message);
        setWorkspaceLoading(false);
        return;
      }
      memberships = (refreshedMemberships.data ?? []) as MembershipRow[];
    }
    if (memberships.length === 0) {
      setWorkspace(null);
      setWorkspaceLoading(false);
      return;
    }

    const organizationIds = memberships.map((membership) => membership.organization_id);
    const organizationResult = await supabase
      .from("organizations")
      .select("id, name, status")
      .in("id", organizationIds)
      .eq("status", "active");

    if (organizationResult.error) {
      setErrorMessage(organizationResult.error.message);
      setWorkspaceLoading(false);
      return;
    }

    const organizations = (organizationResult.data ?? []) as OrganizationRow[];
    if (organizations.length === 0) {
      setWorkspaces([]);
      setWorkspace(null);
      selectedWorkspaceId.current = null;
      setWorkspaceLoading(false);
      return;
    }

    // Load the legacy profile and current module state together. The module
    // query may fail before the property migrations are deployed; that one
    // failure is intentionally non-blocking and falls back to the profile.
    const [businessResult, moduleResult] = await Promise.all([
      supabase
        .from("business_profiles")
        .select("organization_id, business_type, display_name")
        .in("organization_id", organizations.map((organization) => organization.id)),
      supabase
        .from("organization_modules")
        .select("organization_id, module_key")
        .in("organization_id", organizations.map((organization) => organization.id))
        .eq("is_enabled", true),
    ]);

    if (businessResult.error) {
      setErrorMessage(businessResult.error.message);
      setWorkspaceLoading(false);
      return;
    }

    // The legacy business_type field is a signup descriptor, not the source of
    // truth for enabled verticals. Fall back only while the module table is not
    // available (for example, before the property migrations are deployed).

    const modulesByOrganization = new Map<string, string[]>();
    if (!moduleResult.error) {
      for (const module of (moduleResult.data ?? []) as OrganizationModuleRow[]) {
        const current = modulesByOrganization.get(module.organization_id) ?? [];
        current.push(module.module_key);
        modulesByOrganization.set(module.organization_id, current);
      }
    }

    const businessByOrganization = new Map(
      ((businessResult.data ?? []) as BusinessProfileRow[]).map((business) => [business.organization_id, business]),
    );
    const membershipByOrganization = new Map(memberships.map((membership) => [membership.organization_id, membership]));
    const availableWorkspaces = organizations
      .map((organization) => {
        const business = businessByOrganization.get(organization.id);
        const membership = membershipByOrganization.get(organization.id);
        return {
          id: organization.id,
          name: business?.display_name || organization.name,
          businessType: moduleResult.error
            ? business?.business_type || "workspace"
            : (modulesByOrganization.get(organization.id) ?? [])
                .map((moduleKey) => moduleKey === "hospitality" ? "Hospitality" : moduleKey === "real_estate" ? "Real estate" : moduleKey)
                .join(" + ") || "No modules enabled",
          role: membership?.role || "member",
        };
      })
      .sort((left, right) => left.name.localeCompare(right.name));

    setWorkspaces(availableWorkspaces);
    const selectedWorkspace = availableWorkspaces.find((item) => item.id === selectedWorkspaceId.current)
      ?? availableWorkspaces[0];
    selectedWorkspaceId.current = selectedWorkspace.id;
    setWorkspace(selectedWorkspace);
    setWorkspaceLoading(false);
  }, [session?.user.id]);

  useEffect(() => {
    if (!session) {
      setWorkspace(null);
      setWorkspaces([]);
      setWorkspaceLoading(false);
      return;
    }
    void loadWorkspace();
  }, [session, loadWorkspace]);

  const refreshWorkspaceModules = useCallback(async () => {
    if (!supabase || workspaces.length === 0) return;
    const result = await supabase
      .from("organization_modules")
      .select("organization_id, module_key")
      .in("organization_id", workspaces.map((item) => item.id))
      .eq("is_enabled", true);
    if (result.error) return;

    const modulesByOrganization = new Map<string, string[]>();
    for (const module of (result.data ?? []) as OrganizationModuleRow[]) {
      const current = modulesByOrganization.get(module.organization_id) ?? [];
      current.push(module.module_key);
      modulesByOrganization.set(module.organization_id, current);
    }
    const updatedWorkspaces = workspaces.map((item) => ({
      ...item,
      businessType: (modulesByOrganization.get(item.id) ?? [])
        .map((moduleKey) => moduleKey === "hospitality" ? "Hospitality" : moduleKey === "real_estate" ? "Real estate" : moduleKey)
        .join(" + ") || "No modules enabled",
    }));
    setWorkspaces(updatedWorkspaces);
    const selected = updatedWorkspaces.find((item) => item.id === selectedWorkspaceId.current);
    if (selected) setWorkspace(selected);
  }, [workspaces]);

  function handleWorkspaceChange(workspaceId: string) {
    const nextWorkspace = workspaces.find((item) => item.id === workspaceId);
    if (!nextWorkspace) return;
    selectedWorkspaceId.current = nextWorkspace.id;
    setWorkspace(nextWorkspace);
  }

  async function handleAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    setSubmitting(true);
    setNotice("");
    setErrorMessage("");
    if (mode === "signup" && fullName.trim()) setBusinessName((current) => current || fullName.trim());

    const result = mode === "signup"
      ? await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { full_name: fullName.trim(), selected_plan_code: signupPlans.find((plan) => plan.id === selectedPlanId)?.code ?? null },
            // Return the owner to this deployed Owner Desk after email confirmation.
            emailRedirectTo: window.location.origin,
          },
        })
      : await supabase.auth.signInWithPassword({ email: email.trim(), password });

    if (result.error) {
      setErrorMessage(result.error.message);
    } else if (mode === "signup" && !result.data.session) {
      setNotice(email.trim().toLowerCase() === DEVELOPER_TEST_EMAIL
        ? "Developer account created. Confirm your email and sign in. Your empty VELLARA developer workspace will be prepared automatically."
        : "Your account has been created. Check your email to confirm your address, then sign in.");
    } else {
      setNotice(mode === "signup" ? "Account created. Let's set up your property." : "Signed in successfully.");
      if (result.data.session) setSession(result.data.session);
    }
    setSubmitting(false);
  }


  async function requestMagicLink() {
    if (!supabase) return;
    if (!email.trim()) {
      setErrorMessage("Enter your email address first.");
      setNotice("");
      return;
    }
    setSubmitting(true);
    setErrorMessage("");
    setNotice("");
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: {
        emailRedirectTo: window.location.origin,
        shouldCreateUser: false,
      },
    });
    if (error) setErrorMessage(error.message);
    else setNotice("If that address belongs to an account, a secure sign-in link is on its way.");
    setSubmitting(false);
  }

  async function requestPasswordReset() {
    if (!supabase) return;
    if (!email.trim()) {
      setErrorMessage("Enter your email address first.");
      return;
    }
    setSubmitting(true);
    setErrorMessage("");
    setNotice("");
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: window.location.origin,
    });
    if (error) setErrorMessage(error.message);
    else setNotice("If an account exists for that address, a password reset link has been sent.");
    setSubmitting(false);
  }

  async function updateRecoveredPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    if (password.length < 8 || password !== confirmPassword) {
      setErrorMessage(password.length < 8 ? "Use at least 8 characters." : "Your passwords do not match.");
      return;
    }
    setSubmitting(true);
    setErrorMessage("");
    const { error } = await supabase.auth.updateUser({ password });
    if (error) setErrorMessage(error.message);
    else {
      setRecoveryMode(false);
      setPassword("");
      setConfirmPassword("");
      setNotice("Your password has been updated. You can continue to your workspace.");
    }
    setSubmitting(false);
  }

  async function createWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    setSubmitting(true);
    setErrorMessage("");
    const { data, error } = await supabase.rpc("create_organization", {
      p_name: businessName.trim(),
      p_business_type: businessType,
      p_timezone: "Africa/Accra",
      p_currency: "GHS",
    });

    if (error) {
      setErrorMessage(error.message);
    } else if (!data) {
      setErrorMessage("The workspace could not be created. Please try again.");
    } else {
      await loadWorkspace();
    }
    setSubmitting(false);
  }

  async function signOut() {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) setErrorMessage(error.message);
  }

  if (!isSupabaseConfigured || !supabase) {
    return (
      <div className="auth-screen">
        <section className="auth-card">
          <div className="auth-brand"><b>V</b><span>VELLARA<small>OWNER DESK</small></span></div>
          <h1>Connect your workspace</h1>
          <p>Add the Supabase project URL and publishable key to <code>frontend/.env.local</code> to enable secure sign-in.</p>
          <small className="auth-footnote">No service-role key belongs in the browser.</small>
        </section>
      </div>
    );
  }

  if (authLoading || (session && workspaceLoading)) {
    return <div className="auth-screen"><div className="auth-loading"><span />Preparing your secure workspace…</div></div>;
  }

  if (session && recoveryMode) {
    return (
      <div className="auth-screen">
        <section className="auth-card">
          <div className="auth-brand"><b>V</b><span>VELLARA<small>OWNER DESK</small></span></div>
          <div className="auth-eyebrow">ACCOUNT SECURITY</div>
          <h1>Choose a new password.</h1>
          <p>Set a new password for your VELLARA owner account.</p>
          <form onSubmit={updateRecoveredPassword} className="auth-form">
            <label><span>New password</span><div><LockKeyhole/><input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" minLength={8} required placeholder="At least 8 characters" /></div></label>
            <label><span>Confirm new password</span><div><LockKeyhole/><input type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" minLength={8} required placeholder="Repeat your password" /></div></label>
            {errorMessage && <div className="auth-error" role="alert">{errorMessage}</div>}
            {notice && <div className="auth-notice" role="status">{notice}</div>}
            <button className="auth-submit" disabled={submitting}>{submitting ? "Updating…" : "Update password"}</button>
          </form>
        </section>
      </div>
    );
  }

  if (!session) {
    const developerSignup = email.trim().toLowerCase() === DEVELOPER_TEST_EMAIL;
    const selectedPlan = signupPlans.find((plan) => plan.id === selectedPlanId);
    const selectedPrice = signupPrices.find((price) => price.plan_id === selectedPlanId && price.billing_interval === "month")
      ?? signupPrices.find((price) => price.plan_id === selectedPlanId);
    const currencyLabel = (currency: string, amountMinor: number) => new Intl.NumberFormat("en-GH", { style: "currency", currency, maximumFractionDigits: 0, minimumFractionDigits: 0 }).format(amountMinor / 100);
    const billingLabel = (interval: string) => interval === "year" || interval === "yearly" || interval === "annual" ? "year" : interval === "week" ? "week" : interval === "day" ? "day" : "month";
    return (
      <div className={mode === "signin" ? "vellara-key-screen" : "vellara-auth-screen"}>
        <section className={mode === "signin" ? "vellara-key-shell" : "vellara-auth-shell"}>
          {mode !== "signin" && <aside className="vellara-auth-brand-panel">
            <div className="vellara-auth-brand"><span>V</span><b>VELLARA</b></div>
            <div className="vellara-auth-brand-copy">
              <span className="vellara-auth-kicker">THE OWNER DESK</span>
              <h2>Every guest conversation.<br/><em>One clear desk.</em></h2>
              <p>Bring your property operations, guest enquiries and receptionist activity into one calm workspace.</p>
            </div>
            <div className="vellara-auth-feature-list">
              <div><span>01</span><b>Guest operations</b><small>Bookings, rooms and guest records</small></div>
              <div><span>02</span><b>AI reception</b><small>Voice and messaging connections</small></div>
              <div><span>03</span><b>Workspace control</b><small>One secure view of your business</small></div>
            </div>
            <div className="vellara-auth-brand-footer"><i/> SECURE WORKSPACE ACCESS <span>·</span> VELLARA</div>
          </aside>}
          <main className={mode === "signin" ? "vellara-key-content" : "vellara-auth-form-panel"}>
            {mode === "signin" && <>
              <section className="vellara-key-visual">
                <div className="vellara-key-logo"><i>V</i><span>VELLARA</span></div>
                <h2>Your door is <em>always</em> open.</h2>
                <div className="vellara-key-card-stage" aria-hidden="true">
                  <div className="vellara-key-card">
                    <div className="vellara-key-card-top"><span>OWNER DESK</span><span>№ 0001</span></div>
                    <div className="vellara-key-room"><small>ACCESS</small>Suite 204</div>
                    <div className="vellara-key-card-bottom"><span className="vellara-key-ping"/>Vellara is on the line</div>
                  </div>
                </div>
                <div className="vellara-key-live"><span className="vellara-key-ping"/><span><b>12 guests</b> answered while you were away</span></div>
              </section>
              <main className="vellara-key-form-panel">
                <h1 className="vellara-key-heading">Welcome <em>back.</em></h1>
                <p className="vellara-key-subtitle">Sign in to your Owner Desk and pick up where your front desk left off.</p>
                <form onSubmit={handleAuth} className="vellara-key-form" noValidate>
                  <div className="vellara-key-field">
                    <input id="vellara-login-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" placeholder=" " required aria-label="Email address"/>
                    <label htmlFor="vellara-login-email">Email address</label>
                  </div>
                  <div className="vellara-key-field">
                    <input id="vellara-login-password" type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" minLength={8} placeholder=" " required aria-label="Password"/>
                    <label htmlFor="vellara-login-password">Password</label>
                    <button className="vellara-key-eye" type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? "HIDE" : "SHOW"}</button>
                  </div>
                  {errorMessage && <div className="vellara-key-error" role="alert">{errorMessage}</div>}
                  {notice && <div className="vellara-key-notice" role="status" aria-live="polite">{notice}</div>}
                  <button className="vellara-key-submit" type="submit" disabled={submitting}><span>{submitting ? "Opening your desk…" : "Sign in"}</span><span className="vellara-key-submit-arrow">→</span></button>
                </form>
                <button className="vellara-key-magic" type="button" onClick={() => void requestMagicLink()} disabled={submitting}>✉ Email me a magic link instead</button>
                <div className="vellara-key-links">
                  <button type="button" onClick={() => void requestPasswordReset()} disabled={submitting}>Forgot password?</button>
                  <span>New here? <button type="button" onClick={() => { setMode(developerSignup ? "signup" : "plans"); setErrorMessage(""); setNotice(""); }}>Create an account</button></span>
                </div>
                <p className="vellara-key-security">🔒 Secure access powered by Supabase</p>
              </main>
            </>}
            {mode === "plans" && <>
              <div className="vellara-auth-heading"><span className="vellara-auth-kicker">ACCOUNT SETUP · STEP 1 OF 2</span><h1>Choose your plan.</h1><p>Choose the capacity that fits your operation. You can review plan details before creating your account.</p></div>
              {plansLoading ? <div className="vellara-auth-loading">Loading current plans and prices…</div> : plansError ? <div className="vellara-auth-error" role="alert">{plansError}<button type="button" onClick={() => { setMode("signin"); window.setTimeout(() => setMode("plans"), 0); }}>Try again</button></div> : signupPlans.length ? <div className="vellara-auth-plan-grid" role="radiogroup" aria-label="Choose a subscription plan">
                {signupPlans.map((plan) => {
                  const price = signupPrices.find((item) => item.plan_id === plan.id && item.billing_interval === "month") ?? signupPrices.find((item) => item.plan_id === plan.id);
                  return <label key={plan.id} className={selectedPlanId === plan.id ? "vellara-auth-plan selected" : "vellara-auth-plan"}>
                    <input type="radio" name="vellara-plan" value={plan.id} checked={selectedPlanId === plan.id} onChange={() => setSelectedPlanId(plan.id)}/>
                    <span><b>{plan.name}</b>{plan.code === "growth" && <small>POPULAR</small>}</span>
                    <strong>{price ? currencyLabel(price.currency, price.amount_minor) + " / " + billingLabel(price.billing_interval) : "Pricing not configured"}</strong>
                    <p>{plan.description}</p>
                  </label>;
                })}
              </div> : <div className="vellara-auth-notice">Current plans and prices are not published yet. You can create your account and select a plan later.</div>}
              <button className="vellara-auth-submit" type="button" disabled={plansLoading || Boolean(plansError)} onClick={() => { setMode("signup"); setErrorMessage(""); setNotice(""); }}>Continue to account details <span>→</span></button>
              <div className="vellara-auth-switch">Already have an account? <button type="button" onClick={() => setMode("signin")}>Sign in</button></div>
            </>}
            {mode === "signup" && <>
              <div className="vellara-auth-heading"><span className="vellara-auth-kicker">{developerSignup ? "DEVELOPER ACCOUNT" : "ACCOUNT SETUP · STEP 2 OF 2"}</span><h1>{developerSignup ? "Create your account." : "Open your desk."}</h1><p>{developerSignup ? "Create and verify your developer account to enter the real VELLARA workspace." : "Create your owner account. You can configure your workspace after email verification."}</p></div>
              {!developerSignup && <div className="vellara-auth-selected-plan"><span><b>{selectedPlan?.name ?? "Choose a plan later"}</b>{selectedPrice ? " · " + currencyLabel(selectedPrice.currency, selectedPrice.amount_minor) + "/" + billingLabel(selectedPrice.billing_interval) : " · Pricing to be confirmed"}</span><button type="button" onClick={() => setMode("plans")}>Change</button></div>}
              <form onSubmit={handleAuth} className="vellara-auth-form">
                <label className="vellara-auth-field"><span>Full name or business name</span><input value={fullName} onChange={(event) => setFullName(event.target.value)} autoComplete="name" required placeholder="Your name or business"/></label>
                <label className="vellara-auth-field"><span>Email address</span><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required placeholder="you@business.com"/></label>
                <label className="vellara-auth-field"><span>Password</span><div className="vellara-auth-password"><input type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" minLength={8} required placeholder="At least 8 characters"/><button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? "HIDE" : "SHOW"}</button></div></label>
                {errorMessage && <div className="vellara-auth-error" role="alert">{errorMessage}</div>}
                {notice && <div className="vellara-auth-notice" role="status" aria-live="polite">{notice}</div>}
                <button className="vellara-auth-submit" type="submit" disabled={submitting}>{submitting ? "Creating account…" : "Create VELLARA account"}<span>→</span></button>
              </form>
              <div className="vellara-auth-switch">Already have an account? <button type="button" onClick={() => setMode("signin")}>Sign in</button></div>
            </>}
          </main>
        </section>
      </div>
    );
  }

  if (!workspace) {
    return (
      <div className="vellara-auth-screen">
        <section className="vellara-auth-shell">
          <aside className="vellara-auth-brand-panel">
            <div className="vellara-auth-brand"><span>V</span><b>VELLARA</b></div>
            <div className="vellara-auth-brand-copy">
              <span className="vellara-auth-kicker">ONE BUSINESS · ONE DESK</span>
              <h2>Set up your<br/><em>workspace.</em></h2>
              <p>Give your VELLARA workspace a name and choose its starting profile. You can configure properties and services as you go.</p>
            </div>
            <div className="vellara-auth-brand-footer"><i/> SECURE WORKSPACE ACCESS <span>·</span> VELLARA</div>
          </aside>
          <main className="vellara-auth-form-panel">
            <div className="vellara-auth-heading"><span className="vellara-auth-kicker">WORKSPACE SETUP</span><h1>Let's get started.</h1><p>Your workspace is private to your business. You can add more locations and operating modules later.</p></div>
            <form onSubmit={createWorkspace} className="vellara-auth-form">
              <label className="vellara-auth-field"><span>Business name</span><input value={businessName} onChange={(event) => setBusinessName(event.target.value)} required minLength={2} maxLength={120} placeholder="e.g. The Garden Hotel"/></label>
              <label className="vellara-auth-field"><span>Starting business type</span><select value={businessType} onChange={(event) => setBusinessType(event.target.value)}><option value="hotel">Hotel / hospitality</option><option value="real_estate">Real estate</option><option value="other">Other</option></select></label>
              {errorMessage && <div className="vellara-auth-error" role="alert">{errorMessage}</div>}
              <button className="vellara-auth-submit" disabled={submitting}>{submitting ? "Creating workspace…" : "Create workspace"}<span>→</span></button>
            </form>
            <div className="vellara-auth-switch"><button type="button" onClick={() => void signOut()}>Sign out</button></div>
          </main>
        </section>
      </div>
    );
  }

  return <>{children({ workspace, workspaces, onWorkspaceChange: handleWorkspaceChange, signOut, refreshWorkspaceModules })}</>;
}
