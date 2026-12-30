import type { PoolClient } from 'pg';
import { type InstanceName } from './db.js';
interface IssueRelations {
    issueId: string;
    projectId: string;
    workspaceId: string;
    now: string;
    assigneeIds?: string[];
    labelIds?: string[];
}
/** Insert distinct links, retiring previous links only for replacements. */
export declare function writeLinks(client: PoolClient, { issueId, projectId, workspaceId, now }: IssueRelations, kind: 'assignee' | 'label', ids: string[], mode: 'create' | 'replace'): Promise<void>;
/** Lock the issue first so concurrent replacements serialize. Roll back the entire edit on failure. */
export declare function applyIssueUpdate(sql: string, params: unknown[], links: IssueRelations, instance: InstanceName): Promise<string>;
export {};
