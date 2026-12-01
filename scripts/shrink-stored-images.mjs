// Shrink the product photos that are already stored.
//
//   node scripts/shrink-stored-images.mjs            see what it would do
//   node scripts/shrink-stored-images.mjs --apply    do it
//
// The photos were uploaded straight from phones, so many are over a megabyte
// of full camera resolution. Resizing them on the way out helps the browser,
// but every resize still has to pull the original through a function, and
// that is the slow part. This fixes it at the source: the stored copy becomes
// the size the shop actually shows.
//
// It uses Netlify's own image service to do the re-encoding, so there is
// nothing to install and no codec of our own to get wrong. Each original is
// written to backups/originals/ before anything is overwritten, because a
// shop owner's product photographs are not something to be clever with.

import { getStore } from '@netlify/blobs';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const SITE_ID = '5e408354-2c07-4f60-bd84-f11772cf14b6';
const SITE = 'https://tessorabeauty.co.ke';
const MAX_EDGE = 1600;      // the largest the shop ever displays is about 1200
const QUALITY = 80;
const MIN_SAVING = 0.25;    // leave a photo alone unless this is worth doing
const ORIGINALS = new URL('../backups/originals/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

const apply = process.argv.includes('--apply');

function token() {
  if (process.env.NETLIFY_AUTH_TOKEN) return process.env.NETLIFY_AUTH_TOKEN;
  for (const p of [
    join(process.env.APPDATA || '', 'netlify', 'Config', 'config.json'),
    join(homedir(), '.netlify', 'config.json'),
    join(homedir(), '.config', 'netlify', 'config.json')
  ]) {
    try {
      const cfg = JSON.parse(readFileSync(p, 'utf8'));
      for (const u of Object.values(cfg.users || {})) if (u?.auth?.token) return u.auth.token;
    } catch { /* next */ }
  }
  throw new Error('No Netlify token. Run "netlify login".');
}

const media = getStore({ name: 'tessora-media', siteID: SITE_ID, token: token() });

const kb = (n) => `${Math.round(n / 1024)} KB`;

/** Netlify's image service, asked for a JPEG at a sane size. */
async function resized(key) {
  const url = `${SITE}/.netlify/images?url=${encodeURIComponent(`/uploads/${key}`)}&w=${MAX_EDGE}&q=${QUALITY}&fm=jpeg`;
  const res = await fetch(url, { signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`resizer returned ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  // A resizer that hands back something tiny has failed in a way that would
  // destroy the picture if written. Treat it as a failure, not a great saving.
  if (buf.length < 2048) throw new Error(`suspiciously small (${buf.length} bytes)`);
  if (buf.subarray(0, 2).toString('hex') !== 'ffd8') throw new Error('not a JPEG');
  return buf;
}

const { blobs } = await media.list();
console.log(`\n${blobs.length} stored images\n`);
if (!apply) console.log('  (dry run, nothing is written)\n');

mkdirSync(ORIGINALS, { recursive: true });

let before = 0, after = 0, changed = 0, skipped = 0, failed = 0;

for (const b of blobs) {
  const current = await media.getWithMetadata(b.key, { type: 'arrayBuffer' });
  if (!current) { failed++; continue; }
  const origBytes = Buffer.from(current.data);
  before += origBytes.length;

  // Small already: leave it be.
  if (origBytes.length < 200 * 1024) {
    after += origBytes.length; skipped++;
    continue;
  }

  let small;
  try {
    small = await resized(b.key);
  } catch (err) {
    console.log(`  skip   ${b.key}  ${kb(origBytes.length)}  — ${err.message}`);
    after += origBytes.length; failed++;
    continue;
  }

  const saving = 1 - small.length / origBytes.length;
  if (saving < MIN_SAVING) {
    console.log(`  keep   ${b.key}  ${kb(origBytes.length)}  — only ${Math.round(saving * 100)}% smaller`);
    after += origBytes.length; skipped++;
    continue;
  }

  console.log(`  ${apply ? 'shrink' : 'would'} ${b.key}  ${kb(origBytes.length)} -> ${kb(small.length)}  (${Math.round(saving * 100)}% off)`);
  after += small.length;
  changed++;

  if (apply) {
    // Keep the original on disk first. Never overwrite the only copy.
    const keep = join(ORIGINALS, b.key);
    if (!existsSync(keep)) writeFileSync(keep, origBytes);
    await media.set(b.key, small, {
      metadata: { ...(current.metadata || {}), type: 'image/jpeg', resizedAt: new Date().toISOString() }
    });
  }
}

console.log(`\n${'-'.repeat(50)}`);
console.log(`  ${changed} ${apply ? 'shrunk' : 'would shrink'}, ${skipped} left alone, ${failed} could not be read`);
console.log(`  total ${kb(before)} -> ${kb(after)}  (${Math.round((1 - after / before) * 100)}% less)`);
if (apply) console.log(`  originals kept in ${ORIGINALS}`);
else console.log('\n  Re-run with --apply to do it.');
console.log('');
