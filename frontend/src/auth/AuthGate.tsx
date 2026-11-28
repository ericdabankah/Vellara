import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { ArrowUpRight, Building2, Eye, EyeOff, LockKeyhole, Mail, ShieldCheck, UserRound } from "lucide-react";
import { isSupabaseConfigured, supabase } from "../lib/supabase";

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

export default function AuthGate({ children }: Props) {
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const selectedWorkspaceId = useRef<string | null>(null);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [mode, setMode] = useState<"signin" | "signup">("signin");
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
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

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

    const memberships = (membershipResult.data ?? []) as MembershipRow[];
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
    if (session) void loadWorkspace();
    else setWorkspace(null);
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
    if (mode === "signup" && password !== confirmPassword) {
      setErrorMessage("Your passwords do not match.");
      return;
    }
    setSubmitting(true);
    setNotice("");
    setErrorMessage("");

    const result = mode === "signup"
      ? await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { full_name: fullName.trim() },
            // Return the owner to this deployed Owner Desk after email confirmation.
            emailRedirectTo: window.location.origin,
          },
        })
      : await supabase.auth.signInWithPassword({ email: email.trim(), password });

    if (result.error) {
      setErrorMessage(result.error.message);
    } else if (mode === "signup" && !result.data.session) {
      setNotice("Your account has been created. Check your email to confirm your address, then sign in.");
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
    const isSignup = mode === "signup";
    return (
      <div className="auth-screen auth-screen-branded">
        <section className="auth-shell">
          <aside className="auth-visual-panel">
            <div className="auth-brand auth-brand-light">
              <b>V</b>
              <span>VELLARA<small>OWNER DESK</small></span>
            </div>
            <div className="auth-visual-copy">
              <span className="auth-visual-kicker">A MORE THOUGHTFUL FRONT DESK</span>
              <h2>{isSignup ? <>Make room for <em>better</em> business.</> : <>Your door is <em>always</em> open.</>}</h2>
              <p>{isSignup
                ? "Bring your team, guest conversations and daily operations into one beautifully clear workspace."
                : "Stay close to every guest conversation, booking and important moment, wherever the day takes you."}</p>
            </div>
            <div className="auth-keycard" aria-hidden="true">
              <div className="auth-keycard-top"><span>VELLARA · OWNER DESK</span><span>ACCESS / 01</span></div>
              <div className="auth-keycard-middle">
                <span>YOUR BUSINESS</span>
                <strong>In clear view.</strong>
              </div>
              <div className="auth-keycard-bottom"><span className="auth-live-dot" /> SECURE WORKSPACE ACCESS <span>V / 01</span></div>
            </div>
            <div className="auth-visual-foot"><span className="auth-live-dot" /> A calmer way to run the details.</div>
          </aside>

          <div className="auth-form-panel">
            <div className="auth-mobile-brand auth-brand">
              <b>V</b><span>VELLARA<small>OWNER DESK</small></span>
            </div>
            <div className="auth-form-heading">
              <div className="auth-eyebrow">{isSignup ? "YOUR NEXT CHAPTER STARTS HERE" : "THE FRONT DESK, REIMAGINED"}</div>
              <h1>{isSignup ? <>Create your <em>account.</em></> : <>Welcome <em>back.</em></>}</h1>
              <p>{isSignup
                ? "Set up your owner account. Your business workspace comes next."
                : "Sign in to your Owner Desk and pick up where your front desk left off."}</p>
            </div>

            <form onSubmit={handleAuth} className="auth-form auth-premium-form">
              {isSignup && (
                <label className="auth-field">
                  <span>Full name</span>
                  <div className="auth-input-wrap">
                    <UserRound aria-hidden="true" />
                    <input value={fullName} onChange={(event) => setFullName(event.target.value)} autoComplete="name" required placeholder="Your full name" />
                  </div>
                </label>
              )}
              <label className="auth-field">
                <span>Email address</span>
                <div className="auth-input-wrap">
                  <Mail aria-hidden="true" />
                  <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required placeholder="you@example.com" />
                </div>
              </label>
              <label className="auth-field">
                <span>Password</span>
                <div className="auth-input-wrap">
                  <LockKeyhole aria-hidden="true" />
                  <input type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={isSignup ? "new-password" : "current-password"} minLength={8} required placeholder={isSignup ? "At least 8 characters" : "Enter your password"} />
                  <button className="auth-visibility" type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? <EyeOff /> : <Eye />}</button>
                </div>
              </label>
              {isSignup && (
                <label className="auth-field">
                  <span>Confirm password</span>
                  <div className="auth-input-wrap">
                    <LockKeyhole aria-hidden="true" />
                    <input type={showConfirmPassword ? "text" : "password"} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" minLength={8} required placeholder="Enter your password again" />
                    <button className="auth-visibility" type="button" onClick={() => setShowConfirmPassword((value) => !value)} aria-label={showConfirmPassword ? "Hide confirmation password" : "Show confirmation password"}>{showConfirmPassword ? <EyeOff /> : <Eye />}</button>
                  </div>
                </label>
              )}
              {errorMessage && <div className="auth-error" role="alert">{errorMessage}</div>}
              {notice && <div className="auth-notice" role="status" aria-live="polite">{notice}</div>}
              <button className="auth-submit auth-premium-submit" disabled={submitting}>
                <span>{submitting ? (isSignup ? "Creating your account…" : "Opening your desk…") : (isSignup ? "Create account" : "Sign in to Owner Desk")}</span>
                <i><ArrowUpRight /></i>
              </button>
            </form>

            {!isSignup && (
              <div className="auth-secondary-actions">
                <button className="auth-magic-link" type="button" onClick={() => void requestMagicLink()} disabled={submitting}>
                  <Mail /> Email me a sign-in link
                </button>
                <button className="auth-forgot-link" type="button" onClick={() => void requestPasswordReset()} disabled={submitting}>Forgot password?</button>
              </div>
            )}

            <div className="auth-switch">
              {isSignup ? "Already have a VELLARA account?" : "New to VELLARA?"}
              <button type="button" onClick={() => {
                setMode(isSignup ? "signin" : "signup");
                setNotice("");
                setErrorMessage("");
                setPassword("");
                setConfirmPassword("");
                setShowPassword(false);
                setShowConfirmPassword(false);
              }}>{isSignup ? "Sign in" : "Create an account"}</button>
            </div>
            <div className="auth-trust"><ShieldCheck /><span>Secure account access. Your workspace stays yours.</span></div>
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
