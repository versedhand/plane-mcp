import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { execute, inTransaction, type InstanceName } from './db.js';

interface IssueRelations {
  issueId: string;
  projectId: string;
  workspaceId: string;
  now: string;
  assigneeIds?: string[];
  labelIds?: string[];
}

/** Insert distinct links, retiring previous links only for replacements. */
export async function writeLinks(
  client: PoolClient,
  { issueId, projectId, workspaceId, now }: IssueRelations,
  kind: 'assignee' | 'label',
  ids: string[],
  mode: 'create' | 'replace',
): Promise<void> {
  const table = `issue_${kind}s`;
  if (mode === 'replace') await client.query(
    `UPDATE ${table} SET deleted_at = $2 WHERE issue_id = $1 AND deleted_at IS NULL`,
    [issueId, now],
  );
  for (const id of new Set(ids)) {
    await client.query(
      `INSERT INTO ${table} (id, issue_id, ${kind}_id, project_id, workspace_id, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $6)`,
      [randomUUID(), issueId, id, projectId, workspaceId, now],
    );
  }
}

/** Lock the issue first so concurrent replacements serialize. Roll back the entire edit on failure. */
export async function applyIssueUpdate(
  sql: string,
  params: unknown[],
  links: IssueRelations,
  instance: InstanceName,
): Promise<string> {
  const { assigneeIds, labelIds } = links;
  if (assigneeIds === undefined && labelIds === undefined) return execute(sql, params, instance);

  return inTransaction(instance, async client => {
    const result = await client.query(sql, params);
    if (result.rowCount !== 1) throw new Error('Issue no longer available for update');
    if (assigneeIds !== undefined) await writeLinks(client, links, 'assignee', assigneeIds, 'replace');
    if (labelIds !== undefined) await writeLinks(client, links, 'label', labelIds, 'replace');
    return `${result.command} ${result.rowCount}`;
  });
}
