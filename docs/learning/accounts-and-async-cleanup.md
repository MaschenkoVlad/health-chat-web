# Vue accounts, form bindings and asynchronous cleanup

## Objective

Trace who owns each mutable value, then explain why aborting a request alone does
not prevent its late continuation from affecting a newly selected chat. This code
uses the installed Vue 3.5 Composition API, without a router or global store.

## Forms and scoped state

[AccountPanel](../../src/features/auth/AccountPanel.vue) owns email/password refs.
JavaScript accesses `.value`; templates unwrap refs. `v-model` supplies native
value/event binding, including composition behavior. Compared with React's usual
`value={value}` and `onChange`, Vue updates that ref directly rather than scheduling
a new component-function invocation. `setup` runs once for the component instance.
`v-model.trim` is appropriate for email only; password uses unmodified `v-model`.
`[...password].length` counts code points, whereas chat/title limits use UTF-16
`string.length`. Computed validation derives errors; it does not write back to input.
After an invalid submit, `nextTick` waits for `aria-invalid` DOM updates before focus.

The page creates one [useSession](../../src/features/auth/useSession.ts) and passes
readonly status and narrow actions through typed props/events. Passwords clear on
success, view switch and close. The access token never enters a ref or component prop.
Calling `useSession()` again in a child would create another owner, not share this one.

Vue `provide/inject` could pass a readonly session interface through deeper nesting,
using an `InjectionKey<SessionView>`. Like React Context it scopes a dependency to a
subtree; unlike React Context updates, a provided ref retains its own dependency
tracking. Providers should retain mutations and expose narrow actions. This shallow
page uses explicit props/events instead, so there is no unnecessary injection key
or global singleton. Neither mechanism provides server authorization.

## Names used in the implementation

| Name                                              | Meaning                                                                                                                                         |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `hasAttemptedSubmit`                              | The user has tried to submit the form; validation messages may now be shown. It does not mean a request succeeded.                              |
| `passwordConfirmation`                            | The second password input, checked only in the browser. Its field ID is `account-password-confirmation`; it is unrelated to email verification. |
| `isAuthPending`                                   | A login, registration or logout action is pending. Background refresh uses its own shared promise.                                              |
| `authOperationId` / `capturedAuthOperationId`     | Current auth action number / the number captured by an authentication attempt. An old finally must not clear a newer action's pending flag.     |
| `sessionVersion` / `capturedSessionVersion`       | Current local session version / an operation's snapshot. A mismatch rejects results from a previous session.                                    |
| `refreshSessionVersion`                           | The session version associated with the shared refresh promise.                                                                                 |
| `savedChatsVersion` / `capturedSavedChatsVersion` | Current local saved-chat reset version / a submission's snapshot. Separate request handles also guard competing reads.                          |
| `olderTurnsBefore`                                | Local marker for fetching older turns. It receives the API's `nextBefore` and is sent as the `before` query parameter.                          |
| `isDisposed`                                      | This composable's owner has stopped; new work and stale results must not update its state.                                                      |

The version counters are local lifecycle guards. The server's `revision` instead
tracks changes to a saved conversation. Neither counter counts generated tokens.
The wire names `revision`, `expectedRevision`, `before` and `nextBefore` retain
their backend contract. Rename a Vue prop in both its TypeScript declaration and
its parent binding: `isAuthPending` is passed as `:is-auth-pending` in the template.
The field's `label for`, input `id` and error `aria-describedby` associations must
also stay aligned when DOM IDs change.

## Shared promise, identity and cleanup

One promise represents a pending refresh. Two protected readers near expiry await
it; they do not rotate the same refresh cookie independently. Web Locks extend
serialization to cooperating same-origin tabs, not token sharing. The token remains
inside a closure, and the API receives it only inside the `authorize` callback.
Only GET can replay after 401; replaying a POST could generate twice or consume quota.

Lock acquisition and HTTP execution have separate deadlines. After its turn in the
local cookie queue, a mutation creates a `lockWaitController` and a 10-second timer.
`AbortSignal.any` combines this wait cancellation with the owner's `cookieLifetime`.
The resulting signal belongs to `navigator.locks.request`, while the auth request
uses only `cookieLifetime` and its existing HTTP timeout. Granting the lock clears
the waiting timer before starting the write; `finally` also clears it on failure
or unmount. This preserves the full HTTP budget after a slow lock acquisition.
A wait timeout cancels the queued lock request, leaving refresh in `unavailable`
with manual retry/guest controls. Merely racing a timer against the lock promise
would leave the request queued and could let a cookie write start after recovery.

[ChatPage](../../src/pages/ChatPage.vue) watches `session.sessionVersion` synchronously
to clear private data immediately. Its status watcher starts the saved list only
after authentication and registers cleanup for leaving that scope. Vue tracks the
explicit watch source, while React effects normally list render-time dependencies.
A synchronously registered Vue watcher is stopped on unmount; arbitrary promises
still need guards. `flush: 'sync'` is used narrowly for identity invalidation, not
high-frequency streaming updates. DOM scroll watchers use pre/post flush and
`nextTick` because layout must be measured around Vue's batched patch.

[useSavedChats](../../src/features/chat/composables/useSavedChats.ts) invalidates
request handles before aborting them. After every await, catch and finally, the
request must still own that slot. A late finally must not clear a newer loading
indicator. Aborting is necessary for resource cleanup but cannot prove a mock or
server stopped work. [useChat](../../src/features/chat/composables/useChat.ts) keeps
its existing request identity and nonreactive string buffer; animation frames batch
text updates and Stop flushes partial text before invalidation.

## Concrete timeline and failure path

| Time | Frontend action                | Owner / observable state                                                       |
| ---- | ------------------------------ | ------------------------------------------------------------------------------ |
| T0   | Initial refresh returns user A | Session becomes authenticated; guest draft/history clear                       |
| T1   | GET list, then GET newest chat | Coordinator stores summary revision 4; useChat stores displayed pairs          |
| T2   | Explicit send gets UUID X      | Pending pair appended once; private payload has expectedRevision 4, no history |
| T3   | Backend reviews and commits X  | Browser may still show waiting; backend revision becomes 5                     |
| T4   | User presses Stop              | Local request invalidated/aborted; partial answer marked incomplete            |
| T5   | Separate GET finds X           | Existing pair replaced by full saved result, once; revision 5                  |

If T5 fails or does not find X, the attempt remains incomplete. Manual reload may
find it later; absence on the first read is not evidence of rollback. There is no
automatic generation retry. If logout happens between T4 and T5, `sessionVersion`
changes, old reads abort and the result cannot enter the new guest/account view.
Logout also clears drafts and summaries immediately, even if remote revocation fails.

Guest history is an in-memory display list and can feed the guest context helper.
Account history is server-owned; the same display list is only a loaded view plus
local attempts. There is no second mutable copy in the coordinator. The backend
selects context across unloaded pages. Local Clear belongs to guests; confirmed
Delete removes server history. See the [API recovery contract](../api/accounts-and-conversations.md).

## Exercise

In the [late logout test](../../src/pages/__tests__/saved-conversations.spec.ts),
resolve the old delivery after logout and after a new guest send starts. Predict
which identity checks reject it, then assert the guest draft, pending status and
message count are unchanged. Expected: old completion and finally affect none of
the new state, and no old-account reconciliation GET is issued.

## References

- [Vue form bindings](https://vuejs.org/guide/essentials/forms.html)
- [Vue provide/inject and readonly values](https://vuejs.org/guide/components/provide-inject.html)
- [Vue watchers, cleanup and flush timing](https://vuejs.org/guide/essentials/watchers.html)
- [Fetch streams and cleanup](sse-and-fetch-streams.md)
- [Web Locks](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API)
