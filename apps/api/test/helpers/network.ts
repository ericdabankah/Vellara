import { afterAll, afterEach, beforeAll } from "vite-plus/test";
import { setupNetwork } from "@msw/cloudflare";

export const network = setupNetwork();

beforeAll(() => {
	network.enable();
});

afterEach(() => {
	network.resetHandlers();
});

afterAll(() => {
	network.disable();
});
