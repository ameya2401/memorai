import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { enrichSingleWebsite } from '../api/enrich-website.js';

function loadEnv() {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const idx = line.indexOf('=');
    if (idx <= 0 || line.trim().startsWith('#')) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    if (!(key in process.env)) process.env[key] = val;
  }
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const k = argv[i].slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) args[k] = true;
      else {
        args[k] = next;
        i++;
      }
    }
  }
  return args;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  loadEnv();
  const args = parseArgs(process.argv.slice(2));
  const limit = Number(args.limit) || 1000;
  const force = Boolean(args.force);
  const dryRun = Boolean(args['dry-run']);

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;

  if (!supabaseUrl || (!serviceKey && !anonKey)) {
    console.error('Missing SUPABASE_URL and keys in .env');
    process.exit(1);
  }

  let supabase;
  if (serviceKey) {
    supabase = createClient(supabaseUrl, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  } else {
    if (!args.email || !args.password) {
      console.error('Pass --email <email> --password <password> (or set SUPABASE_SERVICE_ROLE_KEY in .env)');
      process.exit(1);
    }
    supabase = createClient(supabaseUrl, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { error } = await supabase.auth.signInWithPassword({ email: args.email, password: args.password });
    if (error) {
      console.error('Sign-in failed:', error.message);
      process.exit(1);
    }
  }

  let query = supabase
    .from('websites')
    .select('id, user_id, url, title, category, description, enrichment_status, enrichment_version')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (!force) {
    query = query.or('enrichment_status.is.null,enrichment_status.eq.pending,enrichment_status.eq.failed');
  }

  const { data: rows, error } = await query;
  if (error) {
    console.error('Failed to query websites:', error.message);
    process.exit(1);
  }

  console.log(`Found ${rows.length} website(s) to profile (dryRun=${dryRun}, force=${force}).`);
  if (dryRun || rows.length === 0) return;

  let ok = 0;
  let partial = 0;
  let failed = 0;

  for (let i = 0; i < rows.length; i++) {
    const site = rows[i];
    const result = await enrichSingleWebsite(supabase, site.user_id, site);
    if (result.status === 'ready') ok++;
    else if (result.status === 'partial') partial++;
    else failed++;

    console.log(`[${i + 1}/${rows.length}] ${site.url} -> ${result.status}${result.error ? ` (${result.error})` : ''}`);
    await sleep(350);
  }

  console.log(`\nDone. ready=${ok}, partial=${partial}, failed=${failed}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
