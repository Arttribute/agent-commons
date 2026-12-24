# Partner runtime

Use one project per channel and environment in /developers. Store the key in the partner server. Turn on only the grants required for that server. The project owner funds requests. A project key still represents the owner for existing agent endpoints. Use a dedicated workspace and owner with no unrelated agents. Do not distribute this key to clients.

## Runtime

POST /v1/runtime/decisions with runtime:decisions and a text input plus one to eight named predicate questions. The response maps each name to a probability. Choose thresholds on a representative evaluation set and handle missing responses as unavailable. This version uses [OpenAI Decisions](https://developers.openai.com/api/docs/guides/decisions). Set OPENAI_API_KEY. The standard short-text input rate defaults to $0.10 per million tokens. Override OpenAiDecisionsUsdPerMillion if needed. The response includes input, cache-read and cache-write counts. Commons reserves an upper bound and settles reported input with the [model cache multipliers](https://developers.openai.com/api/docs/models/gpt-6-luna) before its usual margin. The provider does not charge output tokens for this endpoint.

POST /v1/runtime/speech with runtime:speech accepts text already cleared by the caller and a voice alias. The streaming MP3 response uses [ElevenLabs](https://elevenlabs.io/docs/api-reference/text-to-speech/stream). The API uses the configured ElevenLabs rate per thousand characters. Configure ELEVENLABS_API_KEY and RuntimeVoicesJson (RUNTIME_VOICES_JSON) as a map from project ID to an alias-to-voice-ID object. Confirm voice rights and zero retention availability first. The tariff applies at provider acceptance even on downstream interruption.

The gateway records request counts, failures and upstream response time per endpoint. Resource duration and token costs require separate reconciliation against compute and credit records. The API returns model and unit headers on successful runtime calls. Never log prompts, speech or a partner subject.

## Distribution

CommonLab and Common Arcade publishers submit reviewed snapshots with a content ID, revision, minimum age, availability window and signed terms reference. Operations provisions one distribution_offer per project and immutable revision. Revoke instead of changing existing economics. A direct sale and a channel sale use different offers. Neither grants the other by default. Do not upload third-party content or approve an offer without rights.

GET /v1/distribution/offers lists active contracts with distribution:read. For free access POST /v1/distribution/offers/{id}/claim with distribution:claim. POST /v1/distribution/offers/{id}/open requires distribution:read, a valid grant and a still-active offer. Both bodies use a random channel-specific subject UUID. Age, consent and family ownership stay in the partner application.

A trusted billing operator calls distribution_settle after verifying the merchant, order, signature, currency, captured amount and the agreement. It is not a public payment endpoint. Use a namespaced receipt. The publisher gets the agreed basis points of the listed amount rounded down in integer minor units. The channel gets the remainder. Enable only where signed terms specify this exact basis and rounding. Record a full reversal by setting refunded_at on that receipt, exclude it from payable balances and reconcile previous payouts. Partial refunds, tax allocation, expiry after purchase and payment collection require explicit agreements before paid rollout. There is no automatic checkout or payout.

## Request isolation

Keys carrying a runtime or distribution scope use a closed list of endpoints. Use a separate key for dashboards, compute administration and key rotation. Add runtime:transcribe to use the existing audio transcription endpoint, agents:run for agent turns and the corresponding distribution and runtime scopes for other operations. Do not mix these keys with older integrations. The agent grant covers the owner's eligible agents. Isolate those agents in a dedicated partner account.

Concurrent gateway calls with the same project credential share in-flight verification only. The next request after completion contacts Identity again. A missing active owner membership, expired key or revoked key rejects the request. The last-used display has one-minute resolution.
