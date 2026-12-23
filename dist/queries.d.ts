import type { InstanceName } from './db.js';
export declare function listProjects(instance?: InstanceName): Promise<string>;
export declare function listIssues(opts: {
    project?: string;
    state?: string;
    assignee?: string;
    priority?: string;
    label?: string;
    limit?: number;
    instance?: InstanceName;
}): Promise<string>;
export declare function getIssue(issueId: string, instance?: InstanceName): Promise<string>;
export declare function createIssue(opts: {
    project: string;
    name: string;
    priority?: string;
    state?: string;
    assignee?: string;
    description?: string;
    target_date?: string;
    start_date?: string;
    labels?: string[];
    instance?: InstanceName;
}): Promise<string>;
export declare function updateIssue(issueId: string, updates: {
    name?: string;
    priority?: string;
    state?: string;
    assignee?: string;
    target_date?: string;
    start_date?: string;
    description?: string;
    description_html?: string;
    prepend_line?: string;
    labels?: string[];
}, instance?: InstanceName): Promise<string>;
export declare function completeIssue(issueIds: string[], instance?: InstanceName): Promise<string>;
/** The Chicago calendar date of `now` as YYYY-MM-DD. */
export declare function chicagoToday(now?: Date): string;
/** YYYY-MM-DD plus `n` days (pure calendar arithmetic, no time zone involved). */
export declare function addDays(ymd: string, n: number): string;
/**
 * A `date` column as YYYY-MM-DD. node-pg returns `date` as a JS Date at LOCAL midnight, so read its local
 * parts (toISOString would shift the day in any zone east of UTC). A string passes through.
 */
export declare function dateStr(v: Date | string | null | undefined): string | null;
export declare function tasksDue(instance?: InstanceName | 'all', now?: Date): Promise<string>;
export declare function searchIssues(searchText: string, limit?: number, instance?: InstanceName): Promise<string>;
export declare function rawQuery(sql: string, instance?: InstanceName): Promise<string>;
