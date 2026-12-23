/**
 * update_issue / create_issue description handling (2026-12-23 Plane sweep). No database: db.js and api.js are replaced
 * by an in-memory fake issue, so what the server SENDS to Plane (description_html on the REST path, the UPDATE params on
 * the SQL fallback) can be asserted exactly.
 *
 * Bugs: (1) `description` wrapped the whole text in one <p>, unescaped, so paragraphs/lists/tables ran together;
 * (2) there was no way to add one line (the sweep's `AGENT:`/`NEEDS ISAAC:` first line) without reading the whole
 * description and passing it back — every sweep that did so risked replacing the body.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
const store = { name: 'T', priority: 'none', description_html: '' };
const apiCalls = [];
const sqlWrites = [];
const queried = [];
let apiOn = true;
vi.mock('./db.js', () => ({
    query: vi.fn(async (sql, params) => {
        queried.push(sql);
        if (/FROM issues i JOIN projects p ON i\.project_id = p\.id/.test(sql) && /i\.workspace_id/.test(sql))
            return [{ project_id: 'p1', workspace_id: 'w1', project_identifier: 'DLY', sequence_id: 7 }];
        if (/SELECT description_html FROM issues/.test(sql))
            return [{ description_html: store.description_html }];
        if (/SELECT i\.name, i\.target_date/.test(sql))
            return [{ name: store.name, priority: store.priority, target_date: null, start_date: null,
                    description_html: store.description_html, state_name: 'Todo', state_group: 'unstarted' }];
        return [];
    }),
    execute: vi.fn(async (sql, params) => {
        sqlWrites.push({ sql, params });
        // apply the description_html param of an UPDATE issues the way Postgres would
        const m = /description_html = \$(\d+)/.exec(sql);
        if (/^UPDATE issues SET/.test(sql) && m)
            store.description_html = params[Number(m[1]) - 1];
        return 'UPDATE 1';
    }),
    getWorkspaceSlug: () => 'personal',
    getAvailableInstances: () => ['personal'],
    getLifedbPool: vi.fn(),
}));
vi.mock('./api.js', () => ({
    hasApiConfig: () => apiOn,
    apiCreateWorkItem: vi.fn(async (_p, body) => {
        apiCalls.push({ projectId: 'create', issueId: '', params: body });
        return { id: 'new-id', sequence_id: 9 };
    }),
    apiUpdateWorkItem: vi.fn(async (projectId, issueId, params) => {
        apiCalls.push({ projectId, issueId, params });
        if (params.description_html !== undefined)
            store.description_html = params.description_html;
        if (params.name !== undefined)
            store.name = params.name;
        return {};
    }),
}));
import { updateIssue, createIssue } from './queries.js';
const ID = '11111111-1111-1111-1111-111111111111';
beforeEach(() => {
    apiCalls.length = 0;
    sqlWrites.length = 0;
    queried.length = 0;
    store.name = 'T';
    store.description_html = '';
    apiOn = true;
});
describe('update_issue description (REST path)', () => {
    it('sends blank-line-separated paragraphs as separate <p>, newlines as <br>, text escaped', async () => {
        const r = await updateIssue(ID, { description: 'Line one\nstill one & <b>\n\nSecond para' }, 'personal');
        expect(apiCalls).toHaveLength(1);
        expect(apiCalls[0].params.description_html).toBe('<p>Line one<br>still one &amp; &lt;b&gt;</p><p>Second para</p>');
        expect(r).toMatch(/\(verified\)/);
    });
    it('empty description clears it', async () => {
        store.description_html = '<p>old</p>';
        await updateIssue(ID, { description: '' }, 'personal');
        expect(apiCalls[0].params.description_html).toBe('');
    });
    it('description_html passes HTML through untouched', async () => {
        const html = '<h2>T</h2><ul><li>a</li><li>b</li></ul><table><tr><td>1</td></tr></table><p>x &amp; y</p>';
        const r = await updateIssue(ID, { description_html: html }, 'personal');
        expect(apiCalls[0].params.description_html).toBe(html);
        expect(r).toMatch(/\(verified\)/);
    });
    it('description and description_html together are refused before anything is written', async () => {
        await expect(updateIssue(ID, { description: 'a', description_html: '<p>b</p>' }, 'personal')).rejects.toThrow(/either description or description_html/i);
        expect(apiCalls).toHaveLength(0);
    });
    it('prepend_line inserts one <p> in front and leaves the rest byte-for-byte', async () => {
        const body = '<p class="editor-paragraph-block">Existing &amp; body</p><ul><li>one</li></ul><table><tr><td>c</td></tr></table>';
        store.description_html = body;
        const r = await updateIssue(ID, { prepend_line: 'AGENT: office 2026-12-23' }, 'personal');
        expect(apiCalls).toHaveLength(1);
        expect(apiCalls[0].params).toEqual({ description_html: '<p>AGENT: office 2026-12-23</p>' + body });
        expect(r).toMatch(/\(verified\)/);
        expect(store.description_html).toBe('<p>AGENT: office 2026-12-23</p>' + body);
    });
    it('prepend_line escapes the line and works on an empty description', async () => {
        await updateIssue(ID, { prepend_line: 'NEEDS ISAAC: keep <Ramp> & co? (Ramp card)' }, 'personal');
        expect(apiCalls[0].params.description_html).toBe('<p>NEEDS ISAAC: keep &lt;Ramp&gt; &amp; co? (Ramp card)</p>');
    });
    it('prepend_line twice with the same line does not stack, and sends nothing the second time', async () => {
        store.description_html = '<p>body</p>';
        await updateIssue(ID, { prepend_line: 'AGENT: money 2026-12-23' }, 'personal');
        const second = await updateIssue(ID, { prepend_line: 'AGENT: money 2026-12-23' }, 'personal');
        expect(apiCalls).toHaveLength(1);
        expect(store.description_html).toBe('<p>AGENT: money 2026-12-23</p><p>body</p>');
        expect(second).toMatch(/already/i);
    });
    it('prepend_line can be combined with other fields', async () => {
        store.description_html = '<p>b</p>';
        const r = await updateIssue(ID, { prepend_line: 'AGENT: x 2026-12-23', name: 'Renamed' }, 'personal');
        expect(apiCalls[0].params).toEqual({ name: 'Renamed', description_html: '<p>AGENT: x 2026-12-23</p><p>b</p>' });
        expect(r).toMatch(/\(verified\)/);
    });
    it('prepend_line cannot be combined with description or description_html', async () => {
        await expect(updateIssue(ID, { prepend_line: 'x', description: 'y' }, 'personal')).rejects.toThrow(/prepend_line/);
        await expect(updateIssue(ID, { prepend_line: 'x', description_html: '<p>y</p>' }, 'personal')).rejects.toThrow(/prepend_line/);
        expect(apiCalls).toHaveLength(0);
    });
    it('an empty prepend_line is refused', async () => {
        await expect(updateIssue(ID, { prepend_line: '  ' }, 'personal')).rejects.toThrow(/empty/i);
        expect(apiCalls).toHaveLength(0);
    });
    it('a prepend that did not land is reported as drift, not "(verified)"', async () => {
        store.description_html = '<p>body</p>';
        const api = await import('./api.js');
        api.apiUpdateWorkItem.mockImplementationOnce(async () => ({})); // server swallowed the write
        const r = await updateIssue(ID, { prepend_line: 'AGENT: x 2026-12-23' }, 'personal');
        expect(r).toMatch(/DID NOT APPLY CLEANLY/);
        expect(r).toMatch(/description/);
    });
    it('a description write that did not land is reported as drift', async () => {
        const api = await import('./api.js');
        api.apiUpdateWorkItem.mockImplementationOnce(async () => ({}));
        const r = await updateIssue(ID, { description: 'new text' }, 'personal');
        expect(r).toMatch(/DID NOT APPLY CLEANLY/);
    });
    it('read-back tolerates attribute and whitespace differences the server adds', async () => {
        const api = await import('./api.js');
        api.apiUpdateWorkItem.mockImplementationOnce(async (_p, _i, params) => {
            store.description_html = params.description_html.replace(/<p>/g, '<p class="editor-paragraph-block">');
            return {};
        });
        const r = await updateIssue(ID, { description: 'a\n\nb' }, 'personal');
        expect(r).toMatch(/\(verified\)/);
    });
    it('an unknown issue still says so and writes nothing', async () => {
        const db = await import('./db.js');
        db.query.mockImplementationOnce(async () => []);
        expect(await updateIssue(ID, { prepend_line: 'x' }, 'personal')).toBe('Issue not found.');
        expect(apiCalls).toHaveLength(0);
    });
});
describe('update_issue description (SQL fallback path)', () => {
    beforeEach(() => {
        apiOn = false;
    });
    it('writes paragraphs, escaped, to description_html and the plain text to description_stripped', async () => {
        const r = await updateIssue(ID, { description: 'a & b\nc\n\nd' }, 'personal');
        const w = sqlWrites.find((x) => /^UPDATE issues SET/.test(x.sql));
        expect(w.params).toContain('<p>a &amp; b<br>c</p><p>d</p>');
        expect(w.params).toContain('a & b\nc\nd');
        expect(r).toMatch(/\(verified\)/);
    });
    it('description_html is written as given and description_stripped is derived from it', async () => {
        await updateIssue(ID, { description_html: '<ul><li>a</li><li>b</li></ul>' }, 'personal');
        const w = sqlWrites.find((x) => /^UPDATE issues SET/.test(x.sql));
        expect(w.params).toContain('<ul><li>a</li><li>b</li></ul>');
        expect(w.params).toContain('a\nb');
    });
    it('prepend_line reads the stored html and writes it back with the new line in front', async () => {
        store.description_html = '<p>old &amp; body</p><ul><li>x</li></ul>';
        const r = await updateIssue(ID, { prepend_line: 'AGENT: office 2026-12-23' }, 'personal');
        expect(store.description_html).toBe('<p>AGENT: office 2026-12-23</p><p>old &amp; body</p><ul><li>x</li></ul>');
        const w = sqlWrites.find((x) => /^UPDATE issues SET/.test(x.sql));
        expect(w.params).toContain('AGENT: office 2026-12-23\nold & body\nx');
        expect(r).toMatch(/\(verified\)/);
    });
});
describe('create_issue description', () => {
    it('splits paragraphs and escapes (REST path)', async () => {
        const db = await import('./db.js');
        db.query.mockImplementation(async (sql) => {
            if (/FROM workspaces/i.test(sql))
                return [{ id: 'w1' }];
            if (/FROM projects/i.test(sql))
                return [{ id: 'p1', identifier: 'DLY' }];
            if (/FROM states/i.test(sql))
                return [{ id: 's1' }];
            return [];
        });
        try {
            await createIssue({ project: 'DLY', name: 'n', description: 'a < b\n\nc', instance: 'personal' });
        }
        finally {
            db.query.mockReset();
        }
        expect(apiCalls[0].params.description_html).toBe('<p>a &lt; b</p><p>c</p>');
    });
});
//# sourceMappingURL=update-description.test.js.map