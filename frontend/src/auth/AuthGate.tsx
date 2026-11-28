import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, FormEvent, ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { Building2, LockKeyhole } from "lucide-react";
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
  const [headlineIndex, setHeadlineIndex] = useState(0);
  const [guestCount, setGuestCount] = useState(0);
  const [accessGranted, setAccessGranted] = useState(false);
  const [pointerGlow, setPointerGlow] = useState({ x: 70, y: 20 });
  const [cardTilt, setCardTilt] = useState({ x: 0, y: 0 });
  const [ghostOffset, setGhostOffset] = useState({ x: 0, y: 0 });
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
    const interval = window.setInterval(() => setHeadlineIndex((value) => (value + 1) % 4), 2800);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    let count = 0;
    let steadyInterval: number | undefined;
    const introInterval = window.setInterval(() => {
      count += 1;
      setGuestCount(count);
      if (count >= 12) {
        window.clearInterval(introInterval);
        steadyInterval = window.setInterval(() => setGuestCount((value) => value + 1), 6500);
      }
    }, 120);
    return () => {
      window.clearInterval(introInterval);
      if (steadyInterval) window.clearInterval(steadyInterval);
    };
  }, []);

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
            p_business_type: "other",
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

  function celebrateAccess() {
    setAccessGranted(true);
    window.setTimeout(() => setAccessGranted(false), 1800);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const colors = ["#E8582C", "#F3E9DC", "#ffffff"];
    for (let index = 0; index < 36; index += 1) {
      const particle = document.createElement("i");
      const angle = Math.random() * Math.PI * 2;
      const distance = 90 + Math.random() * 190;
      particle.className = "auth-confetti";
      particle.style.left = "50%";
      particle.style.top = "50%";
      particle.style.background = colors[index % colors.length];
      particle.style.setProperty("--confetti-x", Math.cos(angle) * distance + "px");
      particle.style.setProperty("--confetti-y", Math.sin(angle) * distance - 50 + "px");
      particle.style.setProperty("--confetti-r", Math.random() * 720 - 360 + "deg");
      document.body.appendChild(particle);
      window.setTimeout(() => particle.remove(), 1500);
    }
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
      celebrateAccess();
      setNotice(email.trim().toLowerCase() === DEVELOPER_TEST_EMAIL
        ? "Developer account created. Confirm your email, sign in, and create its VELLARA workspace. No paid plan is required for this setup."
        : "Your account has been created. Check your email to confirm your address, then sign in.");
    } else {
      setNotice(mode === "signup" ? "Account created. Let's set up your property." : "Signed in successfully.");
      celebrateAccess();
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
          <a className="auth-preview-link" href="/preview">Preview the Owner Desk without signing in</a>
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
      <div className="auth-screen auth-screen-branded auth-keycard-experience" onPointerMove={(event) => {
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        setGhostOffset({ x: (event.clientX / window.innerWidth - 0.5) * -30, y: (event.clientY / window.innerHeight - 0.5) * -20 });
      }}>
        <div className="auth-noise" aria-hidden="true" />
        <div className="auth-ghost" aria-hidden="true" style={{ transform: "translate(calc(-50% + " + ghostOffset.x + "px), calc(-50% + " + ghostOffset.y + "px))" }}>VELLARA</div>
        <div className="auth-orb auth-orb-one" aria-hidden="true" />
        <div className="auth-orb auth-orb-two" aria-hidden="true" />
        <section className="auth-shell auth-key-shell">
          <aside className="auth-visual-panel auth-key-visual" onPointerMove={(event) => {
            if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
            const bounds = event.currentTarget.getBoundingClientRect();
            const x = event.clientX - bounds.left;
            const y = event.clientY - bounds.top;
            setPointerGlow({ x: x / bounds.width * 100, y: y / bounds.height * 100 });
            setCardTilt({ y: (x / bounds.width - 0.5) * 18, x: -(y / bounds.height - 0.5) * 14 });
          }} onPointerLeave={() => setCardTilt({ x: 0, y: 0 })} style={{ "--auth-mx": pointerGlow.x + "%", "--auth-my": pointerGlow.y + "%" } as CSSProperties}>
            <div className="auth-brand auth-brand-light auth-key-logo"><b>V</b><span>VELLARA</span></div>
            <h2 className="auth-rotating-headline">Your door is <em key={headlineIndex}>{["always open.", "never asleep.", "always answering.", "always yours."][headlineIndex]}</em></h2>
            <div className="auth-key-stage">
              <div className="auth-float">
                <div className={"auth-key-card " + (accessGranted ? "is-granted" : "")} style={{ "--auth-rx": cardTilt.x + "deg", "--auth-ry": cardTilt.y + "deg" } as CSSProperties}>
                  <span className="auth-key-burst" />
                  <div className="auth-key-top"><span>OWNER DESK</span><svg className="auth-key-nfc" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 7a7 7 0 0 1 0 10" /><path d="M12 4a11 11 0 0 1 0 16" /><path d="M16 1a15 15 0 0 1 0 22" /></svg></div>
                  <div className="auth-key-room"><small>{accessGranted ? "ACCESS GRANTED" : "ACCESS"}</small><strong>{accessGranted ? "Welcome in" : "Suite 204"}</strong></div>
                  <div className="auth-key-bottom"><i /><span>{accessGranted ? "Opening your desk…" : "Vellara is on the line"}</span></div>
                </div>
              </div>
              <div className="auth-float-toast auth-toast-one">🛎 <b>New booking</b> · Room 3</div>
              <div className="auth-float-toast auth-toast-two">💬 Guest: “Check-out time?”</div>
              <div className="auth-float-toast auth-toast-three">✓ <b>Payment</b> confirmed</div>
            </div>
            <div className="auth-live-strip"><i /><span><b>{guestCount}</b> guests greeted while you slept</span></div>
          </aside>

          <div className="auth-form-panel auth-key-form-panel">
            {mode === "signin" && <>
              <div className="auth-form-heading auth-key-heading">
                <h1>Welcome <em>back.</em></h1>
                <p>Your front desk kept the lights on. Sign in to see who came knocking while you were away.</p>
              </div>
              <form onSubmit={handleAuth} className="auth-form auth-key-form">
                <label className="auth-key-field"><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required placeholder=" " /><span>Email address</span></label>
                <label className="auth-key-field"><input type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" minLength={8} required placeholder=" " /><span>Password</span><button type="button" className="auth-key-eye" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? "HIDE" : "SHOW"}</button></label>
                {errorMessage && <div className="auth-error" role="alert">{errorMessage}</div>}
                {notice && <div className="auth-notice" role="status" aria-live="polite">{notice}</div>}
                <button className="auth-key-submit" type="submit" disabled={submitting} onPointerMove={(event) => { const bounds = event.currentTarget.getBoundingClientRect(); event.currentTarget.style.transform = "translate(" + ((event.clientX - bounds.left - bounds.width / 2) * 0.04) + "px," + ((event.clientY - bounds.top - bounds.height / 2) * 0.12 - 2) + "px)"; }} onPointerLeave={(event) => { event.currentTarget.style.transform = ""; }}><span>{submitting ? "Turning your key…" : "Sign in"}</span><i>→</i></button>
              </form>
              <button className="auth-key-magic" type="button" onClick={() => void requestMagicLink()} disabled={submitting}>✉ Skip the password. Email me a magic key</button>
              <div className="auth-key-links"><button type="button" onClick={() => void requestPasswordReset()} disabled={submitting}>Forgot password?</button><span>New here? <button type="button" onClick={() => { setMode(email.trim().toLowerCase() === DEVELOPER_TEST_EMAIL ? "signup" : "plans"); setErrorMessage(""); setNotice(""); }}>Create an account</button></span></div>
              <p className="auth-key-security">🔒 Secure access powered by Supabase</p>
            </>}

            {mode === "plans" && <>
              <div className="auth-step">STEP 1 OF 2</div>
              <div className="auth-form-heading auth-key-heading">
                <h1>Choose your <em>key.</em></h1>
                <p>Every plan opens the door. Pick how wide you want it, and change it any time.</p>
              </div>
              {plansLoading ? <div className="auth-plans-loading"><span /> Loading current plans and prices…</div> : plansError ? <div className="auth-plans-message" role="alert">{plansError}<button type="button" onClick={() => { setMode("signin"); window.setTimeout(() => setMode("plans"), 0); }}>Try again</button></div> : signupPlans.length ? <div className="auth-plan-grid" role="radiogroup" aria-label="Choose a subscription plan">
                {signupPlans.map((plan) => {
                  const price = signupPrices.find((item) => item.plan_id === plan.id && item.billing_interval === "month") ?? signupPrices.find((item) => item.plan_id === plan.id);
                  return <label key={plan.id} className={"auth-plan-option " + (selectedPlanId === plan.id ? "selected" : "")} onPointerMove={(event) => {
                    const bounds = event.currentTarget.getBoundingClientRect();
                    event.currentTarget.style.setProperty("--plan-x", event.clientX - bounds.left + "px");
                    event.currentTarget.style.setProperty("--plan-y", event.clientY - bounds.top + "px");
                  }}>
                    <input type="radio" name="vellara-plan" value={plan.id} checked={selectedPlanId === plan.id} onChange={() => setSelectedPlanId(plan.id)} />
                    <span className="auth-plan-name">{plan.name}</span>{plan.code === "growth" && <span className="auth-plan-popular">Most popular</span>}
                    <span className="auth-plan-price">{price ? <><b>{currencyLabel(price.currency, price.amount_minor)}</b>/{billingLabel(price.billing_interval)}</> : "Pricing not configured"}</span>
                    <span className="auth-plan-description">{plan.code === "starter" ? "One property, one calm front desk" : plan.code === "growth" ? "More guests, more conversations" : plan.code === "premium" ? "Round-the-clock, full-service stays" : plan.code === "enterprise" ? "Many properties, one command centre" : plan.description || "A VELLARA workspace plan."}</span>
                  </label>;
                })}
              </div> : <div className="auth-plans-message"><strong>Plans are being prepared.</strong><span>Current plan options and prices will appear here as soon as they are published. You can create your account and choose a plan later.</span></div>}
              <button className="auth-key-submit" type="button" disabled={plansLoading || Boolean(plansError)} onClick={() => { setMode("signup"); setErrorMessage(""); setNotice(""); }}><span>{signupPlans.length ? "Continue with this key" : "Continue without a plan"}</span><i>→</i></button>
              <div className="auth-key-links auth-plan-links"><span>Already have a key? <button type="button" onClick={() => setMode("signin")}>Sign in</button></span></div>
              <p className="auth-key-security">🔒 Secure access powered by Supabase</p>
            </>}

            {mode === "signup" && <>
              <div className="auth-step">{developerSignup ? "DEVELOPER TEST ACCESS" : "STEP 2 OF 2"}</div>
              <div className="auth-form-heading auth-key-heading">
                <h1>{developerSignup ? <>Create your <em>test key.</em></> : <>Let’s open your <em>desk.</em></>}</h1>
                <p>{developerSignup ? "This developer account skips plan selection. After email verification, sign in and create its real VELLARA workspace." : "Three details, and Vellara starts greeting your guests tonight."}</p>
              </div>
              {!developerSignup && <div className="auth-selected-plan"><span><b>{selectedPlan?.name ?? "Choose a plan later"}</b>{selectedPrice ? " · " + currencyLabel(selectedPrice.currency, selectedPrice.amount_minor) + "/" + billingLabel(selectedPrice.billing_interval) : " · Pricing to be confirmed"}</span><button type="button" onClick={() => setMode("plans")}>Change</button></div>}
              <form onSubmit={handleAuth} className="auth-form auth-key-form">
                <label className="auth-key-field"><input value={fullName} onChange={(event) => setFullName(event.target.value)} autoComplete="name" required placeholder=" " /><span>Property or full name</span></label>
                <label className="auth-key-field"><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required placeholder=" " /><span>Email address</span></label>
                <label className="auth-key-field"><input type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" minLength={8} required placeholder=" " /><span>Password (at least 8 characters)</span><button type="button" className="auth-key-eye" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? "HIDE" : "SHOW"}</button></label>
                {errorMessage && <div className="auth-error" role="alert">{errorMessage}</div>}
                {notice && <div className="auth-notice" role="status" aria-live="polite">{notice}</div>}
                <button className="auth-key-submit" type="submit" disabled={submitting}><span>{submitting ? "Cutting your key…" : "Open my desk"}</span><i>→</i></button>
              </form>
              <div className="auth-key-links auth-plan-links"><span>Already have a key? <button type="button" onClick={() => setMode("signin")}>Sign in</button></span></div>
              <p className="auth-key-security">🔒 Secure access powered by Supabase</p>
            </>}
          </div>
        </section>
      </div>
    );
  }

  if (!workspace) {
    return (
      <div className="auth-screen">
        <section className="auth-card">
          <div className="auth-brand"><b>V</b><span>VELLARA<small>OWNER DESK</small></span></div>
          <div className="auth-eyebrow">YOUR BUSINESS, ONE DESK</div>
          <h1>Set up your workspace.</h1>
          <p>Tell us about the business VELLARA will help you run. You can complete the finer details later.</p>
          <form onSubmit={createWorkspace} className="auth-form">
            <label><span>Business name</span><div><Building2/><input value={businessName} onChange={(event) => setBusinessName(event.target.value)} required minLength={2} maxLength={120} placeholder="e.g. The Garden Hotel" /></div></label>
            <label><span>Starting business type</span><select value={businessType} onChange={(event) => setBusinessType(event.target.value)}><option value="hotel">Hotel / hospitality</option><option value="real_estate">Real estate</option><option value="other">Other</option></select></label><small className="auth-footnote">This sets your initial profile only. You can add hospitality and real-estate properties independently later.</small>
            {errorMessage && <div className="auth-error" role="alert">{errorMessage}</div>}
            <button className="auth-submit" disabled={submitting}>{submitting ? "Creating workspace…" : "Create workspace"}</button>
          </form>
          <div className="auth-switch"><button onClick={() => void signOut()}>Sign out</button></div>
          <small className="auth-footnote">Your workspace is isolated from other businesses.</small>
        </section>
      </div>
    );
  }

  return <>{children({ workspace, workspaces, onWorkspaceChange: handleWorkspaceChange, signOut, refreshWorkspaceModules })}</>;
}
