// 平衡測試的重播：照 tests/fixtures/part4/battle-states.json 記錄的順序，把每場戰鬥開打前的存檔交給測試的 onBattle。
// 資料或引擎改了要重新產生（雜湊不同時直接失敗）。自動產生的檔案，不要直接修改。
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FIX = JSON.parse(readFileSync(new URL('../fixtures/part4/battle-states.json', import.meta.url), 'utf8'));
export const ROUTES_P4 = FIX.routes;
export const p4c1BossOf = (key) => (key.includes('theo') ? 'enc_p4c1_boss_t' : key.includes('herb') ? 'enc_p4c1_boss_h' : 'enc_p4c1_boss');
export const p4c2bBossOf = (key) => (key.includes('theo') ? null : key.includes('herb') ? 'enc_p4c2_b_boss_h' : 'enc_p4c2_b_boss');
export const p4c4BossOf = (key) => (key.includes('theo') ? 'enc_p4c4_boss_t' : key.includes('herb') ? 'enc_p4c4_boss_h' : 'enc_p4c4_boss');
export const p4c6BossOf = (key) => (key.includes('theo') ? 'enc_p4c6_boss_t' : key.includes('herb') ? 'enc_p4c6_boss_h' : 'enc_p4c6_boss');
export const p4c7FinalOf = (key, weak = false) => (weak ? 'enc_p4c7_final_waned' : key.includes('herb') ? 'enc_p4c7_final_h' : 'enc_p4c7_final');

const HASHED = (root) => {
  const walk = (rel, re) => {
    const abs = join(root, rel);
    if (!existsSync(abs)) return [];
    return readdirSync(abs, { withFileTypes: true }).filter((e) => !e.name.startsWith('.')).flatMap((e) => (e.isDirectory() ? walk(`${rel}/${e.name}`, re) : re.test(e.name) ? [`${rel}/${e.name}`] : []));
  };
  const files = new Set([...walk('web/data', /\.json$/), ...walk('web/src/core', /\.m?js$/)]);
  const queue = ['tests/lib/sim.js', 'tests/lib/policies.js', 'tools/lib/bundle.mjs', 'web/src/core/battle/engine.js', 'web/src/core/chapter.js', 'web/src/core/promotion.js', 'web/src/cloud/dream.js'];
  const seen = new Set();
  while (queue.length) {
    const f = queue.shift();
    if (seen.has(f)) continue;
    seen.add(f);
    if (!existsSync(join(root, f))) throw new Error(`雜湊要涵蓋的引擎檔案不存在：${f}`);
    files.add(f);
    const src = readFileSync(join(root, f), 'utf8');
    for (const m of src.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const parts = [];
      for (const seg of `${f.split('/').slice(0, -1).join('/')}/${m[1]}`.split('/')) { if (seg === '..') parts.pop(); else if (seg !== '.' && seg) parts.push(seg); }
      if (/\.m?js$/.test(parts.at(-1))) queue.push(parts.join('/'));
    }
  }
  return [...files].sort();
};
const dataHash = (root) => {
  const h = createHash('sha256');
  for (const f of HASHED(root)) { h.update(f); h.update('\0'); h.update(readFileSync(join(root, f))); h.update('\0'); }
  return h.digest('hex');
};

export function designContext4() { return {}; }
export function designContext() { return {}; }

export async function runPart4Sim(dataDir, opts = {}) {
  for (const k of ['routes', 'mutate', 'starts']) if (opts[k] !== undefined) throw new Error(`重播不支援 ${k}：只有記錄的路線與資料`);
  const unknown = Object.keys(opts).filter((k) => !['onBattle', 'quiet'].includes(k));
  if (unknown.length) throw new Error(`重播不支援的選項：${unknown.join('、')}`);
  if (join(dataDir) !== join(ROOT, 'web', 'data')) throw new Error(`重播只認這個 repo 的 web/data（收到 ${dataDir}）`);
  if (dataHash(ROOT) !== FIX.dataHash) throw new Error('tests/fixtures/part4/battle-states.json 和現在的資料或引擎對不上，要重新產生');
  for (const [route, encId, st] of FIX.battles) opts.onBattle?.(route, encId, structuredClone(st));
  return structuredClone(FIX.rows);
}

export async function loadEngine(pub = ROOT) {
  const imp = (p) => import(pathToFileURL(join(pub, p)).href);
  return {
    ...(await imp('tests/lib/sim.js')), ...(await imp('tests/lib/policies.js')), ...(await imp('web/src/core/battle/engine.js')),
    ...(await imp('web/src/core/chapter.js')), ...(await imp('web/src/core/promotion.js')), loadBundle: (await imp('tools/lib/bundle.mjs')).loadBundle,
  };
}
