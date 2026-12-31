import nextEnv from '@next/env';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { loadEnvConfig } = nextEnv;

export function getMissingEnvNames(env) {
  const missing = [];
  if (!env.NEXT_PUBLIC_SUPABASE_URL?.trim()) {
    missing.push('NEXT_PUBLIC_SUPABASE_URL');
  }
  if (
    !env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() &&
    !env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  ) {
    missing.push('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY or NEXT_PUBLIC_SUPABASE_ANON_KEY');
  }
  for (const name of [
    'SUPABASE_SERVICE_ROLE_KEY',
    'NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY',
    'PAYSTACK_SECRET_KEY',
    'NEXT_PUBLIC_SITE_URL',
  ]) {
    if (!env[name]?.trim()) missing.push(name);
  }
  return missing;
}

export function matchesExpectedSupabaseRef(url, expectedRef) {
  if (!expectedRef?.trim()) return true;
  try {
    return new URL(url).hostname.toLowerCase() === `${expectedRef.trim().toLowerCase()}.supabase.co`;
  } catch {
    return false;
  }
}

function run() {
  loadEnvConfig(process.cwd());
  const missing = getMissingEnvNames(process.env);
  if (missing.length) {
    console.warn('[env] Missing or empty required variables:');
    for (const name of missing) console.warn(`  - ${name}`);
  } else {
    console.log('[env] Required environment variable names are present.');
  }

  const expectedRef = process.env.NEXT_PUBLIC_EXPECTED_SUPABASE_REF?.trim();
  if (
    expectedRef &&
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
    !matchesExpectedSupabaseRef(process.env.NEXT_PUBLIC_SUPABASE_URL, expectedRef)
  ) {
    console.warn('[env] NEXT_PUBLIC_SUPABASE_URL does not match NEXT_PUBLIC_EXPECTED_SUPABASE_REF.');
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run();
}
