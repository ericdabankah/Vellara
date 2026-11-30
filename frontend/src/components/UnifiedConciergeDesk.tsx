import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

type DeskPayload = {
  calls: Array<Record<string, any>>;
  reservations: Array<Record<string, any>>;
  guests: Array<Record<string, any>>;
  rooms: Array<Record<string, any>>;
  phones: Array<Record<string, any>>;
  receptionists: Array<Record<string, any>>;
  profile: Record<string, any> | null;
};
type Section = "Overview" | "Properties" | "Calls" | "Reservations" | "Guests" | "Rooms" | "Activity" | "Numbers" | "AI Receptionists" | "Plans" | "Settings";

export default function UnifiedConciergeDesk({ workspaceName, data, loading, onNavigate, onThemeChange, onSignOut, onRefresh, fallback }: {
  workspaceName: string;
  data: DeskPayload;
  loading: boolean;
  onNavigate: (section: Section) => void;
  onThemeChange: (theme: "light" | "dark") => void;
  onSignOut: () => void;
  onRefresh: () => void;
  fallback: ReactNode;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [failed, setFailed] = useState(false);
  const sendData = useCallback(() => {
    frame.current?.contentWindow?.postMessage({
      source: "vellara-owner-desk",
      type: "workspace-data",
      payload: { ...data, workspaceName, loading },
    }, window.location.origin);
  }, [data, workspaceName, loading]);

  useEffect(() => { sendData(); }, [sendData]);

  useEffect(() => {
    function receive(event: MessageEvent) {
      if (event.origin !== window.location.origin || event.source !== frame.current?.contentWindow || event.data?.source !== "vellara-concierge") return;
      if (event.data.type === "navigate") {
        const allowed: Section[] = ["Overview", "Properties", "Calls", "Reservations", "Guests", "Rooms", "Activity", "Numbers", "AI Receptionists", "Plans", "Settings"];
        if (allowed.includes(event.data.section)) onNavigate(event.data.section);
      } else if (event.data.type === "theme" && (event.data.theme === "light" || event.data.theme === "dark")) {
        onThemeChange(event.data.theme);
      } else if (event.data.type === "signout") onSignOut();
      else if (event.data.type === "refresh") onRefresh();
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [onNavigate, onThemeChange, onSignOut, onRefresh]);

  if (failed) return <>{fallback}</>;

  return <div className="unified-concierge-frame">
    <iframe
      ref={frame}
      title="VELLARA Owner Desk overview"
      src="/vellara-concierge-desk.html"
      onLoad={() => { setFailed(false); sendData(); }}
      onError={() => setFailed(true)}
      allow="clipboard-read; clipboard-write"
    />
  </div>;
}
