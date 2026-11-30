#!/usr/bin/env node
/**
 * Prepare a fresh, dedicated local PostgreSQL cluster with the receipt test
 * database and a canonical event/settlement from before the receipt migration.
 * Usage: NOEMA_VERIFY_PG_MODULE=/path/to/node_modules/pg node scripts/command-receipt-postgres-fixture.cjs 55442
 */
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readdirSync, readFileSync } = require('node:fs');
const { isAbsolute, join, resolve } = require('node:path');

const pgModule = process.env.NOEMA_VERIFY_PG_MODULE ?? '';
const port = Number(process.argv[2]);
assert.ok(isAbsolute(pgModule), 'set NOEMA_VERIFY_PG_MODULE to an absolute local path');
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535, 'supply a local PostgreSQL port');

const { Client } = require(pgModule);
const directory = resolve(__dirname,'../../../supabase/migrations');
const connection = {host:'127.0.0.1',port,user:'postgres',connectionTimeoutMillis:3000,statement_timeout:10000};
const name = 'noema_receipt_test';
const historicalWorld = 'test.hosted-canonical.receipt-history';
const digest = value => 'sha256:' + createHash('sha256').update(value).digest('hex');

async function seedHistoricalRows(client) {
  const sequence = 0;
  const state = JSON.stringify({world_id:historicalWorld,sequence,cycle:0,rooms:{fixture:{}}});
  const eventId = 'fixture.history.event';
  const event = {event_id:eventId,event_type:'WORLD_BOOTSTRAP',sequence,cycle:0,player_id:'fixture.history.actor',
    payload:{fixture:true},previous_digest:null,digest:digest(eventId)};
  const args = ['fixture.history.settlement',historicalWorld,0,'fixture.writer',null,'ACTIVE','HEALTHY',
    state,state,digest(state),JSON.stringify([event]),true];
  const seeded = await client.query(
    'select public.noema_commit_canonical_settlement($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) as result',args
  );
  assert.equal(seeded.rows[0].result.ok,true);
}

async function setup() {
  const admin = new Client({...connection,database:'postgres'});
  await admin.connect();
  try {
    for (const role of ['anon', 'authenticated', 'service_role']) {
      const existing = await admin.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role]);
      if (existing.rowCount === 0) await admin.query('CREATE ROLE ' + role);
    }
    await admin.query('CREATE DATABASE noema_receipt_test');
  } finally {
    await admin.end();
  }

  const client = new Client({...connection,database:name});
  await client.connect();
  try {
    await client.query('CREATE SCHEMA extensions; CREATE EXTENSION pgcrypto WITH SCHEMA extensions');
    const migrations = readdirSync(directory).filter(file=>file.endsWith('.sql')).sort();
    const receiptMigration = '20261130030000_noema_command_settlement.sql';
    assert.ok(migrations.includes(receiptMigration));
    for (const migration of migrations) {
      if (migration === receiptMigration) await seedHistoricalRows(client);
      await client.query(readFileSync(join(directory,migration),'utf8'));
    }
  } finally {
    await client.end();
  }
}

setup().catch(error=>{console.error(error);process.exitCode=1;});
