import { useState } from "react";

type IconName = "overview" | "calls" | "guests" | "bookings" | "properties";

function Icon({ name }: { name: IconName }) {
  const common = { width: 19, height: 19, viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", strokeWidth: 1.55, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  if (name === "overview") return <svg {...common}><rect x="2" y="2" width="7" height="7" rx="2" /><rect x="11" y="2" width="7" height="7" rx="2" /><rect x="2" y="11" width="7" height="7" rx="2" /><rect x="11" y="11" width="7" height="7" rx="2" /></svg>;
  if (name === "calls") return <svg {...common}><path d="M4 3h3l1.5 4-2 1.3a9 9 0 004.2 4.2L12 10.5l4 1.5v3a2 2 0 01-2 2A12 12 0 012 5a2 2 0 012-2z" /></svg>;
  if (name === "guests") return <svg {...common}><circle cx="10" cy="7" r="3.2" /><path d="M3.5 17c.8-3 3.2-4.5 6.5-4.5s5.7 1.5 6.5 4.5" /></svg>;
  if (name === "bookings") return <svg {...common}><rect x="3" y="4" width="14" height="13" rx="2.5" /><path d="M3 8.5h14M7 2v4M13 2v4" /></svg>;
  return <svg {...common}><path d="M3 17V8l7-5 7 5v9zM8 17v-5h4v5" /></svg>;
}

function Orb() {
  return <div className="orb-wrap" aria-hidden="true"><div className="orb-halo" /><div className="orb-core" /><i className="orb-ring ring-one" /><i className="orb-ring ring-two" /><i className="orb-ring ring-three" /><span className="orb-dot dot-one" /><span className="orb-dot dot-two" /><span className="orb-dot dot-three" /></div>;
}

function EmptyState({ title, detail }: { title: string; detail: string }) {
  return <div className="empty-state"><span className="empty-mark" /><div><strong>{title}</strong><p>{detail}</p></div></div>;
}

const metrics = ["Calls today", "Answered by AI", "Bookings from calls", "Average pickup"];

export default function App() {
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  return (
    <div className="vellara-app" data-theme={theme}>
      <aside className="desk-rail" aria-label="Desk navigation">
        <div className="brand-mark" aria-label="VELLARA"><span /><span /><span /><span /></div>
        <nav className="rail-nav">
          {(["overview", "calls", "guests", "bookings", "properties"] as IconName[]).map((name, index) => (
            <div className={index === 0 ? "rail-item active" : "rail-item"} key={name} aria-label={name} title={name}>
              <Icon name={name} />
            </div>
          ))}
        </nav>
        <div className="rail-bottom"><span className="rail-avatar">V</span></div>
      </aside>

      <main className="desk-main">
        <header className="desk-header">
          <div><p className="eyebrow">VELLARA · OWNER DESK</p><h1 className="serif">Workspace overview</h1></div>
          <div className="header-actions">
            <button className="theme-toggle" type="button" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}>
              {theme === "dark" ? "☼" : "◐"}
            </button>
            <span className="workspace-pill"><span className="status-dot" /> Workspace</span>
          </div>
        </header>

        <section className="desk-hero" aria-label="Receptionist overview">
          <div className="hero-glow" /><div className="hero-sweep" />
          <div className="hero-art"><Orb /></div>
          <div className="hero-copy">
            <span className="hero-chip"><span className="status-dot" /> OWNER DESK</span>
            <h2 className="serif">Your desk,</h2>
            <h2 className="serif gold-italic">at a glance.</h2>
            <p className="hero-description">Your workspace activity and receptionist operations will appear here when connected.</p>
            <div className="hero-tags"><span>Calls</span><span>Guest care</span><span>Bookings</span></div>
          </div>
          <div className="hero-status"><div className="hero-status-value serif">—</div><span>ACTIVE CALLS</span><p>No live calls to show</p></div>
        </section>

        <section className="metric-panel" aria-label="Performance overview">
          {metrics.map((metric) => <div className="metric" key={metric}><span className="metric-label">{metric}</span><strong className="metric-value serif">—</strong><span className="metric-note">No data yet</span><div className="metric-spark" /></div>)}
        </section>

        <div className="desk-grid">
          <section className="desk-card chart-card">
            <div className="card-heading"><h3>CALL ACTIVITY</h3><span>OVERVIEW</span></div>
            <div className="chart-empty"><div className="chart-guides"><i /><i /><i /><i /></div><div className="chart-empty-copy"><span className="chart-symbol">⌁</span><strong>Call activity will appear here</strong><p>There is no call data to display yet.</p></div></div>
          </section>

          <section className="desk-card occupancy-card">
            <div className="card-heading"><h3>WORKSPACE ACTIVITY</h3></div>
            <div className="activity-orbit"><div className="activity-orbit-inner"><span>—</span><small>ACTIVITY</small></div></div>
            <p className="center-note">Activity summary will appear here.</p>
          </section>

          <section className="desk-card">
            <div className="card-heading"><h3>LIVE LINES</h3><span>0 ACTIVE</span></div>
            <EmptyState title="No active lines" detail="Active receptionist calls will appear here." />
          </section>

          <section className="desk-card">
            <div className="card-heading"><h3>NEEDS YOUR ATTENTION</h3><span>0 OPEN</span></div>
            <EmptyState title="Nothing needs your attention" detail="Requests that need a team member will appear here." />
          </section>

          <section className="desk-card">
            <div className="card-heading"><h3>RECENT CALLS</h3></div>
            <EmptyState title="No recent calls" detail="Completed and missed calls will appear here." />
          </section>

          <section className="desk-card schedule-card">
            <div className="card-heading"><h3>TODAY'S SCHEDULE</h3></div>
            <EmptyState title="No schedule entries" detail="Arrivals, appointments and upcoming reservations will appear here." />
          </section>
        </div>
        <footer className="desk-footer"><span>VELLARA</span><span>OWNER DESK</span></footer>
      </main>
    </div>
  );
}
