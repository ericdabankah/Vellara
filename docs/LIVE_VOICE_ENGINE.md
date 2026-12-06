# VELLARA Live Voice Engine

## Current implementation

The Owner Desk voice interface uses GPT-Live 1 over WebRTC. The browser captures microphone audio and plays the model's returned audio track. A Supabase Edge Function creates the session using a server-side OpenAI API key.

The live model handles speech, conversational turn-taking, interruption and voice output. The session uses the natural feminine-presenting \`gleam\` voice.

## Business logic and conversation storage

GPT-Live uses client delegation. It does not receive direct database credentials and cannot write business records.

When it needs a business answer or desk action, the browser receives a delegation event and routes the request through the authenticated VELLARA adapter:

- Desk navigation dispatches the existing \`vellara:desk-navigate\` event.
- Operational questions use the existing workspace-scoped \`assistant.answerOperational\` query.
- Business knowledge questions use the existing \`kb.ask\` method and Groq-backed \`receptionist-ai-reply\` Edge Function.
- Operational and navigation turns are saved through the existing \`recordTurn\` action.
- Existing owner-desk conversation sessions are restored from \`receptionist_conversations\` and \`receptionist_conversation_messages\`.

The live model is instructed not to invent business facts or claim that bookings, payments, refunds, cancellations or messages have been completed. The current voice tools are read-only operational lookups and desk navigation.

## Security

- \`receptionist-live-session\` requires a Supabase user JWT.
- The function verifies active workspace membership and restricts access to owner, manager and operations roles.
- A saved conversation ID is accepted only when it belongs to the same organization, owner-desk channel and authenticated creator.
- Conversation history is loaded through the caller's JWT and RLS.
- The OpenAI API key remains server-side.
- No service-role key is exposed to the browser.
- The session is created with `store: false`, so it is not made available for session forking. VELLARA does not write raw microphone audio to its Supabase tables. Delegated owner turns are stored in the existing conversation tables. Confirm the OpenAI API project's data controls and retention settings before production use.
- The function accepts only the WebRTC SDP offer and a scoped conversation reference. It does not accept business actions or payment instructions.

## Required configuration

Before deploying the Edge Function, add \`OPENAI_API_KEY\` to the Supabase project's Edge Function secrets. Do not place the key in frontend environment variables, source files, GitHub commits or chat messages.

The key must belong to an OpenAI API project with GPT-Live access and API billing. GPT-Live is not supported on the API Free tier; the documented Build tier starts at 50 concurrent sessions. ChatGPT subscription access does not include API usage.

GPT-Live 1 voice sessions are currently metered at USD $0.05 per minute, billed per second. Backend model and tool usage is billed separately. The desk requires an explicit Start Live Voice action and the user should end the session when finished.

## Browser behavior

- The owner starts a live session with the visible voice control. Browser microphone permission is requested when needed.
- Once connected, the owner can speak naturally without repeating a wake phrase.
- "Stop listening", "microphone off", "go to sleep", "that's all" and "goodbye" end the live session. The owner uses the visible control to start a new one.
- Starting a session is explicit so a metered microphone session is never opened silently on page load.
- When a guest call becomes active in the desk, the owner session closes and releases the microphone. It reconnects after the guest call ends if the owner session had been active.
- Browser autoplay, microphone permissions, tab visibility and network conditions still require real-browser acceptance testing.

## Telephone channel

The current live-session endpoint is owner-desk-only. Do not reuse the private owner assistant context for guests.

The telephone channel must use a separate guest actor context, guest-safe permissions and server-side tool execution while sharing the common conversation rules and verified business operations. The selected MTN Unicom SIP trunk requires its technical documentation before a provider-specific SIP adapter can be implemented. No Retell assumption is made.

## Release gates

1. Configure the API secret in Supabase.
2. Deploy the Edge Function only after explicit release approval.
3. Test live audio startup, interruption, transcript rendering, voice-off, reconnect and session shutdown in an authenticated browser.
4. Test Groq knowledge delegation, operational lookups, navigation and persistent follow-up context.
5. Complete the guest-safe telephone engine and MTN Unicom SIP integration separately.
6. Keep PR #48 draft and unmerged until the user approves the review and release.
