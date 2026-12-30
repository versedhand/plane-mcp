import { randomUUID } from 'node:crypto';
import { execute, getPool } from './db.js';
async function replaceLinks(client, { issueId, projectId, workspaceId, now }, kind, ids) {
    const table = `issue_${kind}s`;
    await client.query(`UPDATE ${table} SET deleted_at = $2 WHERE issue_id = $1 AND deleted_at IS NULL`, [issueId, now]);
    for (const id of ids) {
        await client.query(`INSERT INTO ${table} (id, issue_id, ${kind}_id, project_id, workspace_id, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $6)`, [randomUUID(), issueId, id, projectId, workspaceId, now]);
    }
}
/** Lock the issue first so concurrent replacements serialize. Roll back the entire edit on failure. */
export async function applyIssueUpdate(sql, params, links, instance) {
    const { assigneeIds, labelIds } = links;
    if (assigneeIds === undefined && labelIds === undefined)
        return execute(sql, params, instance);
    const client = await getPool(instance).connect();
    let discard = false;
    try {
        await client.query('BEGIN');
        const result = await client.query(sql, params);
        if (result.rowCount !== 1)
            throw new Error('Issue no longer available for update');
        if (assigneeIds !== undefined)
            await replaceLinks(client, links, 'assignee', assigneeIds);
        if (labelIds !== undefined)
            await replaceLinks(client, links, 'label', labelIds);
        await client.query('COMMIT');
        return `${result.command} ${result.rowCount}`;
    }
    catch (error) {
        discard = true;
        await client.query('ROLLBACK');
        discard = false;
        throw error;
    }
    finally {
        client.release(discard);
    }
}
//# sourceMappingURL=issue-update.js.map