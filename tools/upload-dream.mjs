#!/usr/bin/env node
// 把夢客人設、詞表與預寫台詞轉成 D1 的 SQL（docs/API.md「鐘塔之夢」的「私有資料上傳」）。
//
//   node tools/upload-dream.mjs --out /tmp/dream.sql [--personas <dir>] [--lexicon <file>] [--blocklist <file>] [--story <dir>] [--config <wrangler.toml>] [--apply-local | --apply-remote]
//
// - 人設：私有 repo 的 dream/personas/*.json（**只讀 .json**；同一個資料夾的 README-internal.md 等內部筆記寫著劇情真相，絕不讀入）。
// - 詞表：私有 repo 的 dream/lexicon.json（tools/gen-dream-lexicon.mjs 產生，禁止手改）。
// - 拒絕清單：私有 repo 的 dream/blocklist.json（不雅、仇恨、自我傷害、政治與統戰用語；docs/API.md「鐘塔之夢 修訂 1」D）。
//   沒有指定 --blocklist 時取人設資料夾的上一層的 blocklist.json（私有 repo：dream/blocklist.json；測試 fixtures：fixtures/dream/blocklist.json）。
// - 預寫台詞：公開的 web/data/story/*.json 的 guests[].scripted，依夢客 id 合併進人設（伺服器改用預寫台詞時需要）。
// - 輸出的 SQL 含人設與詞表，**不可以寫進公開 repo**（本工具會拒絕）。
// - --apply-local：用 `wrangler d1 execute --local` 寫進本機 D1（wrangler dev 用）。
// - --apply-remote：**只印出指令，不執行**（部署時由維護者自己執行）。
import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertOutsideRepo, REPO_ROOT } from './gen-dream-lexicon.mjs';
import { DEFAULT_NAME } from '../web/src/core/name.js';
import { compileBlocklist } from '../worker/src/dreamcheck.js';

const DESIGN = resolve(REPO_ROOT, '..', 'steel-labyrinth-design');
export const DEFAULTS = {
  personasDir: join(DESIGN, 'dream', 'personas'),
  lexiconPath: join(DESIGN, 'dream', 'lexicon.json'),
  storyDir: join(REPO_ROOT, 'web', 'data', 'story'),
};
/** D1 單一 SQL 敘述的長度上限是 100,000 bytes（Cloudflare D1 limits 的 100 KB 是十進位，不是 102,400）；量整條敘述的 UTF-8 bytes，不是逐行。 */
export const MAX_STATEMENT_BYTES = 100_000;
/** 到這個長度就提醒（還能上傳，但快滿了）。 */
export const WARN_STATEMENT_BYTES = 97_000;
/** 一條敘述的長度：超過上限丟錯；到提醒線回傳一句提醒，否則回傳 null。label 只放夢客 id 或資料表名稱，不放內容。 */
export function statementSizeWarning(statement, label) {
  const bytes = Buffer.byteLength(statement, 'utf8');
  const n = (x) => x.toLocaleString('en-US');
  if (bytes > MAX_STATEMENT_BYTES) throw new Error(`${label} 的 SQL 敘述 ${n(bytes)} bytes，超過 D1 的單一敘述上限 100 KB（${n(MAX_STATEMENT_BYTES)} bytes；人設或詞表太大）`);
  return bytes >= WARN_STATEMENT_BYTES ? `${label} 的 SQL 敘述 ${n(bytes)} bytes，快到 D1 的單一敘述上限（${n(MAX_STATEMENT_BYTES)} bytes）` : null;
}
const ID_RE = /^[a-z0-9_]{1,32}$/;
const PERSONA_FIELDS = ['id', 'name', 'persona', 'speech_examples', 'knowledge', 'deflect_topics', 'leak_markers', 'boundaries'];
/** 選填欄位：knowledge_reset_at（章節 id 陣列）——知識卡與迴避主題從這些章節重新起算（worker/src/dream.js 的 chapterWindow）。 */
const OPTIONAL_FIELDS = ['knowledge_reset_at', 'knowledge_when'];
/** knowledge_when 的旗標名稱格式（worker/src/dream.js 的 FLAG_RE）。 */
const FLAG_NAME_RE = /^[a-z0-9_]{1,64}$/;
/** knowledge_when 的條件：{ flag } / { not_flag } / { all: [...] } / { any: [...] }，一個物件只能有一個鍵。回傳錯誤訊息或 null。 */
function condProblem(c, depth = 0) {
  if (depth > 8) return '條件巢狀太深';
  if (!isObj(c)) return '條件必須是物件';
  const keys = Object.keys(c);
  if (keys.length !== 1) return '一個條件物件只能有一個鍵（flag、not_flag、all、any）';
  const [k] = keys;
  if (k === 'flag' || k === 'not_flag') return typeof c[k] === 'string' && FLAG_NAME_RE.test(c[k]) ? null : `${k} 必須是旗標名稱（[a-z0-9_]）`;
  if (k === 'all' || k === 'any') {
    if (!Array.isArray(c[k]) || c[k].length === 0) return `${k} 必須是至少一項的條件陣列`;
    for (const x of c[k]) { const e = condProblem(x, depth + 1); if (e) return e; }
    return null;
  }
  return `不認得的條件「${k}」`;
}
const SCRIPTED_REQUIRED = ['greeting', 'fallback', 'quota', 'filtered'];
/** 主角的預設名字（雷恩・葛雷 → 雷恩、葛雷）：人設裡出現就報錯——提示詞不得帶玩家真名，鐘塔裡一律叫「十二點」。 */
const HERO_NAME_PARTS = [...new Set([DEFAULT_NAME, ...DEFAULT_NAME.split(/[・·\s]/)].filter((s) => s.length >= 2))];

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const nonEmptyStr = (v) => typeof v === 'string' && v.trim().length > 0;
const strArray = (v, { min = 1 } = {}) => Array.isArray(v) && v.length >= min && v.every(nonEmptyStr);

/** 驗證一份人設；有問題就丟錯，訊息列出檔名與所有欄位問題。 */
export function validatePersona(p, file) {
  const problems = [];
  if (!isObj(p)) throw new Error(`${file}：內容不是 JSON 物件`);
  for (const f of PERSONA_FIELDS) if (!Object.hasOwn(p, f)) problems.push(`缺欄位 ${f}`);
  for (const f of Object.keys(p)) if (!PERSONA_FIELDS.includes(f) && !OPTIONAL_FIELDS.includes(f)) problems.push(`未知欄位 ${f}（打錯字？不會上傳）`);
  if (Object.hasOwn(p, 'id')) {
    if (typeof p.id !== 'string' || !ID_RE.test(p.id)) problems.push('id 必須符合 [a-z0-9_]{1,32}');
    else if (`${p.id}.json` !== file.split(/[\\/]/).pop()) problems.push(`id（${p.id}）必須和檔名相同`);
  }
  for (const f of ['name', 'persona', 'boundaries']) if (Object.hasOwn(p, f) && !nonEmptyStr(p[f])) problems.push(`${f} 必須是非空字串`);
  for (const f of ['speech_examples', 'leak_markers']) if (Object.hasOwn(p, f) && !strArray(p[f])) problems.push(`${f} 必須是至少一項的字串陣列`);
  if (Object.hasOwn(p, 'deflect_topics')) {
    // 修訂 1 E：依章節分層 { "chapter3": ["……"] }（伺服器只取到判定的章節為止）
    if (!isObj(p.deflect_topics)) problems.push('deflect_topics 必須是物件（章節 → 字串陣列），依章節分層');
    else {
      for (const [ch, list] of Object.entries(p.deflect_topics)) {
        if (!ID_RE.test(ch)) problems.push(`deflect_topics 的章節鍵「${ch}」格式錯誤`);
        if (!strArray(list, { min: 0 })) problems.push(`deflect_topics.${ch} 必須是字串陣列`);
      }
    }
  }
  if (Object.hasOwn(p, 'knowledge')) {
    if (!isObj(p.knowledge)) problems.push('knowledge 必須是物件（章節 → 字串陣列）');
    else {
      for (const [ch, cards] of Object.entries(p.knowledge)) {
        if (!ID_RE.test(ch)) problems.push(`knowledge 的章節鍵「${ch}」格式錯誤`);
        if (!strArray(cards, { min: 0 })) problems.push(`knowledge.${ch} 必須是字串陣列`);
      }
    }
  }
  if (Object.hasOwn(p, 'knowledge_when')) {
    const kw = p.knowledge_when;
    if (!isObj(kw)) problems.push('knowledge_when 必須是物件（章節 → [{ if, text }]）');
    else {
      for (const [ch, list] of Object.entries(kw)) {
        if (!ID_RE.test(ch)) problems.push(`knowledge_when 的章節鍵「${ch}」格式錯誤`);
        if (!Array.isArray(list)) { problems.push(`knowledge_when.${ch} 必須是陣列`); continue; }
        list.forEach((e, i) => {
          const where = `knowledge_when.${ch}[${i}]`;
          if (!isObj(e)) { problems.push(`${where} 必須是 { if, text }`); return; }
          for (const k of Object.keys(e)) if (k !== 'if' && k !== 'text') problems.push(`${where} 有未知欄位 ${k}`);
          if (!nonEmptyStr(e.text)) problems.push(`${where}.text 必須是非空字串`);
          if (!Object.hasOwn(e, 'if')) problems.push(`${where} 缺 if`);
          else { const err = condProblem(e.if); if (err) problems.push(`${where}.if：${err}`); }
        });
      }
    }
  }
  if (Object.hasOwn(p, 'knowledge_reset_at')) {
    const r = p.knowledge_reset_at;
    if (!Array.isArray(r) || r.length === 0 || !r.every((x) => typeof x === 'string' && ID_RE.test(x))) {
      problems.push('knowledge_reset_at 必須是至少一項的章節鍵陣列（[a-z0-9_]）');
    } else {
      if (new Set(r).size !== r.length) problems.push('knowledge_reset_at 有重複的章節');
      for (const ch of r) {
        const cards = isObj(p.knowledge) ? p.knowledge[ch] : undefined;
        if (!strArray(cards)) problems.push(`knowledge_reset_at 的「${ch}」沒有知識卡：重設後提示詞會沒有任何背景知識，請在 knowledge.${ch} 寫基本設定`);
      }
    }
  }
  const text = JSON.stringify(p);
  for (const n of HERO_NAME_PARTS) {
    if (text.includes(n)) problems.push(`含主角的名字「${n}」：提示詞不得帶玩家真名，鐘塔裡一律稱主角為「十二點」`);
  }
  if (problems.length) throw new Error(`${file}：${problems.join('；')}`);
  return p;
}

/** 讀人設資料夾：只讀一般檔案、副檔名正好是 .json 的檔案（依檔名排序）。回傳 [{ file, persona }]。 */
export function readPersonas(dir) {
  const files = readdirSync(dir).filter((f) => f.endsWith('.json') && statSync(join(dir, f)).isFile()).sort();
  return files.map((file) => {
    let obj;
    try {
      obj = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    } catch (e) {
      throw new Error(`${file}：JSON 無法解析（${e.message}）`);
    }
    return { file, persona: validatePersona(obj, file) };
  });
}

/** 公開 story 的預寫台詞：Map<夢客 id, scripted>。 */
/**
 * 預寫台詞：guests[].scripted 依夢客 id 收集。
 * M5（故事聖經 0.7）：每章的 story 各有一份完整的 guests，同一夢客出現在多章時，取**章節順序最早**的一份
 * （雲端只存一份；用最早的，才不會把後面章節的台詞送給還在前面章節的玩家）。
 * 章節順序：opts.chapters，否則讀 storyDir 上一層的 manifest.json 的 chapters；都沒有時依檔名排序。
 * 同一個 story 檔裡重複定義同一夢客 → 錯誤。
 */
export function readScripted(storyDir, opts = {}) {
  const out = new Map();
  for (const [id, byChapter] of readScriptedByChapter(storyDir, opts)) out.set(id, Object.values(byChapter)[0]);
  return out;
}

/** 章節順序：opts.chapters → storyDir 上一層 manifest.json 的 chapters → null（不知道）。 */
function chapterOrder(storyDir, opts = {}) {
  if (Array.isArray(opts.chapters)) return opts.chapters;
  try {
    const m = JSON.parse(readFileSync(join(storyDir, '..', 'manifest.json'), 'utf8'));
    if (Array.isArray(m?.chapters)) return m.chapters;
  } catch { /* 沒有 manifest */ }
  return null;
}

/** story 檔依章節順序排好（chapterOrder；不知道順序時依檔名）。 */
function storiesInOrder(storyDir, opts = {}) {
  const chapters = chapterOrder(storyDir, opts);
  const stories = readdirSync(storyDir).filter((x) => x.endsWith('.json')).sort()
    .map((f) => ({ f, story: JSON.parse(readFileSync(join(storyDir, f), 'utf8')) }));
  const rank = (s) => {
    const i = chapters ? chapters.indexOf(s.story?.id) : -1;
    return i >= 0 ? i : Number.MAX_SAFE_INTEGER;
  };
  return stories.sort((a, b) => rank(a) - rank(b)); // 穩定排序：不在清單內的維持檔名順序、排在最後
}

/**
 * M5：每章各自的預寫台詞。回傳 Map：夢客 id → { 章節 id: scripted }（物件鍵依章節順序）。
 * Worker 依玩家宣稱的章節取「CHAPTERS 順序中 ≤ 該章、最近的一份」（DATA-FORMAT 補充：當章沒有就往前一章找）。
 * 同一個 story 檔裡重複定義同一夢客 → 錯誤。
 */
export function readScriptedByChapter(storyDir, opts = {}) {
  const out = new Map();
  for (const { f, story } of storiesInOrder(storyDir, opts)) {
    const here = new Set();
    const chapter = typeof story?.id === 'string' && story.id ? story.id : f.replace(/\.json$/, '');
    for (const g of Array.isArray(story?.guests) ? story.guests : []) {
      if (!isObj(g) || typeof g.id !== 'string') continue;
      if (here.has(g.id)) throw new Error(`夢客 ${g.id} 的預寫台詞在同一個 story 檔重複定義（${f}）`);
      here.add(g.id);
      if (!out.has(g.id)) out.set(g.id, {});
      out.get(g.id)[chapter] = isObj(g.scripted) ? g.scripted : {};
    }
  }
  return out;
}

/**
 * 每章的預寫台詞只留有變的：和前一份一模一樣、又在同一個起算範圍（knowledge_reset_at）裡的不存。人設那一條 SQL 敘述有長度上限，重複的台詞佔掉不少。
 * Worker 的 scriptedLine 找不到當章時，本來就會在同一個起算範圍裡往前找最近的一份，所以讀出來的台詞不變；重設點之後的第一份一定留著。
 * 不知道章節順序、或重設點不在清單裡，就原樣回傳（算不準範圍，不省）。
 */
export function slimScripted(byChapter, { chapters = null, resetAt = [] } = {}) {
  const at = (ch) => chapters.indexOf(ch);
  if (!Array.isArray(chapters) || !resetAt.every((r) => at(r) >= 0)) return byChapter;
  const out = {};
  let last = null;
  for (const [chapter, sc] of Object.entries(byChapter)) {
    const i = at(chapter);
    const from = Math.max(0, ...resetAt.map(at).filter((r) => r <= i));
    const text = JSON.stringify(sc);
    if (i >= 0 && last && last.i < i && last.from === from && last.text === text) continue;
    out[chapter] = sc;
    last = i >= 0 ? { i, from, text } : null;
  }
  return out;
}

/** 詞表檔：檢查檔頭與格式。 */
export function readLexicon(path) {
  const lex = JSON.parse(readFileSync(path, 'utf8'));
  const problems = [];
  if (!isObj(lex)) throw new Error(`${path}：不是 JSON 物件`);
  for (const f of ['source', 'source_sha256', 'generated_at', 'DO_NOT_EDIT']) if (!nonEmptyStr(lex[f])) problems.push(`缺檔頭 ${f}`);
  if (!Array.isArray(lex.chars) || !lex.chars.every((c) => typeof c === 'string' && [...c].length === 1)) problems.push('chars 必須是單一字元的陣列');
  if (!Array.isArray(lex.words) || !lex.words.every(nonEmptyStr)) problems.push('words 必須是字串陣列');
  if (problems.length) throw new Error(`${path}：${problems.join('；')}`);
  return lex;
}

/** 拒絕清單檔：能編譯（{ categories: { 分類: [詞…] }, exceptions? }）而且至少一個詞。 */
export function readBlocklist(path) {
  let raw;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    throw new Error(`${path}：拒絕清單讀不到或 JSON 無法解析（${e.message}）`);
  }
  let compiled;
  try {
    compiled = compileBlocklist(raw);
  } catch (e) {
    throw new Error(`${path}：${e.message}`);
  }
  if (compiled.terms.length === 0) throw new Error(`${path}：拒絕清單沒有任何詞`);
  return raw;
}

const sqlStr = (s) => `'${String(s).replace(/'/g, "''")}'`;

/** 產生 SQL：先 upsert 全部夢客與詞表，再刪除這次沒有上傳的舊夢客（不會有空窗）。回傳 { sql, guests, warnings }（warnings：快到長度上限的敘述）。 */
export function buildDreamSql({ personasDir = DEFAULTS.personasDir, lexiconPath = DEFAULTS.lexiconPath, blocklistPath = null, storyDir = DEFAULTS.storyDir, chapters = null, now = Math.floor(Date.now() / 1000) } = {}) {
  const personas = readPersonas(personasDir);
  if (personas.length === 0) throw new Error(`${personasDir} 裡沒有任何人設（*.json）`);
  const blocklist = readBlocklist(blocklistPath ?? join(dirname(resolve(personasDir)), 'blocklist.json'));
  const order = chapterOrder(storyDir, chapters ? { chapters } : {});
  const byChapter = readScriptedByChapter(storyDir, chapters ? { chapters } : {});
  const lexicon = readLexicon(lexiconPath);
  const statements = [];
  for (const { persona: p } of personas) {
    const all = byChapter.get(p.id);
    if (!all || Object.keys(all).length === 0) throw new Error(`夢客 ${p.id} 在 ${storyDir} 找不到預寫台詞（guests[].scripted）`);
    const clean = (sc) => Object.fromEntries(Object.entries(sc).filter(([, v]) => strArray(v)));
    const every = {};
    for (const [chapter, sc] of Object.entries(all)) {
      for (const k of SCRIPTED_REQUIRED) {
        if (!strArray(sc[k])) throw new Error(`夢客 ${p.id} 在 ${chapter} 的預寫台詞缺 ${k}（必須是至少一句的字串陣列）`);
      }
      every[chapter] = clean(sc);
    }
    // scripted：章節順序最早的一份（舊版 Worker 與找不到章節時的預設）；scripted_by_chapter：每章一份、只留有變的，Worker 依玩家章節取用
    const data = { ...p, scripted: Object.values(every)[0], scripted_by_chapter: slimScripted(every, { chapters: order, resetAt: p.knowledge_reset_at ?? [] }) };
    statements.push(`INSERT INTO dream_personas (id, data, updated_at) VALUES (${sqlStr(p.id)}, ${sqlStr(JSON.stringify(data))}, ${now})
  ON CONFLICT (id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at;`);
  }
  const ids = personas.map(({ persona }) => sqlStr(persona.id)).join(', ');
  statements.push(`DELETE FROM dream_personas WHERE id NOT IN (${ids});`);
  const lexSha = createHash('sha256').update(JSON.stringify(lexicon)).digest('hex');
  statements.push(`INSERT INTO dream_lexicon (id, data, source_sha256, updated_at) VALUES ('main', ${sqlStr(JSON.stringify(lexicon))}, ${sqlStr(lexicon.source_sha256)}, ${now})
  ON CONFLICT (id) DO UPDATE SET data = excluded.data, source_sha256 = excluded.source_sha256, updated_at = excluded.updated_at;`);
  const blockText = JSON.stringify(blocklist);
  statements.push(`INSERT INTO dream_blocklist (id, data, sha256, updated_at) VALUES ('main', ${sqlStr(blockText)}, ${sqlStr(createHash('sha256').update(blockText).digest('hex'))}, ${now})
  ON CONFLICT (id) DO UPDATE SET data = excluded.data, sha256 = excluded.sha256, updated_at = excluded.updated_at;`);
  const labels = [...personas.map(({ persona }) => `夢客 ${persona.id}`), '刪除舊夢客', '詞表', '拒絕清單'];
  const warnings = statements.map((st, i) => statementSizeWarning(st, labels[i])).filter(Boolean);
  const header = `-- 由 tools/upload-dream.mjs 產生（${new Date(now * 1000).toISOString()}）。含私有的人設、詞表與拒絕清單：不可放進公開 repo。\n-- 詞表內容 sha256 ${lexSha}；來源 lexicon.yaml sha256 ${lexicon.source_sha256}\n`;
  return { sql: `${header}${statements.join('\n')}\n`, guests: personas.map(({ persona }) => persona.id), warnings };
}

function parseArgs(argv) {
  const a = { personasDir: DEFAULTS.personasDir, lexiconPath: DEFAULTS.lexiconPath, blocklistPath: null, storyDir: DEFAULTS.storyDir, out: null, local: false, remote: false, config: 'worker/wrangler.toml' };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--personas') a.personasDir = argv[++i];
    else if (k === '--lexicon') a.lexiconPath = argv[++i];
    else if (k === '--blocklist') a.blocklistPath = argv[++i];
    else if (k === '--story') a.storyDir = argv[++i];
    else if (k === '--out') a.out = argv[++i];
    else if (k === '--apply-local') a.local = true;
    else if (k === '--apply-remote') a.remote = true;
    else if (k === '--config') a.config = argv[++i];
    else throw new Error(`不認得的參數：${k}`);
  }
  if (!a.out) throw new Error('請用 --out 指定 SQL 的輸出路徑（不可在公開 repo 裡，例如 /tmp/steel-labyrinth-dream.sql）');
  return a;
}

function main() {
  try {
    const a = parseArgs(process.argv.slice(2));
    assertOutsideRepo(a.out, 'SQL（含人設、詞表與拒絕清單）');
    const { sql, guests, warnings } = buildDreamSql(a);
    for (const w of warnings) console.warn(`⚠ ${w}`);
    mkdirSync(dirname(resolve(a.out)), { recursive: true });
    writeFileSync(a.out, sql);
    console.log(`已寫出 ${a.out}：夢客 ${guests.join('、')}`);
    const cmd = ['wrangler', 'd1', 'execute', 'steel-labyrinth', '--config', a.config, '--file', a.out];
    if (a.local) {
      const r = spawnSync('npx', [...cmd.slice(0, 4), '--local', ...cmd.slice(4)], { cwd: REPO_ROOT, stdio: 'inherit' });
      if (r.status !== 0) throw new Error('wrangler d1 execute --local 失敗');
      console.log('已寫進本機 D1（wrangler dev 使用的 .wrangler/state）。');
    }
    if (a.remote) {
      console.log('正式環境請自行執行（本工具不會自動執行）：');
      console.log(`  npx wrangler d1 execute steel-labyrinth --remote --config ${a.config} --file ${a.out}`);
    }
  } catch (e) {
    console.error(`upload-dream：${e.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
