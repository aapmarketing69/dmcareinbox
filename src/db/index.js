import { initDb } from './sqlite.js';
import { createRepository } from './repository.js';
import { initPgDb, createPgRepository } from './postgres.js';

/**
 * Automatically selects PostgreSQL (when DATABASE_URL or injected pgPool is provided)
 * or local SQLite (with WAL mode) for zero-dependency development & testing.
 */
export async function createDatabase({ config, dbPath = null, pgPool = null } = {}) {
  const usePostgres = Boolean(pgPool || config?.databaseUrl);

  if (usePostgres) {
    let pool = pgPool;
    if (!pool) {
      const pgModule = await import('pg');
      const Pool = pgModule.default?.Pool || pgModule.Pool;
      const rawUrl = String(config.databaseUrl || '').trim();
      const disableSsl =
        rawUrl.includes('sslmode=disable') ||
        rawUrl.includes('.railway.internal') ||
        rawUrl.includes('localhost') ||
        rawUrl.includes('127.0.0.1');
      let connectionString = rawUrl;
      let sslOption = false;
      if (!disableSsl && (config.isProduction || rawUrl.includes('sslmode='))) {
        sslOption = { rejectUnauthorized: false };
        // pg v8.13+ parses ?sslmode=require inside connectionString and overrides ssl.rejectUnauthorized to true,
        // causing SELF_SIGNED_CERT_IN_CHAIN on DigitalOcean / Supabase / Neon Managed Postgres.
        // Strip non-strict sslmode params from the URL so our explicit TLS config applies cleanly.
        try {
          const parsed = new URL(rawUrl);
          const mode = (parsed.searchParams.get('sslmode') || '').toLowerCase();
          if (mode === 'require' || mode === 'prefer' || mode === 'no-verify' || mode === 'allow') {
            parsed.searchParams.delete('sslmode');
            connectionString = parsed.toString();
          }
        } catch {
          // keep original connectionString if URL parsing fails
        }
      }
      pool = new Pool({
        connectionString,
        max: 15,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 10_000,
        ssl: sslOption,
      });
    }

    await initPgDb(pool, {
      encryptionKey: config.encryptionKey,
      adminEmail: config.adminEmail,
      adminPassword: config.adminPassword,
      adminName: config.adminName,
      isProduction: config.isProduction,
    });

    const repo = createPgRepository(pool, config.encryptionKey);
    return {
      engine: 'postgres',
      db: null,
      pool,
      repo,
      async close() {
        if (!pgPool && typeof pool.end === 'function') {
          await pool.end();
        }
      },
    };
  }

  const db = initDb(dbPath || config.dbPath, config.encryptionKey, {
    adminEmail: config.adminEmail,
    adminPassword: config.adminPassword,
    adminName: config.adminName,
    isProduction: config.isProduction,
  });
  const repo = createRepository(db, config.encryptionKey);
  return {
    engine: 'sqlite',
    db,
    pool: null,
    repo,
    async close() {
      db.close();
    },
  };
}
