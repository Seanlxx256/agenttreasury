import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { Pool } from 'pg';
import { transaction } from './db.js';
import { migrate } from './migrate.js';

export const runtimeUsers = {api:'at_pilot_api', gateway:'at_pilot_gateway', balance:'at_pilot_balance'} as const;
type Passwords = Record<keyof typeof runtimeUsers, string>;

export async function provisionPilotRuntime(pool: Pool, passwords: Passwords) {
  const secrets = Object.values(passwords);
  if (new Set(secrets).size !== 3 || !secrets.every(p => /^[0-9a-f]{32,128}$/.test(p))) {
    throw new Error('Use three distinct generated hex passwords of at least 32 characters');
  }
  const grants = await readFile(new URL('../../db/operations/runtime-grants.sql', import.meta.url), 'utf8');
  await transaction(pool, async client => {
    await client.query('SELECT pg_advisory_xact_lock(745313)');
    const {rows:[database]} = await client.query('SELECT current_database() AS name');
    const marker = 'AgentTreasury managed testnet role for ' + database.name;
    for (const name of Object.keys(runtimeUsers) as (keyof Passwords)[]) {
      const role = runtimeUsers[name];
      const {rows:[existing]} = await client.query(`SELECT shobj_description(oid,'pg_authid') AS marker,
        rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls OR
        EXISTS (SELECT 1 FROM pg_auth_members WHERE member=r.oid) AS privileged
        FROM pg_roles r WHERE rolname=$1`, [role]);
      if (existing && (existing.marker !== marker || existing.privileged)) throw new Error('Unexpected existing runtime role: '+role);
      if (!existing) {
        await client.query('CREATE ROLE '+role+' LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS');
        await client.query('COMMENT ON ROLE '+role+' IS '+client.escapeLiteral(marker));
      }
      await client.query("SELECT set_config('agenttreasury.role_name',$1,true), set_config('agenttreasury.role_secret',$2,true)",[role,passwords[name]]);
      await client.query(`DO $$ BEGIN EXECUTE format('ALTER ROLE %I PASSWORD %L',current_setting('agenttreasury.role_name'),
        current_setting('agenttreasury.role_secret')); END $$`);
      await client.query('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM '+role);
      await client.query('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM '+role);
      await client.query('GRANT USAGE ON SCHEMA public TO '+role);
    }
    await client.query(grants);
    for (const role of Object.values(runtimeUsers)) {
      const {rows} = await client.query(`SELECT pg_get_serial_sequence(format('%I.%I',n.nspname,c.relname),a.attname) AS seq
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid
        WHERE n.nspname='public' AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped
        AND has_table_privilege($1,c.oid,'INSERT') AND (a.attidentity<>'' OR a.atthasdef)`,[role]);
      for (const {seq} of rows) if (seq) await client.query('GRANT USAGE ON SEQUENCE '+seq+' TO '+role);
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.env.GATEWAY_NETWORK !== 'arcTestnet' || !process.env.DATABASE_URL) throw new Error('Isolated Arc testnet database required');
  const passwords = {api:process.env.OPS_API_DB_PASSWORD ?? '', gateway:process.env.OPS_GATEWAY_DB_PASSWORD ?? '', balance:process.env.OPS_BALANCE_DB_PASSWORD ?? ''};
  if (Object.values(passwords).includes(decodeURIComponent(new URL(process.env.DATABASE_URL).password))) throw new Error('Keep the migration password separate from runtime credentials');
  const pool = new Pool({connectionString:process.env.DATABASE_URL});
  try { await migrate(pool); await provisionPilotRuntime(pool,passwords); }
  finally { await pool.end(); }
}
