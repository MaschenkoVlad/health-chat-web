import MarkdownIt from 'markdown-it'
import DOMPurify from 'dompurify'

const markdown = new MarkdownIt({ html: false, linkify: false, typographer: false })
// Keep image syntax parsing, but emit escaped alt text only (no image element/URL).
markdown.renderer.rules.image = (tokens, index) =>
  markdown.utils.escapeHtml(tokens[index]?.content ?? '')
markdown.validateLink = (url) => /^https?:\/\//i.test(url)
markdown.renderer.rules.link_open = (tokens, index, options, _env, renderer) => {
  tokens[index]?.attrSet('target', '_blank')
  tokens[index]?.attrSet('rel', 'noopener noreferrer')
  return renderer.renderToken(tokens, index, options)
}

/**
 * The sole HTML trust boundary: raw HTML/images disabled, absolute HTTP(S) links only,
 * then a narrow DOMPurify allowlist. Never alter HTML after sanitization.
 * Re-rendering a partial Markdown string is safe; only its presentation may change.
 * @see docs/learning/markdown-security.md
 */
export function renderAssistantMarkdown(text: string): string {
  return DOMPurify.sanitize(markdown.render(text), {
    ALLOWED_TAGS: [
      'p',
      'br',
      'em',
      'strong',
      's',
      'blockquote',
      'ul',
      'ol',
      'li',
      'pre',
      'code',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'hr',
      'a',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
    ],
    ALLOWED_ATTR: ['href', 'title', 'target', 'rel', 'start'],
    // These renderer-owned literal attributes are not URLs.
    ADD_URI_SAFE_ATTR: ['target', 'rel'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    ALLOWED_URI_REGEXP: /^https?:\/\//i,
  })
}
