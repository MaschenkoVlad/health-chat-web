# Conversation context and turn outcomes

## Learning objective

Trace the difference between visible guest dialogue, context in one LLM request
and future persistence. Explain why pairs, snapshots and request identity matter.
The [API guide](../api/chat.md) is the canonical wire contract; the frontend never
imports backend code or reconstructs its safety policy.

## Three different kinds of history

| Concept               | Current behavior                                                                                                                       |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Guest display history | Every accepted user message and returned assistant response in memory, including failed and non-answer turns. Clear/reload removes it. |
| LLM context           | A bounded subset copied into one explicit POST. A later request has no implicit provider memory.                                       |
| Persistent history    | Not implemented. No localStorage, IndexedDB, account or server-history endpoint.                                                       |

Single-turn requests send only a current question. Multi-turn requests additionally
send earlier complete user/assistant pairs so the model can interpret a follow-up.
The backend remains stateless with respect to chat storage; provider retention is a
separate concern. Clear removes local dialogue, not information already received by
the backend/provider.

## One writable list, associated turns

[types.ts](../../src/features/chat/types.ts) extends the existing flat `ChatMessage`
list rather than creating a second turn/history store. Every record has a stable
`id` and `turnId`. A user record owns captured `modelId`, `modelLabel` and `result`:

```ts
type TurnResult =
  | { readonly status: 'pending' }
  | { readonly status: 'completed' }
  | { readonly status: 'failed'; readonly error: ChatError }
  | { readonly status: 'cancelled' }
```

The completed result contains no copy of the answer. The next assistant record has
the same turn ID and owns its text and outcome. A failure keeps the user with a safe local error and the assistant with explicit incomplete
state and any reviewed partial text. Only completed assistants have an outcome. Model switching
does not relabel old records or regenerate them.

`status` and `role` are TypeScript discriminants. Narrowing `message.role === 'user'`
allows reading `result`; narrowing `result.status === 'failed'` allows reading
`error`. Impossible combinations are harder to represent than independent booleans.
[MessageBubble](../../src/features/chat/components/MessageBubble.vue) uses
`Record<ChatOutcome, string>` for exhaustive labels: adding an outcome requires a
label at compile time. At an HTTP boundary, TypeScript alone is insufficient;
runtime guards reject unknown outcomes before state changes.

## Selection algorithm

[buildConversationContext](../../src/features/chat/conversation-context.ts) is a
pure function called by a computed getter in
[useChat](../../src/features/chat/composables/useChat.ts):

1. Walk the display list backward. A candidate is a completed user record immediately
   followed by a completed assistant with the same turn ID and outcome exactly `answer`.
2. Skip whole pending/failed/cancelled/refusal/clarification/safety turns. A missing/mismatched
   answer, blank text or entry over its length bound is corrupt for this purpose:
   **skip the whole pair** and continue to older eligible pairs. Never repair/truncate it.
3. Include newest eligible pairs until reaching 4 pairs or 24,000 content units.
   If the next otherwise eligible pair exceeds the remaining budget, **stop**. Do not
   skip it to search for smaller, older pairs. This keeps a contiguous suffix of the
   eligible sequence (which may contain gaps in the visible dialogue).
4. Return fresh `{ role, content }` entries in chronological order. Never split a pair,
   mutate the source list or export display metadata. The UI retains older messages.

Example: eligible pair sizes are 2, 4,001, 10,000 and 10,000 units from oldest to
newest. Select the last two (20,000). The 4,001-unit pair would overflow, so stop;
do not fill remaining space with the oldest two-unit pair. At 4,000 instead of
4,001, the newest three fit exactly at 24,000.

Lengths are UTF-16 code units, using `string.length`; `"🧴".length` is 2. A user
entry can contain at most 2,000 units, an assistant 8,000. These are not byte counts,
visible grapheme counts or model token counts. Backend token budgeting may remove
additional oldest pairs. The displayed context count is the client-sent maximum
for the next request, not a claim about what a provider actually processed.

## Submission snapshots and cancellation

The composable validates the current draft and model, captures trimmed text/model
metadata, and copies computed context **before** appending the new pending user.
The accepted input occurs once, as `message`, never as its own prior context.
There is no text-based deduplication across intentional repeated questions.
The request snapshot stays unchanged while the next draft, active selection or
computed context later changes. The API picks only allowed DTO fields during JSON
serialization. It makes one POST even if the backend uses several upstream calls.

Appending pending state is synchronous, so another submit observes it before Vue's
next DOM patch. On completion, request-controller identity and the original turn ID
must still match. Clear invalidates controllers before abort, empties messages and
draft, and preserves the catalog/selection. Scope disposal also removes connectivity
listeners. Old success, error and finally continuations cannot modify a replacement
request; pending derives from the current last turn, not a separately writable flag.

Abort is best-effort cancellation of browser work. The API's race settles and clears
timers/listeners even if a test transport ignores the signal. It does not prove that
the provider stopped or consumed no quota. Ambiguous failures are never retried
automatically; a fresh explicit submission may cost another quota.

## Guardrail outcomes and privacy

All four outcomes render the server's text as an assistant message. `refusal`,
`clarification` and `safety` are successful safe-response paths, not HTTP errors.
They and their questions are excluded from future context as a **simplified learning
policy**, not a guarantee that remaining context is safe or truthful. After a
clarification, the user should restate the full general question. The backend must
validate and evaluate all incoming context independently, including assistant text.

Model selection affects only future explicit sends. On that send, included previous
pairs may cross from one provider to another through the backend. Merely selecting
a provider sends no dialogue. No background transfer, fallback or automatic retry
occurs. The visible privacy notice explains this; use synthetic examples, never
personal/sensitive medical information. The UI neither knows hidden policy nor
guarantees medical correctness from an `answer` label.

## Common mistakes and self-check

- Sending the display array leaks local fields and includes failed/non-answer turns.
- A watcher copying history into a ref creates a second source of truth and a timing
  dependency. A computed derivation plus a request-local snapshot serves both needs.
- Appending before taking context risks including the current user twice.
- A late finally that unconditionally resets pending can unlock a newer request.
- Treating `{ answer }` as Phase 4 silently accepts a contract mismatch.

Exercise: without running the app, predict history after `answer → clarification →
failed → answer`, then compare with the helper tests. Expected result: two complete
answer pairs, four entries; the clarification's question and response are both absent.
Explain why the visible conversation still contains more records.

## References

- [Context tests](../../src/features/chat/__tests__/conversation-context.spec.ts)
- [Reactivity, snapshots and React comparisons](vue-reactivity.md)
- [Vue computed](https://vuejs.org/guide/essentials/computed.html)
- [Vue composables](https://vuejs.org/guide/reusability/composables.html)
- [MDN AbortController](https://developer.mozilla.org/en-US/docs/Web/API/AbortController)
