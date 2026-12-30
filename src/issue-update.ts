import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { execute, getPool, type InstanceName } from './db.js';

interface IssueRelations {
  issueId: string;
  projectId: string;
  workspaceId: string;
  now: string;
  assigneeIds?: string[];
  labelIds?: string[];
}

async function replaceLinks(
  client: PoolClient,
  { issueId, projectId, workspaceId, now }: IssueRelations,
  kind: 'assignee' | 'label',
  ids: string[],
): Promise<void> {
  const table = `issue_${kind}s`;
  await client.query(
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

  const client = await getPool(instance).connect();
  let discard = false;
  // A checked-out client that loses its connection emits 'error'; without a listener that ends the server.
  const lost = () => { discard = true; };
  client.on('error', lost);
  try {
    await client.query('BEGIN');
    const result = await client.query(sql, params);
    if (result.rowCount !== 1) throw new Error('Issue no longer available for update');
    if (assigneeIds !== undefined) await replaceLinks(client, links, 'assignee', assigneeIds);
    if (labelIds !== undefined) await replaceLinks(client, links, 'label', labelIds);
    await client.query('COMMIT');
    return `${result.command} ${result.rowCount}`;
  } catch (error) {
    // The first error is the one to report. A connection that cannot roll back is thrown away.
    await client.query('ROLLBACK').catch(lost);
    throw error;
  } finally {
    client.off('error', lost);
    client.release(discard);
  }
}
