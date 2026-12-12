# VELLARA Owner Voice Engine

## Active owner-desk voice path

The active owner-desk voice runtime is the Groq-backed implementation in `frontend/src/voice/groq-owner-assistant.ts`.

- Browser SpeechRecognition captures the owner's speech after the owner explicitly enables the microphone. The owner can speak naturally without repeating a wake phrase before each request.
- During spoken playback, the client aborts microphone recognition and ignores input through an acoustic cooldown period. Recognition restarts only after playback finishes, reducing the chance that VELLARA hears its own voice.
- Spoken replies use the authenticated `receptionist-voice` Edge Function and Groq Orpheus TTS, preferring the feminine-presenting `diana` voice. Browser SpeechSynthesis is a fallback if Orpheus generation or playback fails.
- The existing authenticated VELLARA adapter routes supported operational questions to workspace-scoped Supabase queries and verified business questions to the Groq-backed `receptionist-ai-reply` Edge Function.
- The voice client has a desk guide for Command Center, AI Calls & Records, Guest Inbox, Bookings, Properties and Business Knowledge, including common property-photo, room, check-in and mini-website workflows.
- Desk navigation commands use the existing `vellara:desk-navigate` event.
- Conversation turns continue to use `receptionist_conversations` and `receptionist_conversation_messages`.
- Guest-call activity pauses the owner microphone; it resumes after the call ends.
- The owner can say "stop listening", "go quiet", "microphone off", "that's all", "I'm done", "goodbye" or "go to sleep". The visible control is used to enable the microphone again.

## Cost and privacy

This active path does not create an OpenAI API session and does not use OpenAI API credits. Groq handles language generation and Orpheus speech generation through the existing Supabase Edge Functions. Groq usage remains subject to the user's Groq account limits and pricing. Speech recognition remains browser-provided.

The voice service validates the authenticated Supabase user and uses the caller's JWT. Operational queries remain scoped to the active workspace and its assigned properties. Business-specific answers must use verified knowledge or live workspace records; the model must not invent bookings, payments, availability or guest details.

Browser speech recognition and fallback speech synthesis vary by browser, operating system, installed voice packs, microphone quality and network conditions. The implementation requests microphone permission only after the owner explicitly enables voice. It does not silently activate on page load.

## Response behavior

- Voice requests ask Groq for concise, conversational answers without markdown or long preambles.
- The client records request-processing time before speech generation/playback; this is not the complete end-to-end spoken response time.
- Navigation and operational answers use existing VELLARA business logic. The model is not allowed to invent bookings, payment status or business records.
- The desk guide explains product screens and common workflows. It is not a source of truth for the owner's actual business records.
- If verified business knowledge does not contain an answer, the assistant must say it cannot confirm and offer human follow-up.

## GPT-Live experiment (inactive)

`frontend/src/voice/live-owner-assistant.ts` and `supabase/functions/receptionist-live-session` remain as a separately staged experiment from the earlier implementation. The active owner-desk entry point does not import or call them. Do not deploy the GPT-Live Edge Function or configure an OpenAI API key for the current Groq voice path.

## Telephone and WhatsApp

This implementation is for the private owner desk only. It is not a guest telephone or WhatsApp engine. Guest channels require separate guest actor context, guest-safe permissions, server-side tool execution and channel-specific provider integration. The selected MTN Unicom SIP trunk still requires its technical documentation before provider-specific telephone work can be implemented.
