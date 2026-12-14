/**
 * Every "today" in plane-mcp is the America/Chicago date (2026-12-13).
 *
 * `tasks_due` listed Monday's tasks as due today from 18:00 Central on, because the SQL said
 * `target_date <= CURRENT_DATE` and the Plane DB session runs in UTC (SHOW timezone = UTC). The OVERDUE
 * tag never showed either: node-pg returns a `date` column as a JS Date, and `Date < 'YYYY-MM-DD'` is
 * always false. These tests need no database: db.js is replaced by a recorder that returns fake rows.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
const calls = [];
let rows = [];
vi.mock('./db.js', () => ({
    query: vi.fn(async (sql, params) => {
        calls.push({ sql, params });
        if (/FROM workspaces/i.test(sql))
            return [{ id: 'ws-1' }];
        return rows;
    }),
    execute: vi.fn(),
    getWorkspaceSlug: () => 'personal',
    getAvailableInstances: () => ['personal'],
    getLifedbPool: vi.fn(),
}));
import { tasksDue, chicagoToday, dateStr, addDays } from './queries.js';
// 18:30 CST Sunday 2026-12-13 == 00:30 UTC Monday 2026-12-14: the moment the bug bit.
const EVENING_CST = new Date('2026-12-14T00:30:00Z');
const EVENING_CDT = new Date('2026-07-14T03:30:00Z'); // 22:30 CDT on 2026-07-13
const AFTER_MIDNIGHT_CST = new Date('2026-12-14T06:30:00Z'); // 00:30 CST on the 14th
// node-pg hands back a `date` as a JS Date at LOCAL midnight; build the same.
const d = (y, m, day) => new Date(y, m - 1, day);
const row = (seq, target) => ({
    id: `i${seq}`, name: `task ${seq}`, priority: 'none', sequence_id: seq, target_date: target,
    state_name: 'Todo', project_identifier: 'DLY', assignees: 'Isaac',
});
beforeEach(() => { calls.length = 0; rows = []; });
describe('chicagoToday', () => {
    it('is the Chicago date, not the UTC date', () => {
        expect(chicagoToday(EVENING_CST)).toBe('2026-12-13');
        expect(chicagoToday(EVENING_CDT)).toBe('2026-07-13');
        expect(chicagoToday(AFTER_MIDNIGHT_CST)).toBe('2026-12-14');
    });
});
describe('dateStr', () => {
    it('formats a pg Date (local midnight) and a string the same way', () => {
        expect(dateStr(d(2026, 12, 11))).toBe('2026-12-11');
        expect(dateStr('2026-12-11')).toBe('2026-12-11');
        expect(dateStr(null)).toBeNull();
    });
});
describe('tasksDue at 18:30 CST', () => {
    it('sends the Chicago date as the cutoff and never uses CURRENT_DATE', async () => {
        await tasksDue('personal', EVENING_CST);
        const q = calls.find(c => /target_date/.test(c.sql));
        expect(q.sql.toUpperCase()).not.toContain('CURRENT_DATE');
        expect(q.params).toContain('2026-12-13'); // not 2026-12-14
    });
    it('tags an overdue task OVERDUE, leaves today unmarked, and prints a plain date', async () => {
        rows = [row(1, d(2026, 12, 11)), row(2, d(2026, 12, 13)), row(3, null)];
        const out = await tasksDue('personal', EVENING_CST);
        expect(out).toContain('DLY-1: task 1 | Isaac | Due: 2026-12-11 OVERDUE');
        expect(out).toMatch(/DLY-2: task 2 \| Isaac \| Due: 2026-12-13 \| Todo/);
        expect(out).not.toMatch(/2026-12-13 OVERDUE/);
        expect(out).toContain('DLY-3: task 3 | Isaac | NO DUE DATE');
        expect(out).not.toContain('GMT');
    });
    it('the day rolls over at Chicago midnight, not UTC midnight', async () => {
        rows = [row(1, d(2026, 12, 13))];
        expect(await tasksDue('personal', EVENING_CST)).not.toContain('OVERDUE');
        expect(await tasksDue('personal', AFTER_MIDNIGHT_CST)).toContain('OVERDUE');
    });
    it('DST: a summer evening is still the same Chicago day', async () => {
        await tasksDue('personal', EVENING_CDT);
        const q = calls.find(c => /target_date/.test(c.sql));
        expect(q.params).toContain('2026-07-13');
    });
});
describe('addDays', () => {
    it('is calendar arithmetic across month, year and DST edges', () => {
        expect(addDays('2026-12-13', 1)).toBe('2026-12-14');
        expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
        expect(addDays('2026-03-08', 1)).toBe('2026-03-09'); // US spring-forward day
        expect(addDays('2026-11-01', -1)).toBe('2026-10-31'); // fall-back day
    });
});
describe('no UTC "today" left in the source', () => {
    it('queries.ts has no SQL CURRENT_DATE and no UTC-date-as-today idiom', () => {
        const src = readFileSync(new URL('./queries.ts', import.meta.url), 'utf8')
            .split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
        expect(src).not.toMatch(/CURRENT_DATE/);
        expect(src).not.toMatch(/toISOString\(\)\.split\('T'\)/); // the UTC-date idiom
    });
});
//# sourceMappingURL=central-date.test.js.map