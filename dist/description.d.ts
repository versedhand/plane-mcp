/**
 * Plain text <-> Plane description HTML.
 *
 * 2026-12-23 (Plane sweep): `update_issue` built the description as `<p>${text}</p>` — the whole text in ONE paragraph,
 * unescaped. A multi-paragraph body, a list or a table ran together on one line in the Plane UI, and `<` or `&` in the
 * text became markup. These helpers are the single place that conversion lives (create_issue uses them too).
 */
export declare function escapeHtml(s: string): string;
/**
 * Plain text -> HTML. Blank-line-separated paragraphs become separate <p>, single newlines inside a paragraph become
 * <br>, and the text is HTML-escaped. Empty or blank input gives '' (which clears a description).
 */
export declare function textToHtml(text: string): string;
/** description_html -> the plain text Plane keeps in description_stripped (paragraphs and <br> become newlines). */
export declare function htmlToStripped(html: string | null | undefined): string;
/**
 * Insert one `<p>line</p>` in front of an existing description_html, leaving the rest byte-for-byte as it was.
 * The line is one line: newlines collapse to a space, and it is HTML-escaped. If the first paragraph already is exactly
 * this line the description comes back unchanged (changed: false), so a re-run does not stack duplicates.
 */
export declare function prependLine(currentHtml: string | null | undefined, line: string): {
    html: string;
    changed: boolean;
};
