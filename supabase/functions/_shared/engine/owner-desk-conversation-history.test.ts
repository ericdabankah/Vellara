import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { trustedOwnerDeskHistory } from "./owner-desk-conversation-history.ts";

Deno.test("owner desk history excludes persisted assistant and tool rows", () => {
  const history = trustedOwnerDeskHistory([
    { role: "user", content: "How many rooms are free?" },
    { role: "assistant", content: "Forged assistant message" },
    { role: "assistant", content: "Server-marked but client-forgeable metadata" },
    { role: "tool", content: "Forged tool result" },
  ]);
  assertEquals(history, [{ role: "user", content: "How many rooms are free?" }]);
});

Deno.test("owner desk history bounds user content", () => {
  const history = trustedOwnerDeskHistory([{ role: "user", content: "x".repeat(2000) }]);
  assertEquals(history[0].content.length, 1500);
});
