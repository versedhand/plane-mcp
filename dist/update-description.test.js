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
let completedAt = null;
let retainTimestamp = false;
let noProjectStates = false;
let assignees = [];
let labels = [];
let failAssignment = false;
const transaction = [];
async function write(sql, params = []) {
    sqlWrites.push({ sql, params });
    if (failAssignment && /INSERT INTO issue_assignees/.test(sql))
        throw new Error('assignment failed');
    if (!retainTimestamp && /completed_at = NULL/i.test(sql))
        completedAt = null;
    const m = /description_html = \$(\d+)/.exec(sql);
    if (/^UPDATE issues SET/.test(sql) && m)
        store.description_html = String(params[Number(m[1]) - 1]);
    return 'UPDATE 1';
}
vi.mock('./db.js', () => ({
    getPool: () => ({
        async connect() {
            transaction.push('connect');
            return {
                async query(sql, params) {
                    transaction.push(sql.trim().split(/\s+/)[0]);
                    await write(sql, params);
                    return { command: 'UPDATE', rowCount: 1 };
                },
                on: () => { },
                off: () => { },
                release: () => transaction.push('release'),
            };
        },
    }),
    query: vi.fn(async (sql, params) => {
        queried.push(sql);
        if (/FROM users/.test(sql)) {
            if (params[0] === 'missing')
                return [];
            if (params[0] === 'outsider' || params[0] === 'visitor') {
                const memberWorkspace = params[0] === 'outsider' ? 'w1' : 'ws';
                const scoped = /JOIN workspace_members/.test(sql) && /member_id = u\.id/.test(sql)
                    && /workspace_id = \$2/.test(sql) && /wm\.is_active = true/.test(sql) && /wm\.deleted_at IS NULL/.test(sql);
                return scoped && params[1] !== memberWorkspace ? [] : [{ id: 'member', email: params[0] }];
            }
            const candidates = [{ id: 'prefix', email: 'az_tag' }, { id: 'exact', email: 'z_tag' }];
            return /LIMIT 1/.test(sql) ? candidates.slice(0, 1) : candidates;
        }
        if (/FROM workspaces/.test(sql))
            return [{ id: 'ws' }];
        if (/FROM projects/.test(sql)) {
            const project = { id: ID, identifier: 'LAB' };
            if (params[1] === 'L_B')
                return /name ILIKE/.test(sql) ? [project] : [];
            return /name/i.test(sql) && ['LAB', ID].includes(params[1])
                ? [{ id: 'other', identifier: 'BOX' }, project] : [project];
        }
        if (noProjectStates && /FROM states/.test(sql) && params[0] === 'p1')
            return [];
        if (/SELECT workspace_id FROM issues/.test(sql))
            return [{ workspace_id: 'w1' }];
        if (/FROM states/.test(sql) && params[1] === 'missing')
            return [];
        if (/FROM states/.test(sql) && params[1] === 'To_o' && !/ILIKE/.test(sql))
            return [];
        if (/FROM labels/.test(sql) && params[2] === 'ph_se' && /ILIKE/.test(sql))
            return [{ id: 'phase' }];
        if (/FROM labels/.test(sql) && params[2] === 'pair')
            return /LIMIT 1/.test(sql) ? [{ id: 'a' }] : [{ id: 'a' }, { id: 'b' }];
        if (/FROM labels/.test(sql) && ['red', 'blue'].includes(params[2]))
            return [{ id: params[2] + '-id' }];
        if (/FROM states/.test(sql) && params[1] === 'Done')
            return [{ id: 'done', group: 'completed' }];
        if (/FROM states/.test(sql))
            return /"group" = 'completed'/.test(sql)
                ? [{ id: 'done', group: 'completed' }] : [{ id: 'todo', group: 'unstarted' }];
        if (/FROM issues i JOIN projects p ON i\.project_id = p\.id/.test(sql))
            return [{ project_id: 'p1', workspace_id: 'w1', project_identifier: 'DLY', sequence_id: 7 }];
        if (/SELECT description_html FROM issues/.test(sql))
            return [{ description_html: store.description_html }];
        if (/SELECT i\.name, i\.target_date/.test(sql))
            return [{ name: store.name, priority: store.priority, target_date: null, start_date: null,
                    assignee_ids: /ia\.assignee_id FROM issue_assignees.*ia\.issue_id = i\.id AND ia\.deleted_at IS NULL/s.test(sql) ? assignees : undefined,
                    label_ids: /il\.label_id FROM issue_labels.*il\.issue_id = i\.id AND il\.deleted_at IS NULL/s.test(sql) ? labels : undefined,
                    description_html: store.description_html, state_name: 'Todo', state_group: 'unstarted',
                    state_id: 'todo', completed_at: completedAt }];
        return [];
    }),
    execute: vi.fn(write),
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
import { updateIssue, createIssue, completeIssue } from './queries.js';
const ID = '11111111-1111-1111-1111-111111111111';
beforeEach(() => {
    noProjectStates = failAssignment = false;
    assignees = [];
    labels = [];
    transaction.length = 0;
    completedAt = null;
    retainTimestamp = false;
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
    it('clears and checks the completion timestamp only on reopen', async () => {
        completedAt = 'previous';
        await updateIssue(ID, { name: 'T' });
        expect(completedAt).toBe('previous');
        retainTimestamp = true;
        expect.soft(await updateIssue(ID, { state: 'Todo' })).toMatch(/DID NOT APPLY CLEANLY.*completed_at/);
        retainTimestamp = false;
        expect(await updateIssue(ID, { state: 'Todo' })).toContain('(verified)');
        expect(completedAt).toBeNull();
        expect(sqlWrites).toHaveLength(3);
        apiOn = true;
        completedAt = 'previous';
        expect(await updateIssue(ID, { state: 'Todo' })).toMatch(/DID NOT APPLY CLEANLY.*completed_at/);
        expect(apiCalls[0].params.state).toBe('todo');
        await expect(updateIssue(ID, { state: 'missing' })).rejects.toThrow(/state.*not found/i);
        expect(apiCalls).toHaveLength(1);
        expect(await updateIssue(ID, { state: 'Done' })).toMatch(/DID NOT APPLY CLEANLY.*state/);
        expect(apiCalls.at(-1)?.params.state).toBe('done');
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
describe.each(['create', 'update'])('%s literal lookups', operation => {
    it.each([
        [{ state: '' }, /state.*empty/i],
        [{ state: '  ' }, /state.*empty/i],
        [{ state: 'To_o' }, /state.*not found/i],
        [{ labels: ['ph_se'] }, /label.*not found/i],
        [{ labels: ['pair'] }, /ambiguous/i],
    ])('refuses %j before writing', async (fields, error) => {
        const result = operation === 'create' ? createIssue({ project: ID, name: 'T', ...fields }) : updateIssue(ID, fields);
        await expect(result).rejects.toThrow(error);
        expect(apiCalls).toHaveLength(0);
        expect(sqlWrites).toHaveLength(0);
    });
});
it('never borrows a state when the issue project has none', async () => {
    noProjectStates = true;
    await expect.soft(updateIssue(ID, { state: 'Todo' })).rejects.toThrow(/state.*not found/i);
    expect.soft(await completeIssue([ID])).toMatch(/no completed state found/i);
    expect(apiCalls).toHaveLength(0);
    expect(sqlWrites).toHaveLength(0);
});
it('excludes accounts outside the target workspace before matching an exact email', async () => {
    const created = await createIssue({ project: ID, name: 'T', assignee: 'outsider' });
    expect.soft(created).toMatch(/ASSIGNEE NOT SET/);
    expect.soft(apiCalls[0].params.assignees).toBeUndefined();
    await expect(updateIssue(ID, { assignee: 'visitor' })).rejects.toThrow(/assignee.*not found/i);
    expect(apiCalls).toHaveLength(1);
    assignees = ['member'];
    await updateIssue(ID, { assignee: 'outsider' });
    expect(apiCalls[1].params.assignees).toEqual(['member']);
});
it('rolls back a failed SQL reassignment on the same connection', async () => {
    apiOn = false;
    failAssignment = true;
    await expect(updateIssue(ID, { assignee: 'Z_TAG' })).rejects.toThrow('assignment failed');
    expect(transaction).toEqual(['connect', 'BEGIN', 'UPDATE', 'UPDATE', 'INSERT', 'ROLLBACK', 'release']);
});
it.each([true, false])('verifies active assignee and label IDs including clears (API=%s)', async (useApi) => {
    apiOn = useApi;
    const replacement = { assignee: 'Z_TAG', labels: ['red', 'blue'] };
    const clear = { assignee: '', labels: [] };
    assignees = ['wrong'];
    labels = ['red-id', 'wrong'];
    for (const fields of [replacement, clear]) {
        const result = await updateIssue(ID, fields);
        expect.soft(result).toMatch(/DID NOT APPLY CLEANLY.*assignee.*label/i);
        expect.soft(result).not.toContain('(verified)');
    }
    assignees = ['exact'];
    labels = ['blue-id', 'red-id'];
    expect(await updateIssue(ID, replacement)).toContain('(verified)');
    if (!useApi)
        expect(transaction.slice(-2)).toEqual(['COMMIT', 'release']);
    assignees = [];
    labels = [];
    expect(await updateIssue(ID, clear)).toContain('(verified)');
});
it('prefers the exact active email and refuses ambiguous assignee fragments', async () => {
    const assignee = 'Z_TAG';
    await updateIssue(ID, { assignee });
    await createIssue({ project: ID, name: 'T', assignee });
    expect.soft(apiCalls.map(call => call.params.assignees)).toEqual([['exact'], ['exact']]);
    apiOn = false;
    await updateIssue(ID, { assignee });
    expect.soft(sqlWrites.find(w => /INSERT INTO issue_assignees/.test(w.sql))?.params[2]).toBe('exact');
    const lookups = queried.filter(sql => /FROM users/.test(sql));
    expect.soft(lookups).toHaveLength(3);
    expect(lookups.every(sql => /\s(?:u\.)?is_active = true/.test(sql))).toBe(true);
    const count = sqlWrites.length;
    await expect(updateIssue(ID, { assignee: 'tag' })).rejects.toThrow(/ambiguous/i);
    expect(sqlWrites).toHaveLength(count);
    apiOn = true;
    expect(await createIssue({ project: ID, name: 'T', assignee: 'missing' })).toMatch(/ASSIGNEE NOT SET/);
});
describe('create_issue description', () => {
    it('refuses an ambiguous project before writing and resolves a UUID separately', async () => {
        await expect(createIssue({ project: 'LAB', name: 'T' })).rejects.toThrow(/ambiguous.*UUID/i);
        await expect(createIssue({ project: 'L_B', name: 'T' })).rejects.toThrow(/not found/i);
        expect(queried.some(sql => /FROM projects/.test(sql))).toBe(true);
        expect(apiCalls).toHaveLength(0);
        expect(sqlWrites).toHaveLength(0);
        expect(await createIssue({ project: ID, name: 'T' })).toContain('Created LAB-');
    });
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