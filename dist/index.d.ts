#!/usr/bin/env node
/**
 * Lean Plane CE MCP Server (Multi-Instance)
 *
 * Direct PostgreSQL access to Plane CE databases.
 * Supports multiple Plane instances (personal, nts) via `instance` param.
 * Recurrence engine in LifeDB sidecar table.
 *
 * Env: PLANE_PERSONAL_DB_HOST, PLANE_NTS_DB_HOST, LIFEDB_URL, etc.
 * Legacy: PLANE_DB_HOST (maps to personal instance)
 */
export {};
