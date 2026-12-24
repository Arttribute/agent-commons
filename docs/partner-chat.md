# Build a conversation with Agent Commons

A restricted project can run a native agent in a workspace without giving people a Commons account. Use a separate project per environment, with a dedicated owner and workspace. Keep the project key on the server. Give it `agents:run` and `runtime:decisions`. Keys with only an agent grant use different workspace semantics. See [partner runtime](partner-runtime.md#restricted-agent-turns) for the isolation contract.

## One checked turn

Authenticate the request in your application. Resolve the profile, consent, time allowance, thread ownership, permitted model and price on the server. Screen locally before sending anything to a provider. When opted in, classify the current message with `client.runtime.decide`. Require a complete map of finite probabilities, choose thresholds on your evaluation set and handle timeouts separately from unsafe content. If the check fails, return a safe local response. Repeat these checks on the completed answer before displaying, saving or speaking it.

The following server helper is the generation step between those checks. Pass only approved pairs from this conversation, oldest first. Place durable instructions on the agent. Treat every field in the user message as untrusted data. The service accepts one user message of up to 4,096 characters. Keep the entire current question and drop the oldest pairs first.

```ts
import { CommonsClient } from "@agent-commons/sdk"

type Pair = { question: string, answer: string }

export async function generate(client: CommonsClient, agentId: string,
                               question: string, approved: Pair[]) {
  const history = approved.slice(-4)
  const pack = () => JSON.stringify({history, question})
  while (history.length && pack().length > 4096) history.shift()
  const content = pack()
  if (!question.trim() || content.length > 4096) throw Error("Shorten the question")
  const result = await client.run.once({
    agentId, messages: [{role: "user", content}],
    provenance: {mode: "off"}, computerRequest: {enabled: false}
  })
  if (result?.metadata?.execution !== "isolated-text" ||
      typeof result.content !== "string" || !result.content.trim())
    throw Error("No isolated text answer")
  return {text: result.content, trace: result.metadata.traceId, usage: result.usage}
}
```

Keep memory, authorization, history and retention in your application. Exclude blocked, expired, removed, unapproved and cross-profile turns. If permission changed, begin a new context window. The isolated runtime has no session, tool, computer or token stream. While waiting, show the submitted message and a small pending indicator. Never stream an unchecked partial answer. Acknowledge what the person asked, give a useful answer first, then ask a follow-up when it helps.

## Delivery, cost and failures

- Assign a client request ID and bind it to the authenticated profile and payload. Serialize submissions per thread. Reserve the maximum cost before work. Use a uniqueness constraint and reconcile an ambiguous outcome before resubmission. A request ID in your own database cannot deduplicate a second provider call.
- Recheck consent, session, thread ownership and any content revision at commit. Save both sides together in order, settle once and replace the pending message by ID. Show a neutral label for intentionally omitted text. Restore an unsent draft on a clear failure. Ignore late responses after a switch or sign-out.
- Track duration, model, token counts, coarse outcome and trace ID. Keep prompts, recordings, keys and family identifiers out of logs. Account for input decisions, generation, output decisions, transcription and speech separately. A filtered result can still cost the project money. Fetch statements with a separate billing key.
- Default to text. Play only the chosen answer, with a stop action. For hands-free turns get explicit microphone permission, detect speech and silence locally, stop recording during playback and resume only while the session is active. Cancel on tab hide, permission loss or stop. Bound recording length and idle time. Use separate transcription and speech grants when needed. This is turn-taking, with latency for upload, checks, generation and playback.
- Test a short factual question followed by “why?”, a joke with two interruptions, a changed topic, a private message, a failed decision, exhausted budget, reload, tab switch and revoked access during generation. Check the displayed transcript, saved history, audio, deletion and statement independently. Use synthetic test profiles.
