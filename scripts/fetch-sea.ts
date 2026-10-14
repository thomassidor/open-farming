/**
 * Adds (or refreshes) the sea in already baked region files, leaving their fields, roads and
 * buildings untouched, so field ids and saves stay as they are.
 *
 *   npx tsx scripts/fetch-sea.ts [regionId | all]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { REGIONS } from '../src/geo/regions';
import { fetchSea } from './sea';

const arg = process.argv[2] ?? 'all';
const ids = arg === 'all' ? Object.keys(REGIONS) : [arg];
for (const id of ids) {
  const region = REGIONS[id];
  if (!region) throw new Error(`Unknown region ${id}`);
  console.log(`${region.name}:`);
  const path = `public/data/regions/${id}.json`;
  const file = JSON.parse(readFileSync(path, 'utf8'));
  const sea = await fetchSea(region);
  if (sea) file.sea = sea;
  else delete file.sea;
  writeFileSync(path, JSON.stringify(file));
  console.log(`  wrote ${path}`);
}
