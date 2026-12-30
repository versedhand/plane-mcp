import pg from 'pg';
const { Pool } = pg;
const pools = new Map();
const configs = new Map();
function loadInstanceConfig(name) {
    const prefix = `PLANE_${name.toUpperCase()}_`;
    const host = process.env[`${prefix}DB_HOST`];
    const port = process.env[`${prefix}DB_PORT`];
    const user = process.env[`${prefix}DB_USER`];
    const password = process.env[`${prefix}DB_PASSWORD`];
    const database = process.env[`${prefix}DB_NAME`];
    const workspaceSlug = process.env[`${prefix}WORKSPACE_SLUG`];
    if (host && password) {
        return {
            host,
            port: parseInt(port || '5432', 10),
            user: user || 'plane_mcp',
            password,
            database: database || 'plane',
            workspaceSlug: workspaceSlug || name,
        };
    }
    return null;
}
function loadLegacyConfig() {
    const host = process.env.PLANE_DB_HOST;
    const password = process.env.PLANE_DB_PASSWORD;
    if (host && password) {
        return {
            host,
            port: parseInt(process.env.PLANE_DB_PORT || '5432', 10),
            user: process.env.PLANE_DB_USER || 'plane_mcp',
            password,
            database: process.env.PLANE_DB_NAME || 'plane',
            workspaceSlug: process.env.PLANE_WORKSPACE_SLUG || 'personal',
        };
    }
    return null;
}
function initConfigs() {
    if (configs.size > 0)
        return;
    const personal = loadInstanceConfig('personal');
    const nts = loadInstanceConfig('nts');
    if (personal) {
        configs.set('personal', personal);
    }
    else {
        // Backward compatible: legacy env vars map to personal
        const legacy = loadLegacyConfig();
        if (legacy)
            configs.set('personal', legacy);
    }
    if (nts)
        configs.set('nts', nts);
}
export function getInstanceConfig(instance) {
    initConfigs();
    const config = configs.get(instance);
    if (!config)
        throw new Error(`Plane instance '${instance}' not configured`);
    return config;
}
function createPool(config) {
    const pool = new Pool({ idleTimeoutMillis: 30000, ...config });
    pool.on('error', error => console.error('Idle database connection lost:', error.message));
    return pool;
}
export function getPool(instance = 'personal') {
    if (!pools.has(instance)) {
        const { host, port, user, password, database } = getInstanceConfig(instance);
        pools.set(instance, createPool({ host, port, user, password, database, max: 5 }));
    }
    return pools.get(instance);
}
/** Keep all statements on one connection. Read-only calls always roll back. */
export async function inTransaction(instance, work, mode = 'write') {
    const client = await getPool(instance).connect();
    let discard = false;
    const lost = () => { discard = true; };
    client.on('error', lost);
    let rollingBack = false;
    try {
        await client.query(mode === 'write' ? 'BEGIN' : 'BEGIN READ ONLY');
        const result = await work(client);
        rollingBack = mode === 'read only';
        await client.query(rollingBack ? 'ROLLBACK' : 'COMMIT');
        return result;
    }
    catch (error) {
        if (rollingBack)
            discard = true;
        else
            await client.query('ROLLBACK').catch(() => {
                discard = true;
                console.error('Rollback failed. Discarding database connection.');
            });
        throw error;
    }
    finally {
        client.off('error', lost);
        client.release(discard);
    }
}
export function getWorkspaceSlug(instance = 'personal') {
    const config = getInstanceConfig(instance);
    return config.workspaceSlug;
}
export function getAvailableInstances() {
    initConfigs();
    return Array.from(configs.keys());
}
// LifeDB connection for recurrence metadata
let lifedbPool = null;
export function getLifedbPool() {
    if (!lifedbPool) {
        const url = process.env.LIFEDB_URL;
        if (url) {
            lifedbPool = createPool({ connectionString: url, max: 3 });
        }
        else {
            lifedbPool = createPool({
                host: process.env.LIFEDB_HOST || 'localhost',
                port: parseInt(process.env.LIFEDB_PORT || '5432', 10),
                // No default (2026-11-20): 'postgres' was the superuser, inherited by any session whose shell
                // sourced the superuser env. Unset now throws; complete_issue already catches recurrence errors.
                user: (() => { const u = process.env.LIFEDB_USER; if (!u)
                    throw new Error('LIFEDB_USER not set — refusing to default to the postgres superuser'); return u; })(),
                password: process.env.LIFEDB_PASSWORD,
                database: process.env.LIFEDB_NAME || 'lifedb',
                max: 3,
            });
        }
    }
    return lifedbPool;
}
export async function query(sql, params, instance = 'personal') {
    const p = getPool(instance);
    const result = await p.query(sql, params);
    return result.rows;
}
export async function execute(sql, params, instance = 'personal') {
    const p = getPool(instance);
    const result = await p.query(sql, params);
    return `${result.command} ${result.rowCount}`;
}
export async function shutdown() {
    for (const [, pool] of pools) {
        await pool.end();
    }
    pools.clear();
    if (lifedbPool) {
        await lifedbPool.end();
        lifedbPool = null;
    }
}
//# sourceMappingURL=db.js.map