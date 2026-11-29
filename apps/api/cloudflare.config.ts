import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "vellara-api",
		compatibilityDate: "2026-11-23",
		entrypoint,
		env: {
			SUPABASE_URL: bindings.text("https://iztktfglrvdpnwtvefdw.supabase.co"),
			SUPABASE_PUBLISHABLE_KEY: bindings.secret(),
			WEB_ORIGINS: bindings.text("http://localhost:5173"),
		},
	},
});
