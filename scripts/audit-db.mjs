import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { normalizeUrl, extractDomain } from '../api/_lib/url.js';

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

async function main() {
  loadEnv();
  const args = parseArgs(process.argv.slice(2));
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

  const { data: rows, error } = await supabase
    .from('websites')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Failed to query websites:', error.message);
    process.exit(1);
  }

  const total = rows.length;
  const missingDescription = rows.filter((r) => !r.description || !r.description.trim()).length;
  const genericCategory = rows.filter((r) => !r.category || ['Recently Added', 'Uncategorized'].includes(r.category)).length;

  const domainCounts = new Map();
  const canonicalCounts = new Map();
  const statusCounts = new Map();
  const categoryCounts = new Map();

  for (const r of rows) {
    const dom = r.domain || extractDomain(r.url) || 'invalid';
    domainCounts.set(dom, (domainCounts.get(dom) || 0) + 1);

    const norm = normalizeUrl(r.url);
    const key = `${r.user_id}:${norm.valid ? norm.canonicalUrl : r.url}`;
    canonicalCounts.set(key, (canonicalCounts.get(key) || 0) + 1);

    const st = r.enrichment_status || 'not_migrated';
    statusCounts.set(st, (statusCounts.get(st) || 0) + 1);

    const cat = r.category || 'Uncategorized';
    categoryCounts.set(cat, (categoryCounts.get(cat) || 0) + 1);
  }

  const duplicateGroups = [...canonicalCounts.values()].filter((c) => c > 1).length;
  const topDomains = [...domainCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20);
  const topCategories = [...categoryCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15);

  console.log('\n=== Memorai Database Audit ===');
  console.log(`Total website entries:      ${total}`);
  console.log(`Missing description/notes:  ${missingDescription} (${total ? Math.round((missingDescription / total) * 100) : 0}%)`);
  console.log(`Generic/uncategorized:      ${genericCategory} (${total ? Math.round((genericCategory / total) * 100) : 0}%)`);
  console.log(`Duplicate canonical groups: ${duplicateGroups}`);
  console.log('Enrichment status:', Object.fromEntries(statusCounts));
  console.log('\nTop Categories:');
  for (const [cat, count] of topCategories) console.log(`  - ${cat}: ${count}`);
  console.log('\nTop Domains:');
  for (const [dom, count] of topDomains) console.log(`  - ${dom}: ${count}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
