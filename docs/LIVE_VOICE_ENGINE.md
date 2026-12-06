# VELLARA Owner Voice Engine

## Active owner-desk voice path

The active owner-desk voice runtime is the Groq-backed browser implementation in `frontend/src/voice/groq-owner-assistant.ts`.

- Browser SpeechRecognition captures the owner's speech and listens for the wake phrase "Hey VELLARA".
- After the wake phrase, the owner can continue speaking naturally without repeating it.
- The existing authenticated VELLARA adapter routes operational questions to workspace-scoped Supabase queries and knowledge questions to the Groq-backed `receptionist-ai-reply` Edge Function.
- Browser SpeechSynthesis speaks the response. The client prefers an available feminine-presenting English voice and uses a normal speaking rate; the actual voice depends on the owner's operating system and browser.
- Desk navigation commands use the existing `vellara:desk-navigate` event.
- Conversation turns continue to use `receptionist_conversations` and `receptionist_conversation_messages`.
- Guest-call activity pauses the owner microphone; it resumes after the call ends.
- The owner can say "stop listening", "go quiet", "microphone off", "that's all", "I'm done", "goodbye" or "go to sleep". The visible control is used to enable the microphone again.

## Cost and privacy

This active path does not create an OpenAI API session and does not call the Groq Whisper or Orpheus endpoints. Speech recognition and spoken output are supplied by the browser. Groq remains the language model for verified business knowledge. Existing Supabase authentication, RLS and workspace-scoped operational queries remain authoritative.

Browser speech recognition and speech synthesis vary by browser, operating system, available voice packs, microphone quality and network conditions. The implementation requests microphone permission only after the owner explicitly enables voice. It does not silently activate on page load.

## Response behavior

- The client gives a short spoken acknowledgement while the workspace/Groq request is running.
- Voice requests ask Groq for concise, conversational answers without markdown or long preambles.
- The client records total request duration in the voice panel and browser console for diagnosis.
- Navigation and operational answers use existing VELLARA business logic. The model is not allowed to invent bookings, payment status or business records.
- If the knowledge base does not contain a verified answer, the assistant says it cannot confirm and offers human follow-up.

## GPT-Live experiment (inactive)

`frontend/src/voice/live-owner-assistant.ts` and `supabase/functions/receptionist-live-session` remain as a separately staged experiment from the earlier implementation. The active owner-desk entry point does not import or call them. Do not deploy the GPT-Live Edge Function or configure an OpenAI API key for the current Groq/browser voice path.

## Telephone and WhatsApp

This implementation is for the private owner desk only. It is not a guest telephone or WhatsApp engine. Guest channels require separate guest actor context, guest-safe permissions, server-side tool execution and channel-specific provider integration. The selected MTN Unicom SIP trunk still requires its technical documentation before provider-specific telephone work can be implemented.
