import { useState } from "react";
import { LogOut, Moon, ShieldCheck, Sun } from "lucide-react";
import "./developer-desk-preview.css";

type Design = "light" | "dark";

export default function DeveloperDeskPreview({ onSignOut }: { onSignOut: () => Promise<void> }) {
  const [design, setDesign] = useState<Design>("light");
  const [signingOut, setSigningOut] = useState(false);
  const source = design === "light"
    ? "/prototypes/vellara-owner-desk-light.html"
    : "/prototypes/vellara-owner-desk-dark.html";

  async function exitPreview() {
    setSigningOut(true);
    await onSignOut();
    setSigningOut(false);
  }

  return (
    <div className="developer-preview">
      <header className="developer-preview-bar">
        <div className="developer-preview-brand">
          <span className="developer-preview-mark">V</span>
          <span><b>VELLARA</b><small>DEVELOPER DESK</small></span>
        </div>
        <div className="developer-preview-status">
          <ShieldCheck size={15} />
          <span><b>Developer test session</b><small>kquayet@gmail.com · subscription checks skipped</small></span>
        </div>
        <div className="developer-preview-actions">
          <div className="developer-preview-switch" role="group" aria-label="Choose Owner Desk design">
            <button type="button" className={design === "light" ? "active" : ""} onClick={() => setDesign("light")} aria-pressed={design === "light"}><Sun size={14} />Light desk</button>
            <button type="button" className={design === "dark" ? "active" : ""} onClick={() => setDesign("dark")} aria-pressed={design === "dark"}><Moon size={14} />Dark desk</button>
          </div>
          <button className="developer-preview-exit" type="button" onClick={() => void exitPreview()} disabled={signingOut}><LogOut size={14} />{signingOut ? "Signing out…" : "Sign out"}</button>
        </div>
      </header>
      <div className="developer-preview-notice"><ShieldCheck size={14} /><span>Prototype preview only. Sample data and simulated controls. No live reservations, payments, calls, or customer records are changed.</span></div>
      <main className="developer-preview-frame">
        <iframe key={design} src={source} title={design === "light" ? "VELLARA Light Mode Owner Desk prototype" : "VELLARA Dark Mode Owner Desk prototype"} />
      </main>
    </div>
  );
}
