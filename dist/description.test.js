/**
 * Description helpers: plain text -> HTML, and the prepend_line splice. Pure string tests, no database.
 *
 * Bug (2026-12-23 Plane sweep): update_issue wrapped the WHOLE plain text in a single <p>, so every paragraph,
 * list and table ran together on one line in the Plane UI, and `<`/`&` in the text went into the HTML unescaped.
 */
import { describe, it, expect } from 'vitest';
import { textToHtml, htmlToStripped, prependLine } from './description.js';
describe('textToHtml', () => {
    it('wraps one line in one paragraph', () => {
        expect(textToHtml('hello')).toBe('<p>hello</p>');
    });
    it('turns blank-line-separated paragraphs into separate <p>', () => {
        expect(textToHtml('one\n\ntwo\n\nthree')).toBe('<p>one</p><p>two</p><p>three</p>');
    });
    it('turns single newlines inside a paragraph into <br>', () => {
        expect(textToHtml('a\nb\nc')).toBe('<p>a<br>b<br>c</p>');
        expect(textToHtml('p1 l1\np1 l2\n\np2')).toBe('<p>p1 l1<br>p1 l2</p><p>p2</p>');
    });
    it('treats CRLF like LF and a whitespace-only line as blank', () => {
        expect(textToHtml('a\r\n\r\nb\r\nc')).toBe('<p>a</p><p>b<br>c</p>');
        expect(textToHtml('a\n  \t \nb')).toBe('<p>a</p><p>b</p>');
    });
    it('collapses runs of blank lines and trims leading/trailing blank lines', () => {
        expect(textToHtml('\n\n a \n\n\n\n b \n\n')).toBe('<p>a</p><p>b</p>');
    });
    it('HTML-escapes the text', () => {
        expect(textToHtml('a < b & c > d "q" <script>x</script>')).toBe('<p>a &lt; b &amp; c &gt; d &quot;q&quot; &lt;script&gt;x&lt;/script&gt;</p>');
    });
    it('returns an empty string for empty or blank input', () => {
        expect(textToHtml('')).toBe('');
        expect(textToHtml('  \n \n')).toBe('');
    });
    it('keeps list-looking and table-looking lines on their own lines', () => {
        expect(textToHtml('Items:\n- a\n- b\n\n| x | y |\n| 1 | 2 |')).toBe('<p>Items:<br>- a<br>- b</p><p>| x | y |<br>| 1 | 2 |</p>');
    });
});
describe('htmlToStripped', () => {
    it('puts paragraphs and <br> on their own lines and decodes entities', () => {
        expect(htmlToStripped('<p>a &amp; b<br>c</p><p>d</p>')).toBe('a & b\nc\nd');
    });
    it('is empty for empty input', () => {
        expect(htmlToStripped('')).toBe('');
        expect(htmlToStripped(null)).toBe('');
    });
});
describe('prependLine', () => {
    it('puts one <p>line</p> in front and leaves the rest byte-for-byte', () => {
        expect(prependLine('<p>&#x110000;</p>', 'FLAG').changed).toBe(true);
        const cur = '<p class="x">Body &amp; more</p><ul><li>a</li></ul><table><tr><td>1</td></tr></table>';
        expect(prependLine(cur, 'AGENT: office 2026-12-23')).toEqual({
            html: '<p>AGENT: office 2026-12-23</p>' + cur,
            changed: true,
        });
    });
    it('works on an empty or missing description', () => {
        expect(prependLine('', 'NEEDS ISAAC: q?').html).toBe('<p>NEEDS ISAAC: q?</p>');
        expect(prependLine(null, 'x').html).toBe('<p>x</p>');
        expect(prependLine(undefined, 'x').html).toBe('<p>x</p>');
    });
    it('HTML-escapes the line', () => {
        expect(prependLine('<p>b</p>', 'NEEDS ISAAC: keep <Ramp> & co?').html).toBe('<p>NEEDS ISAAC: keep &lt;Ramp&gt; &amp; co?</p><p>b</p>');
    });
    it('keeps the new line a single line: newlines collapse to a space', () => {
        expect(prependLine('<p>b</p>', 'one\ntwo\r\nthree').html).toBe('<p>one two three</p><p>b</p>');
    });
    it('is a no-op when the first paragraph already is exactly that line', () => {
        for (const quote of ['"', '&quot;', '&#34;']) {
            const html = `<p>A ${quote}B${quote}</p><p>body</p>`;
            expect(prependLine(html, 'A "B"')).toEqual({ html, changed: false });
        }
        const cur = '<p>AGENT: office 2026-12-23</p><p>body</p>';
        expect(prependLine(cur, 'AGENT: office 2026-12-23')).toEqual({ html: cur, changed: false });
        expect(prependLine('<p class="a">AGENT: office 2026-12-23</p>x', 'AGENT: office 2026-12-23').changed).toBe(false);
    });
    it('does not treat a different date as a duplicate', () => {
        const cur = '<p>AGENT: office 2026-12-22</p><p>body</p>';
        const out = prependLine(cur, 'AGENT: office 2026-12-23');
        expect(out.changed).toBe(true);
        expect(out.html).toBe('<p>AGENT: office 2026-12-23</p>' + cur);
    });
    it('rejects an empty line', () => {
        expect(() => prependLine('<p>b</p>', '')).toThrow(/empty/i);
        expect(() => prependLine('<p>b</p>', '  \n ')).toThrow(/empty/i);
    });
});
//# sourceMappingURL=description.test.js.map