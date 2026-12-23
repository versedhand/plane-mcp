/**
 * Plain text <-> Plane description HTML.
 *
 * 2026-12-23 (Plane sweep): `update_issue` built the description as `<p>${text}</p>` — the whole text in ONE paragraph,
 * unescaped. A multi-paragraph body, a list or a table ran together on one line in the Plane UI, and `<` or `&` in the
 * text became markup. These helpers are the single place that conversion lives (create_issue uses them too).
 */

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ESCAPES[c]);
}

/**
 * Plain text -> HTML. Blank-line-separated paragraphs become separate <p>, single newlines inside a paragraph become
 * <br>, and the text is HTML-escaped. Empty or blank input gives '' (which clears a description).
 */
export function textToHtml(text: string): string {
  const paragraphs = text
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*(?:\n[ \t]*)+/) // one or more blank (or whitespace-only) lines
    .map((p) => p.replace(/^\s+|\s+$/g, ''))
    .filter((p) => p.length > 0);
  return paragraphs.map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('');
}

const NAMED_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** description_html -> the plain text Plane keeps in description_stripped (paragraphs and <br> become newlines). */
export function htmlToStripped(html: string | null | undefined): string {
  if (!html) return '';
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|h[1-6]|tr|div)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : m;
      }
      return NAMED_ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/\n+$/, '');
}

/**
 * Insert one `<p>line</p>` in front of an existing description_html, leaving the rest byte-for-byte as it was.
 * The line is one line: newlines collapse to a space, and it is HTML-escaped. If the first paragraph already is exactly
 * this line the description comes back unchanged (changed: false), so a re-run does not stack duplicates.
 */
export function prependLine(
  currentHtml: string | null | undefined,
  line: string,
): { html: string; changed: boolean } {
  const one = line.replace(/\s*[\r\n]+\s*/g, ' ').trim();
  if (!one) throw new Error('prepend_line is empty — nothing to insert.');
  const cur = currentHtml || '';
  const para = `<p>${escapeHtml(one)}</p>`;
  const first = /^\s*<p\b[^>]*>(.*?)<\/p>/is.exec(cur);
  if (first && first[1] === escapeHtml(one)) return { html: cur, changed: false };
  return { html: para + cur, changed: true };
}
