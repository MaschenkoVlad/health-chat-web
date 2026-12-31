# Markdown as an untrusted display format

## Learning objective and installed versions

Explain why a backend-approved answer still needs browser XSS defenses. The installed
renderer is **markdown-it 15.1.1**, with built-in TypeScript declarations; sanitizer is
**DOMPurify 3.5.1**, also with built-in types. No type-only package, highlighter, renderer
plugin or CSS framework is required. Exact versions are recorded in the lockfile.

Markdown-it provides configurable HTML, URL and image behavior. DOMPurify adds a
separate DOM-based HTML allowlist after rendering. Neither replaces backend topic and
output review; review does not make arbitrary HTML safe for a browser.

## Actual trust boundary

[renderAssistantMarkdown](../../src/features/chat/markdown.ts) is the sole path to
`v-html` in [MessageBubble](../../src/features/chat/components/MessageBubble.vue):

```text
untrusted assistant text → markdown-it → DOMPurify → computed safeHtml → v-html
user text / safe local errors → Vue text interpolation
```

Raw HTML is disabled (`html: false`), as are linkify and typographer transformations.
Image syntax is parsed but its renderer emits only escaped alt text: no `img`, `src`,
remote fetch or automatic tracking image. Disabling only the image parser would let
`![alt](url)` become an ordinary link; the explicit alt-only rule avoids that surprise.
Code fences render inert text, without syntax highlighting.

Links require absolute `http://` or `https://`; javascript, data, vbscript, mailto,
protocol-relative and relative links are not navigable. Renderer-generated anchors
have `target="_blank"` and `rel="noopener noreferrer"`. Markdown-it normalizes/escapes
links before HTML rendering; DOMPurify independently restricts URI protocols.

The sanitizer allows only paragraphs, basic emphasis, headings, lists, quotes,
code/pre, separators, tables and anchors. Allowed attributes are href/title/target/
rel/start; no style, event handlers, class, id, arbitrary data attributes, SVG or MathML.
`ADD_URI_SAFE_ATTR` marks only renderer-owned target/rel as non-URL values so the
strict URI regex does not discard those literals. It does not exempt href from checks.
HTML is never modified after sanitization. The renderer returns a string rather than
introducing a trusted-content bypass into other components.

Examples such as `<script>alert(1)</script>` and `<img onerror=alert(1)>` render as
literal text. `[x](javascript:alert%281%29)` cannot become an active link. User input
`**bold**` stays literal too; only assistant text receives Markdown formatting.
DOM-aware [tests](../../src/features/chat/components/__tests__/markdown.spec.ts) check
actual elements/attributes, including entity-encoded URLs, safe links and partial code.

## Partial Markdown and update cost

Each display flush renders the whole accumulated string. An open code fence/list is
valid partial input for the renderer: presentation can change as closing syntax arrives,
but the canonical text is never rewritten. Failed/cancelled partials use the same trust
boundary and carry an explicit incomplete marker. Outcome is shown only on completion.

Vue's computed caches `safeHtml` until its tracked text changes; `v-html` inserts that
sanitized string rather than compiling it as a Vue template. Styles inside inserted
HTML need scoped `:deep(...)` selectors. React's `dangerouslySetInnerHTML` has the same
fundamental trust problem; a framework insertion API does not sanitize on your behalf.

Longer accumulated text costs more to parse, sanitize and patch. The 8k answer bound
and per-frame batching keep this phase simple. See [measured scheduling observations](vue-reactivity.md#streaming-batches-and-observations);
no wall-clock speedup or browser rendering benchmark is claimed.

## Self-check and references

Try an unfinished fenced code block containing `<img onerror=...>`, then complete it.
Expected: code text remains inert before and after completion. Inspect an HTTPS link:
it must have href, target and rel, with no event attributes.

- [markdown-it v15 API documentation](https://markdown-it.github.io/markdown-it/).
- [DOMPurify configuration and security guidance](https://github.com/cure53/DOMPurify#readme).
- [Vue security: HTML injection](https://vuejs.org/guide/best-practices/security.html#html-injection).
- [Vue v-html](https://vuejs.org/api/built-in-directives.html#v-html).
