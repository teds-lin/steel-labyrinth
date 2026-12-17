// 從私有企劃 repo 把「已開放」的章節資料複製到 web/data/（防劇透：沒列在 release.json 的章節一律不會出現在公開 repo）。
// 用法：npm run build:data   （企劃 repo 路徑可用環境變數 DESIGN_DIR 覆寫；輸出目錄可用 OUT_DIR 覆寫，測試用；
//       開放章節清單預設 tools/release.json，可用 RELEASE_FILE 指定另一份，例如在暫存目錄實測多章合併）
// 輸出前會遞迴剝除所有 `_` 開頭的私有欄位（見 lib/strip.mjs）。
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync, rmSync, copyFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { stripPrivate } from './lib/strip.mjs';
import { pngSize, pngChunks, PNG_IMAGE_CHUNKS } from './lib/png.mjs';

/** 對話頭像的尺寸（像素）：對話框上以 1 倍邏輯尺寸顯示，畫布 2 倍＝每格 2×2 實體像素。 */
const PORTRAIT_SIZE = 96;

const repo = resolve(new URL('..', import.meta.url).pathname);
const designDir = resolve(process.env.DESIGN_DIR || join(repo, '..', 'steel-labyrinth-design'));
const release = JSON.parse(readFileSync(resolve(process.env.RELEASE_FILE || join(repo, 'tools', 'release.json')), 'utf8'));
const out = resolve(process.env.OUT_DIR || join(repo, 'web', 'data'));

const fail = (msg) => { console.error(`✗ ${msg}`); process.exit(1); };
const readJson = (p) => {
  try { return JSON.parse(readFileSync(p, 'utf8')); } catch (e) { fail(`無法讀取 ${p}：${e.message}`); }
};
const jsonFiles = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).sort() : []);

if (!Array.isArray(release.unlocked) || release.unlocked.length === 0) fail('tools/release.json 的 unlocked 必須是非空陣列');
if (!existsSync(designDir)) fail(`找不到企劃 repo：${designDir}`);

// 合併各章的資料；同類資料 id 重複就中止（不靜默覆蓋）。
// 根層陣列檔（tiles、items、四個戰鬥檔）與資料夾（maps、story、lineages）。
const ROOT_FILES = ['tiles', 'items', 'characters', 'skills', 'enemies', 'encounters'];
const merged = Object.fromEntries([...ROOT_FILES, 'maps', 'story', 'lineages', 'portraits'].map((k) => [k, new Map()]));
let manifest = null;
const altStarts = []; // M8：其他起點（story/<章>/alt_starts.json），跟著章節一起開放
const lineageExts = []; // M8：譜系延伸檔（story/<章>/lineage_ext/<id>.json），所有章節讀完後才合併
const put = (kind, id, value, src) => {
  if (typeof id !== 'string' || !id) fail(`${src} 缺少 id`);
  if (merged[kind].has(id)) fail(`${kind} id 重複：${id}（${src}）`);
  merged[kind].set(id, value);
};

for (const chapter of release.unlocked) {
  const dir = join(designDir, 'story', chapter);
  if (!existsSync(dir)) fail(`找不到章節資料夾：${dir}`);
  for (const kind of ROOT_FILES) {
    const p = join(dir, `${kind}.json`);
    if (!existsSync(p)) continue;
    const rows = readJson(p);
    if (!Array.isArray(rows)) fail(`${p} 必須是陣列`);
    for (const row of rows) put(kind, row?.id, row, p);
  }
  for (const kind of ['maps', 'story', 'lineages']) {
    for (const f of jsonFiles(join(dir, kind))) {
      const p = join(dir, kind, f);
      const data = readJson(p);
      if (`${data.id}.json` !== f) fail(`${p} 的 id（${data.id}）必須與檔名一致`);
      put(kind, data.id, data, p);
    }
  }
  for (const f of jsonFiles(join(dir, 'lineage_ext'))) {
    const p = join(dir, 'lineage_ext', f);
    const data = readJson(p);
    if (data === null || typeof data !== 'object' || Array.isArray(data)) fail(`${p} 必須是物件`);
    if (`${data.id}.json` !== f) fail(`${p} 的 id（${data.id}）必須與檔名一致`);
    lineageExts.push({ p, data });
  }
  // M7 對話頭像：story/<章>/portraits.json ＋ portraits/<id>.png，跟著章節一起開放（未開放章節的角色長相不會出現在公開 repo）
  const pp = join(dir, 'portraits.json');
  if (existsSync(pp)) {
    const rows = readJson(pp);
    if (!Array.isArray(rows)) fail(`${pp} 必須是陣列`);
    for (const row of rows) {
      // id 也是檔名：先驗證，避免「../」之類的路徑把別章（未開放）的圖帶出來
      if (typeof row?.id !== 'string' || !/^[a-z0-9_]+$/.test(row.id)) fail(`頭像 id「${row?.id}」只能用小寫英數與底線（${pp}）`);
      const png = join(dir, 'portraits', `${row.id}.png`);
      if (!existsSync(png)) fail(`頭像 ${row.id} 缺少圖檔：${png}`);
      const buf = readFileSync(png);
      const size = pngSize(buf);
      if (!size || size.w !== PORTRAIT_SIZE || size.h !== PORTRAIT_SIZE) fail(`頭像 ${row.id} 必須是 ${PORTRAIT_SIZE}×${PORTRAIT_SIZE} 的 PNG（${png}）`);
      const chunks = pngChunks(buf);
      const extra = chunks ? chunks.filter((t) => !PNG_IMAGE_CHUNKS.has(t)) : ['（格式錯誤）'];
      if (extra.length) fail(`頭像 ${row.id} 夾帶影像以外的區塊 ${[...new Set(extra)].join('、')}，請重新輸出（${png}）`);
      if (!Array.isArray(row.speakers) || row.speakers.length === 0 || row.speakers.some((x) => typeof x !== 'string' || !x)) fail(`頭像 ${row?.id} 的 speakers 必須是非空字串陣列（${pp}）`);
      put('portraits', row.id, { ...row, _png: png }, pp);
    }
  }
  // M8：其他起點（標題畫面的「從第二部開始」之類）寫在起點那一章的 alt_starts.json；章節沒開放就不會出現
  const ap = join(dir, 'alt_starts.json');
  if (existsSync(ap)) {
    const rows = readJson(ap);
    if (!Array.isArray(rows)) fail(`${ap} 必須是陣列`);
    altStarts.push(...rows);
  }
  // manifest 只取有 manifest.json 的章節；起始點以第一個提供 manifest 的開放章節為準（新遊戲從最早的章節開始）。
  const mp = join(dir, 'manifest.json');
  if (existsSync(mp) && !manifest) manifest = readJson(mp);
}
if (!manifest) fail('沒有任何章節提供 manifest.json');

// M8：最後一個開放章節的「繼續」接的是還沒開放的下一章，拿掉（引擎本來就不顯示，這裡是不讓未開放章節的地圖、對話 id 留在公開資料裡）
const lastCh = release.unlocked[release.unlocked.length - 1];
const lastStory = merged.story.get(lastCh);
if (!lastStory) fail(`最後一個開放章節「${lastCh}」沒有同名的 story（story/${lastCh}/story/${lastCh}.json）`);
if (lastStory?.end_screen?.continue !== undefined) {
  // 有 continue 的結束畫面一定要寫副標；拿掉之後 check-data 就看不到 continue 了，所以在這裡先檢查（同 validate 的規則）
  const sub = lastStory.end_screen.subtitle;
  if (typeof sub !== 'string' || sub === '') fail(`「${lastCh}」的 end_screen.subtitle 必須是非空字串（有 continue 的章節結束畫面一定要寫）`);
  const { continue: _drop, ...rest } = lastStory.end_screen;
  merged.story.set(lastCh, { ...lastStory, end_screen: rest });
}
// M9：其他開放章節的「繼續」接的地圖、對話一定要也在開放章節裡（release.json 的順序寫錯時，中間章節的繼續會帶出未開放章節的 id；
// 直接中止並指名章節，不輸出）
{
  const dialogueIds = new Set([...merged.story.values()].flatMap((st) => (Array.isArray(st?.dialogues) ? st.dialogues : []).map((d) => d?.id)));
  // 每一份 story 都看（同一個章節資料夾可能有不只一份），只有最後一章同名的那份上面已經拿掉
  for (const [ch, st] of merged.story) {
    if (ch === lastCh) continue;
    const c = st?.end_screen?.continue;
    if (c === undefined) continue;
    for (const t of [c, ...(Array.isArray(c?.alt) ? c.alt : [])]) {
      if (typeof t?.map === 'string' && !merged.maps.has(t.map)) fail(`「${ch}」的 end_screen.continue 接到沒開放（或不存在）的地圖「${t.map}」；release.json 的章節順序對嗎？`);
      if (typeof t?.dialogue === 'string' && !dialogueIds.has(t.dialogue)) fail(`「${ch}」的 end_screen.continue 接到沒開放（或不存在）的對話「${t.dialogue}」；release.json 的章節順序對嗎？`);
    }
  }
}

// M8 譜系延伸檔：後面的章節替既有譜系加階位，章節沒開放就不會出現在公開 repo。
// 只能加 ranks（不可和已有的階位重複）、weave_at／resonance_events（取聯集）、show_resonance（主角走到這條譜系時 HUD 顯示共鳴度）；
// 其他欄位一律中止（`_` 開頭的私有欄位除外）。
const EXT_KEYS = new Set(['id', 'ranks', 'weave_at', 'resonance_events', 'show_resonance']);
for (const { p, data } of lineageExts) {
  const extra = Object.keys(data).filter((k) => !k.startsWith('_') && !EXT_KEYS.has(k));
  if (extra.length) fail(`${p}：延伸檔不能有欄位 ${extra.join('、')}（只能有 ranks、weave_at、resonance_events、show_resonance）`);
  if (!Object.keys(data).some((k) => k !== 'id' && !k.startsWith('_'))) fail(`${p}：延伸檔沒有任何要合併的欄位`);
  const lin = merged.lineages.get(data.id);
  if (!lin) fail(`${p}：lineage_ext 的譜系「${data.id}」不在任何開放章節的 lineages 裡`);
  const next = { ...lin };
  for (const k of ['ranks', 'weave_at', 'resonance_events']) {
    if (data[k] !== undefined && !Array.isArray(data[k])) fail(`${p}：${k} 必須是陣列`);
    // 基礎譜系寫錯（不是陣列）時不要被合併蓋掉，讓錯誤留給作者看見
    if (data[k] !== undefined && lin[k] !== undefined && !Array.isArray(lin[k])) fail(`${p}：基礎譜系「${data.id}」的 ${k} 不是陣列，無法合併`);
  }
  if (data.show_resonance !== undefined) {
    if (typeof data.show_resonance !== 'boolean') fail(`${p}：show_resonance 必須是 true/false`);
    next.show_resonance = data.show_resonance;
  }
  if (data.ranks) {
    const have = new Set((Array.isArray(lin.ranks) ? lin.ranks : []).map((r) => r?.rank));
    for (const r of data.ranks) if (have.has(r?.rank)) fail(`${p}：譜系「${data.id}」已經有 rank ${r?.rank}`);
    next.ranks = [...(Array.isArray(lin.ranks) ? lin.ranks : []), ...data.ranks];
  }
  const union = (a, b) => [...new Set([...(a ?? []), ...b])];
  if (data.weave_at) next.weave_at = union(lin.weave_at, data.weave_at);
  if (data.resonance_events) next.resonance_events = union(lin.resonance_events, data.resonance_events);
  merged.lineages.set(data.id, next);
}

// 頭像的講者檢查（寫出前就檢查，失敗時不會清掉 web/data）：
// 1. 同一個講者只能對到一張。
// 2. 每個講者都要真的出現在已開放章節的劇情裡：未開放章節才出現的稱呼（例如揭露身分後的名字）
//    寫進早期章節的 portraits.json 時，會跟著早期章節公開，所以一律擋下。
const openSpeakers = new Set();
for (const story of merged.story.values()) {
  for (const dlg of Array.isArray(story?.dialogues) ? story.dialogues : []) {
    for (const node of Array.isArray(dlg?.nodes) ? dlg.nodes : []) if (typeof node?.speaker === 'string') openSpeakers.add(node.speaker);
  }
}
const speakerOwner = new Map();
for (const row of merged.portraits.values()) {
  for (const sp of row.speakers) {
    if (speakerOwner.has(sp)) fail(`講者「${sp}」同時對到頭像 ${speakerOwner.get(sp)} 和 ${row.id}`);
    if (!openSpeakers.has(sp)) fail(`頭像 ${row.id} 的講者「${sp}」沒有出現在已開放章節的劇情裡（可能是未開放章節才有的稱呼，或是寫錯）`);
    speakerOwner.set(sp, row.id);
  }
}

// 寫出前清空 web/data/，確保舊的（可能是未開放的）檔案不會殘留。
rmSync(out, { recursive: true, force: true });
for (const kind of ['maps', 'story', 'lineages']) mkdirSync(join(out, kind), { recursive: true });
const write = (p, data) => writeFileSync(join(out, p), JSON.stringify(stripPrivate(data), null, 2) + '\n');

for (const kind of ROOT_FILES) write(`${kind}.json`, [...merged[kind].values()]);
for (const kind of ['maps', 'story', 'lineages']) for (const [id, data] of merged[kind]) write(`${kind}/${id}.json`, data);
write('portraits.json', [...merged.portraits.values()]);
if (merged.portraits.size) mkdirSync(join(out, 'portraits'), { recursive: true });
for (const row of merged.portraits.values()) copyFileSync(row._png, join(out, 'portraits', `${row.id}.png`));
const { alt_starts: _ignored, ...manifestBase } = manifest; // 其他起點只從開放章節的 alt_starts.json 來，manifest.json 本身寫的一律不用
write('manifest.json', {
  ...manifestBase,
  ...(altStarts.length ? { alt_starts: altStarts } : {}),
  chapters: [...release.unlocked],
  files: { maps: [...merged.maps.keys()], story: [...merged.story.keys()], lineages: [...merged.lineages.keys()] },
});
console.log(`✓ 已輸出 ${release.unlocked.join('、')} 到 ${out}（地圖 ${merged.maps.size}、劇情 ${merged.story.size}、道具 ${merged.items.size}、頭像 ${merged.portraits.size}）`);
