#!/usr/bin/env node
/**
 * NEXCHAT Multi-Server & Supabase Health Monitor
 * ----------------------------------------------
 * Checks all configured servers in one pass without printing secrets:
 * - Supabase nexchat-main + all shards in the live `shards` registry
 * - Extra repo Supabase endpoint (ohsrsevoudwttudpvtpu)
 * - Firebase Hosting / Vercel App / Storage API gateways
 *
 * Usage:
 *   node scripts/supabase-health-check.mjs
 *   node scripts/supabase-health-check.mjs --strict   # exits 1 if any server is inactive
 */

const SUPABASE_MAIN_URL =
  process.env.SUPABASE_MAIN_URL || 'https://awsqgcfsvnweffhfqacr.supabase.co';
const SUPABASE_MAIN_ANON_KEY =
  process.env.SUPABASE_MAIN_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImF3c3FnY2Zzdm53ZWZmaGZxYWNyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQxODY3NzYsImV4cCI6MjEwOTc2Mjc3Nn0.SrKuYqYkLNMo73VQe1rQibGop8Q6fpCGUna-7vDNPj4';

const STRICT_MODE = process.argv.includes('--strict');
const TIMEOUT_MS = 8000;
const SLOW_THRESHOLD_MS = 3000;

async function checkEndpoint(name, group, url, headers = {}) {
  const cleanUrl = String(url || '').replace(/\/+$/, '');
  const t0 = Date.now();
  try {
    const res = await fetch(cleanUrl, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const ms = Date.now() - t0;
    // 2xx / 3xx / 401 / 403 / 404 from an API endpoint all prove the host is awake & serving HTTP
    const active = res.status >= 200 && res.status < 500;
    return {
      name,
      group,
      host: (() => {
        try { return new URL(cleanUrl).hostname; } catch { return cleanUrl; }
      })(),
      status: active ? (ms > SLOW_THRESHOLD_MS ? 'SLOW' : 'ACTIVE') : 'INACTIVE',
      http: res.status,
      ms,
      note: res.statusText || (res.ok ? 'OK' : ''),
    };
  } catch (err) {
    const ms = Date.now() - t0;
    return {
      name,
      group,
      host: (() => {
        try { return new URL(cleanUrl).hostname; } catch { return cleanUrl; }
      })(),
      status: 'INACTIVE',
      http: 'ERR',
      ms,
      note: err?.cause?.code || err?.name || err?.message || 'UNREACHABLE',
    };
  }
}

async function fetchLiveSupabaseShards() {
  try {
    const res = await fetch(
      `${SUPABASE_MAIN_URL}/rest/v1/shards?select=name,account_label,url,anon_key,status&order=name.asc`,
      {
        headers: {
          apikey: SUPABASE_MAIN_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_MAIN_ANON_KEY}`,
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      }
    );
    if (!res.ok) return { ok: false, shards: [], note: `HTTP ${res.status}` };
    const data = await res.json();
    return { ok: true, shards: Array.isArray(data) ? data : [], note: `LOADED_${data.length}` };
  } catch (err) {
    return { ok: false, shards: [], note: err?.cause?.code || err?.message || 'ERR' };
  }
}

async function main() {
  console.log('=== NEXCHAT MULTI-SERVER HEALTH MONITOR ===');
  console.log(`Timestamp: ${new Date().toISOString()}`);

  const registry = await fetchLiveSupabaseShards();
  console.log(`Supabase shard registry: ${registry.note}\n`);

  const jobs = [
    checkEndpoint(
      'nexchat-main',
      'Supabase (Account 1 Main)',
      `${SUPABASE_MAIN_URL}/auth/v1/health`,
      { apikey: SUPABASE_MAIN_ANON_KEY }
    ),
    checkEndpoint(
      'supabase-repo-ref',
      'Supabase (Extra Repo Ref)',
      'https://ohsrsevoudwttudpvtpu.supabase.co/rest/v1/'
    ),
  ];

  for (const s of registry.shards) {
    if (!s?.url) continue;
    const target = s.anon_key
      ? `${String(s.url).replace(/\/+$/, '')}/auth/v1/health`
      : `${String(s.url).replace(/\/+$/, '')}/rest/v1/`;
    const headers = s.anon_key ? { apikey: s.anon_key } : {};
    jobs.push(checkEndpoint(s.name || 'shard', `Supabase (${s.account_label || 'Shard'})`, target, headers));
  }

  // Core web, Firebase, and storage gateway endpoints
  jobs.push(
    checkEndpoint('nexchat-web-vercel', 'Web / API', 'https://nexchat-drab.vercel.app/'),
    checkEndpoint('nexchat-firebase-hosting', 'Firebase Auth Domain', 'https://nexchat-47326.firebaseapp.com/'),
    checkEndpoint('nex-storage-api', 'Storage Gateway', 'https://nex-storage-api.vercel.app/'),
    checkEndpoint('cold-vault-api', 'Cold-Vault Gateway', 'https://cold-vault-api.vercel.app/'),
    checkEndpoint('ai-security-scanner', 'Security Scanner API', 'https://ai-security-scanner-delta.vercel.app/')
  );

  const results = await Promise.all(jobs);
  results.sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name, undefined, { numeric: true }));

  let active = 0;
  let slow = 0;
  let inactive = 0;

  for (const r of results) {
    if (r.status === 'ACTIVE') active++;
    else if (r.status === 'SLOW') slow++;
    else inactive++;
    const tag = r.status.padEnd(8);
    console.log(`${tag} | ${String(r.http).padEnd(4)} | ${String(r.ms + 'ms').padStart(6)} | ${r.name.padEnd(24)} | ${r.host.padEnd(38)} | ${r.group}${r.note ? ' | ' + r.note : ''}`);
  }

  console.log('\n=== SUMMARY ===');
  console.log(`Total: ${results.length} | Active: ${active} | Slow (>${SLOW_THRESHOLD_MS}ms): ${slow} | Inactive: ${inactive}`);
  const dead = results.filter((r) => r.status === 'INACTIVE');
  if (dead.length) {
    console.log('\nInactive endpoints to resume or review:');
    dead.forEach((d) => console.log(`  - ${d.name} (${d.host}) -> ${d.note}`));
  }

  if (STRICT_MODE && inactive > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[HEALTH CHECK ERROR]', err?.message || err);
  process.exit(1);
});
