// 《鋼鐵迷都》雲端存檔 Worker（Cloudflare Worker＋D1＋Workers AI）。規格：docs/API.md（與前文衝突時以最後的修訂為準，目前是「修訂 4b」；
// M4 鐘塔之夢：Turnstile、夢境通行證、夢客對話，見 turnstile.js、dream.js）。
// 安全重點：SQL 一律參數綁定；權杖與轉移碼由客戶端產生、伺服器只存雜湊、低熵秘密拒收；權杖用常數時間比較；
// IP 只以「每日鹽＋IP（IPv6 取 /64，另加 /48 一層）」雜湊當限流 key；已登入寫入有每位玩家的保留通道；不在允許清單的 Origin 一律 403；POST／PUT 必須是 JSON（415）；
// 超過限流不寫入 D1；錯誤回應不含內部細節；body 先看 content-length、讀取時再實際限制大小。
import { recordPurgeRun } from './purge-runs.js';
import {
  HttpError, badRequest, jsonResponse, errorResponse, internalError, readJson, isPlainObject,
  checkOrigin, withCors, requireJsonContentType, MESSAGES,
} from './http.js';
import {
  normalizeTransferCode, isTokenFormat, sha256Hex, timingSafeEqualHex, transferHash, ipBucketKey, isIpv6Source,
  isAcceptableToken, isAcceptableTransferCode,
} from './codes.js';
import {
  hitAll, tryHitAll, assertBelow, below, dayWindow, limitOf, purgeExpired, rateLimited, WINDOW_SEC,
  PLAYER_BUCKET_KINDS, PLAYER_FIXED_ROWS, MAX_SAVE_SLOTS,
} from './ratelimit.js';
import { buildSummary, DATA_LIMIT } from './summary.js';
import { MeteredDb } from './db.js';
import { verifyTurnstile } from './turnstile.js';
import { signPass, passTtlOf, remainingToday, chat as dreamChat } from './dream.js';

const SLOT_COUNT = MAX_SAVE_SLOTS;
const LAST_SEEN_GRANULARITY = 86400; // last_seen 一天最多更新一次，省 D1 寫入額度
const INACTIVE_SEC = 180 * 86400; // Cron：超過 180 天未登入的玩家連同資料刪除
const EMPTY_ACCOUNT_SEC = 7 * 86400; // Cron：建立（created_at）超過 7 天、沒有存檔也沒有通關紀錄的玩家刪除，不看 last_seen（修訂 4 第 2 節、修訂 5a）
const STATS_TTL = 60;

const nowSec = () => Math.floor(Date.now() / 1000);

function requirePepper(env) {
  const p = env.TRANSFER_PEPPER;
  if (typeof p !== 'string' || p.length === 0) throw new Error('TRANSFER_PEPPER 未設定');
  return p;
}

const uniqueViolation = (e) => {
  const m = /UNIQUE constraint failed: ([\w.]+)/i.exec(String(e?.message ?? e));
  return m ? m[1] : null;
};
/** 客戶端產生的秘密和既有雜湊撞到（實際上幾乎不會發生）→ 409，客戶端換一組重送。 */
const secretConflict = () => new HttpError(409, 'conflict', { message: MESSAGES.secret_conflict });

/** 轉移碼欄位：必須是字串且正規化後是 8 個合法字元；否則 null。 */
const codeField = (v) => (typeof v === 'string' ? normalizeTransferCode(v) : null);

// ---------- 驗證 ----------
const BEARER_RE = /^Bearer ([A-Za-z0-9_-]{43})$/i;

/** 驗證 Authorization 權杖，回傳 { player_id, transfer_hash }；失敗丟 401。 */
async function authenticate(request, env, now) {
  const m = BEARER_RE.exec(request.headers.get('authorization') ?? '');
  if (!m) throw new HttpError(401, 'unauthorized');
  const hash = await sha256Hex(m[1]);
  const row = await env.DB.prepare('SELECT player_id, token_hash, transfer_hash, last_seen FROM players WHERE token_hash = ?')
    .bind(hash).first();
  if (!row || !timingSafeEqualHex(row.token_hash, hash)) throw new HttpError(401, 'unauthorized');
  if (now - row.last_seen >= LAST_SEEN_GRANULARITY) {
    await env.DB.prepare('UPDATE players SET last_seen = ? WHERE player_id = ?').bind(now, row.player_id).run();
  }
  return row;
}

function parseSlot(raw) {
  if (!/^[1-9]$/.test(raw)) throw badRequest();
  const slot = Number(raw);
  if (slot > SLOT_COUNT) throw badRequest();
  return slot;
}

/** If-Match 的版本號：接受 "3"、3、W/"3"；其他格式 → 400。 */
function parseIfMatch(value) {
  const m = /^(?:W\/)?(?:"([1-9]\d{0,14})"|([1-9]\d{0,14}))$/.exec(value.trim());
  if (!m) throw badRequest();
  return Number(m[1] ?? m[2]);
}

/**
 * 已登入寫入（PUT、DELETE、clear、rotate）的限流（修訂 3、修訂 4 第 1 節、修訂 4b 第 1 節）：
 * - 一律先受同一玩家的端點限制（RL_WRITE／RL_CLEAR／RL_ROTATE_PER_HOUR）。
 * - 保留通道：同一玩家每小時的前 RL_RESERVED_PER_HOUR 次寫入（四種合計）不受全域每小時上限，
 *   改計入全域每日預算 RL_WRITE_GLOBAL_PER_DAY——攻擊者灌滿全域每小時上限時，正常玩家仍能寫入。
 *   端點限制、保留名額、每日預算三者用一條敘述原子計數：保留名額沒拿到就不碰每日預算，
 *   所以單一帳號並行送再多請求，每日預算最多也只增加 RL_RESERVED_PER_HOUR（修訂 4b：修正並行放大）。
 * - 保留通道用完（或全域每日預算用完）→ 受全域每小時上限 RL_WRITE_GLOBAL_PER_HOUR 限制，保留名額不被消耗。
 * 任何一個限制滿了都回 429，而且一列都不寫（並行時也一樣）。
 */
async function hitWrite(env, playerId, { kind, name, fallback }, now) {
  const db = env.DB;
  const local = { bucket: `pl:${kind}:${playerId}`, limit: limitOf(env, name, fallback) };
  const reserved = { bucket: `pl:rsv:${playerId}`, limit: limitOf(env, 'RL_RESERVED_PER_HOUR', 3) };
  const day = { ...dayWindow(now), limit: limitOf(env, 'RL_WRITE_GLOBAL_PER_DAY', 4000) };
  const hourly = { bucket: 'g:write', limit: limitOf(env, 'RL_WRITE_GLOBAL_PER_HOUR', 100) };
  if (await tryHitAll(db, [local, reserved, day], now)) return;
  await hitAll(db, [local, hourly], now);
}

/** 玩家的限流 bucket 前綴（pl:<kind>:<player_id>，種類見 ratelimit.js 的 PLAYER_BUCKET_KINDS）；Cron 刪除玩家時一起刪（purgeExpired 不刪它們）。 */
const PLAYER_BUCKET_PREFIXES = JSON.stringify(PLAYER_BUCKET_KINDS.map((k) => `pl:${k}:`));

const WRITE_LIMITS = {
  write: { kind: 'write', name: 'RL_WRITE_PER_HOUR', fallback: 20 },
  clear: { kind: 'clear', name: 'RL_CLEAR_PER_HOUR', fallback: 10 },
  rotate: { kind: 'rotate', name: 'RL_ROTATE_PER_HOUR', fallback: 3 },
};

const clientIp = (request) => request.headers.get('cf-connecting-ip');

/** Turnstile（M4）：失敗一律 403 turnstile_failed；log 只記原因代碼。 */
async function requireTurnstile(request, env, token, action) {
  const r = await verifyTurnstile(env, token, action, clientIp(request));
  if (!r.ok) {
    console.log(JSON.stringify({ event: 'turnstile_failed', action, reason: r.reason }));
    throw new HttpError(403, 'turnstile_failed');
  }
}

/** IP 限流的 bucket：IPv4 一層；IPv6 兩層（/64 與 /48，修訂 4 第 1 節）。 */
async function ipBuckets(request, env, kind, now, { name, fallback, name48, fallback48 }) {
  const pepper = requirePepper(env);
  const ip = clientIp(request) ?? 'unknown';
  const out = [{ bucket: `ip:${kind}:${await ipBucketKey(pepper, ip, now)}`, limit: limitOf(env, name, fallback) }];
  if (isIpv6Source(ip)) {
    out.push({ bucket: `ip:${kind}48:${await ipBucketKey(pepper, ip, now, 48)}`, limit: limitOf(env, name48, fallback48) });
  }
  return out;
}

const PLAYER_IP_LIMITS = { name: 'RL_PLAYER_PER_HOUR', fallback: 5, name48: 'RL_PLAYER_PER_HOUR_V6_48', fallback48: 10 };
const TRANSFER_IP_LIMITS = { name: 'RL_TRANSFER_PER_HOUR', fallback: 10, name48: 'RL_TRANSFER_PER_HOUR_V6_48', fallback48: 20 };
const globalTransfer = (env) => ({ bucket: 'g:transfer', limit: limitOf(env, 'RL_TRANSFER_GLOBAL_PER_HOUR', 60) });

/**
 * 計入轉移額度（ip:transfer〔IPv6 另加 /48〕＋g:transfer）。轉移嘗試本身，以及 POST /api/player 與 rotate
 * 因轉移碼雜湊碰撞回 409 時（修訂 4 第 5 節：碰撞等於猜中別人的轉移碼，要和猜碼共用同一份額度）。
 * rotate 沒有 IP 資訊時改以玩家計入。
 */
async function transferBuckets(request, env, now, playerId = null) {
  const local = playerId !== null && clientIp(request) === null
    ? [{ bucket: `pl:transfer:${playerId}`, limit: limitOf(env, 'RL_TRANSFER_PER_HOUR', 10) }]
    : await ipBuckets(request, env, 'transfer', now, TRANSFER_IP_LIMITS);
  return [...local, globalTransfer(env)];
}
async function hitTransfer(request, env, now, playerId = null) {
  await hitAll(env.DB, await transferBuckets(request, env, now, playerId), now);
}

/**
 * 修訂 4b 第 2 節：寫入轉移碼（建立玩家、rotate）之前，先只讀檢查轉移額度；已滿 → 一律 429、不執行 INSERT／UPDATE。
 * 否則額度用完後，攻擊者仍能從「新碼碰撞 → 429」與「沒碰撞 → 寫入成功」的差別分辨是否猜中別人的轉移碼。
 */
async function assertTransferBelow(request, env, now, playerId = null) {
  for (const b of await transferBuckets(request, env, now, playerId)) await assertBelow(env.DB, b.bucket, b.limit, now);
}

/** 秘密碰撞 → 先計入轉移額度（額度用完則 429），再回 409。 */
async function collision(request, env, now, playerId = null) {
  await hitTransfer(request, env, now, playerId);
  return secretConflict();
}

// ---------- 端點 ----------

async function createPlayer(request, env, now) {
  requireJsonContentType(request);
  const pepper = requirePepper(env);
  await hitAll(env.DB, [
    ...await ipBuckets(request, env, 'player', now, PLAYER_IP_LIMITS),
    { bucket: 'g:player', limit: limitOf(env, 'RL_PLAYER_GLOBAL_PER_HOUR', 60) },
  ], now);
  const body = await readJson(request);
  if (!isPlainObject(body) || !isTokenFormat(body.token)) throw badRequest();
  const code = codeField(body.transfer_code);
  if (!code) throw badRequest();
  // 修訂 4 第 5 節：低熵秘密 400（官方客戶端用同一套判斷產生，不會被誤殺）
  if (!isAcceptableToken(body.token) || !isAcceptableTransferCode(code)) throw badRequest();
  const tokenHash = await sha256Hex(body.token);
  const existing = () => env.DB.prepare('SELECT player_id FROM players WHERE token_hash = ?').bind(tokenHash).first();
  // 冪等：權杖已經建立過（例如上一次請求逾時）→ 回同一個玩家。持有權杖即擁有帳號。
  const had = await existing();
  if (had) return jsonResponse({ player_id: had.player_id }, 200);
  // M4：新建才驗證 Turnstile（冪等重送不驗證：token 只能用一次，逾時重送時已經失效）
  await requireTurnstile(request, env, body.turnstile_token, 'create_player');
  await assertTransferBelow(request, env, now);
  const playerId = crypto.randomUUID();
  let row;
  try {
    // 容量上限：counters 由 trigger 維護，讀一列就知道玩家數；和 INSERT 在同一條敘述內判斷，不會超收。
    row = await env.DB.prepare(`
      INSERT INTO players (player_id, token_hash, transfer_hash, created_at, last_seen)
      SELECT ?1, ?2, ?3, ?4, ?4 WHERE (SELECT value FROM counters WHERE name = 'players') < ?5
      RETURNING player_id`).bind(playerId, tokenHash, await transferHash(pepper, code), now, limitOf(env, 'MAX_PLAYERS', 20000)).first();
  } catch (e) {
    const col = uniqueViolation(e);
    if (col) {
      // 同一個權杖的兩個請求同時抵達：SQLite 回報的欄位不一定是 token_hash（同時違反兩個 UNIQUE 時可能先報 transfer_hash），
      // 所以任何 UNIQUE 衝突都先查權杖是否已建立——已建立就是冪等重送（200），否才是轉移碼碰撞（409）。
      const again = await existing();
      if (again) return jsonResponse({ player_id: again.player_id }, 200);
      throw await collision(request, env, now);
    }
    throw e;
  }
  if (!row) throw new HttpError(503, 'capacity');
  return jsonResponse({ player_id: row.player_id }, 201);
}

async function transfer(request, env, now) {
  requireJsonContentType(request);
  const pepper = requirePepper(env);
  // 先計次（成功、失敗、壞 JSON 都算），再處理內容。
  await hitTransfer(request, env, now);
  const body = await readJson(request);
  if (!isPlainObject(body) || typeof body.code !== 'string' || !isTokenFormat(body.new_token)) throw badRequest();
  const newCode = codeField(body.new_transfer_code);
  if (!newCode) throw badRequest();
  if (!isAcceptableToken(body.new_token) || !isAcceptableTransferCode(newCode)) throw badRequest(); // 修訂 4 第 5 節
  const notFound = () => new HttpError(404, 'not_found', { message: MESSAGES.transfer_not_found });
  const normalized = normalizeTransferCode(body.code);
  if (!normalized) throw notFound();
  if (newCode === normalized) throw badRequest(); // 舊碼必須失效
  // 單一條條件式 UPDATE：換權杖（舊權杖失效）＋換轉移碼，原子完成；並行時只有一個請求會比對到舊碼。
  let row;
  try {
    row = await env.DB.prepare(
      'UPDATE players SET token_hash = ?, transfer_hash = ?, last_seen = ? WHERE transfer_hash = ? RETURNING player_id',
    ).bind(await sha256Hex(body.new_token), await transferHash(pepper, newCode), now, await transferHash(pepper, normalized)).first();
  } catch (e) {
    if (uniqueViolation(e)) throw secretConflict();
    throw e;
  }
  if (!row) throw notFound();
  return jsonResponse({ player_id: row.player_id });
}

async function rotate(request, env, now) {
  requireJsonContentType(request);
  const pepper = requirePepper(env);
  const player = await authenticate(request, env, now);
  // 修訂 4 第 3 節：先讀 body、比對雜湊；重送「已經生效的新碼」直接 200，不計入任何限流
  // （否則回應遺失後的重送會被 429 擋下，客戶端以為沒換成功，畫面顯示已經失效的舊碼）。
  const body = await readJson(request);
  if (!isPlainObject(body)) throw badRequest();
  const code = codeField(body.new_transfer_code);
  if (!code) throw badRequest();
  const hash = await transferHash(pepper, code);
  if (timingSafeEqualHex(player.transfer_hash, hash)) return jsonResponse({});
  if (!isAcceptableTransferCode(code)) throw badRequest(); // 修訂 4 第 5 節
  await assertTransferBelow(request, env, now, player.player_id); // 修訂 4b 第 2 節：先於任何寫入
  await hitWrite(env, player.player_id, WRITE_LIMITS.rotate, now);
  try {
    await env.DB.prepare('UPDATE players SET transfer_hash = ? WHERE player_id = ?').bind(hash, player.player_id).run();
  } catch (e) {
    if (uniqueViolation(e)) throw await collision(request, env, now, player.player_id);
    throw e;
  }
  return jsonResponse({});
}

/** 有存檔的槽：{ slot?, version, updated_at, data_sha256, summary }（修訂 2 B：data_sha256＝data 的 SHA-256 hex）。 */
const slotInfo = (r, withSlot = true) => ({
  ...(withSlot ? { slot: r.slot } : {}), version: r.version, updated_at: r.updated_at, data_sha256: r.data_sha256, summary: JSON.parse(r.summary),
});

async function listSaves(request, env, now) {
  const { player_id: playerId } = await authenticate(request, env, now);
  const { results } = await env.DB.prepare(
    'SELECT slot, version, updated_at, data_sha256, summary FROM saves WHERE player_id = ? AND data IS NOT NULL',
  ).bind(playerId).all();
  const bySlot = new Map(results.map((r) => [r.slot, r]));
  const slots = [];
  for (let slot = 1; slot <= SLOT_COUNT; slot++) {
    const r = bySlot.get(slot);
    slots.push(r ? slotInfo(r) : { slot, empty: true });
  }
  return jsonResponse({ slots });
}

async function getSave(request, env, now, rawSlot) {
  const { player_id: playerId } = await authenticate(request, env, now);
  const slot = parseSlot(rawSlot);
  const row = await env.DB.prepare(
    'SELECT version, updated_at, data FROM saves WHERE player_id = ? AND slot = ? AND data IS NOT NULL',
  ).bind(playerId, slot).first();
  if (!row) throw new HttpError(404, 'not_found', { message: '這個雲端槽是空的。' });
  return jsonResponse({ slot, version: row.version, updated_at: row.updated_at, data: row.data }, 200, { ETag: `"${row.version}"` });
}

/** 讀目前的版本與摘要（給 409 的 current）；空槽或不存在回 null。 */
async function currentOf(env, playerId, slot) {
  const row = await env.DB.prepare(
    'SELECT version, updated_at, data_sha256, summary FROM saves WHERE player_id = ? AND slot = ? AND data IS NOT NULL',
  ).bind(playerId, slot).first();
  return row ? slotInfo(row, false) : null;
}

const conflict = (current) => new HttpError(409, 'conflict', { extra: { current } });
const emptySlot = () => new HttpError(404, 'not_found', { message: '這個雲端槽是空的。' });

async function putSave(request, env, now, rawSlot) {
  requireJsonContentType(request);
  const { player_id: playerId } = await authenticate(request, env, now);
  const slot = parseSlot(rawSlot);
  const ifMatch = request.headers.get('if-match');
  const ifNoneMatch = request.headers.get('if-none-match');
  if (ifMatch !== null && ifNoneMatch !== null) throw badRequest();
  if (ifMatch === null && ifNoneMatch === null) throw new HttpError(428, 'precondition_required');
  if (ifNoneMatch !== null && ifNoneMatch.trim() !== '*') throw badRequest();
  const expected = ifMatch !== null ? parseIfMatch(ifMatch) : null;

  await hitWrite(env, playerId, WRITE_LIMITS.write, now);

  const body = await readJson(request);
  if (!isPlainObject(body) || typeof body.data !== 'string') throw badRequest();
  if (new TextEncoder().encode(body.data).byteLength > DATA_LIMIT) throw new HttpError(413, 'too_large');
  const checked = buildSummary(body.data);
  if (!checked.ok) throw new HttpError(400, 'invalid_save');
  const summary = JSON.stringify(checked.summary);
  const digest = await sha256Hex(body.data);

  let row;
  if (expected === null) {
    // 只在空槽（不存在或已刪除）時建立；已刪除的槽沿用版本號繼續遞增。
    row = await env.DB.prepare(`
      INSERT INTO saves (player_id, slot, version, data, data_sha256, summary, updated_at) VALUES (?1, ?2, 1, ?3, ?4, ?5, ?6)
      ON CONFLICT (player_id, slot) DO UPDATE SET
        version = saves.version + 1, data = excluded.data, data_sha256 = excluded.data_sha256,
        summary = excluded.summary, updated_at = excluded.updated_at
      WHERE saves.data IS NULL
      RETURNING version, updated_at`).bind(playerId, slot, body.data, digest, summary, now).first();
    if (!row) throw conflict(await currentOf(env, playerId, slot));
  } else {
    // 樂觀鎖：條件式 UPDATE，版本相符才寫入（不先 SELECT，避免競態）。
    row = await env.DB.prepare(`
      UPDATE saves SET version = version + 1, data = ?, data_sha256 = ?, summary = ?, updated_at = ?
      WHERE player_id = ? AND slot = ? AND version = ? AND data IS NOT NULL
      RETURNING version, updated_at`).bind(body.data, digest, summary, now, playerId, slot, expected).first();
    if (!row) {
      const current = await currentOf(env, playerId, slot);
      throw current ? conflict(current) : emptySlot();
    }
  }
  return jsonResponse({ slot, version: row.version, updated_at: row.updated_at }, 200, { ETag: `"${row.version}"` });
}

async function deleteSave(request, env, now, rawSlot) {
  const { player_id: playerId } = await authenticate(request, env, now);
  const slot = parseSlot(rawSlot);
  const ifMatch = request.headers.get('if-match');
  if (ifMatch === null) throw new HttpError(428, 'precondition_required');
  const expected = parseIfMatch(ifMatch);
  await hitWrite(env, playerId, WRITE_LIMITS.write, now);
  // 刪除＝清空 data 並遞增版本（保留版本號，避免之後新建的存檔版本倒退）。
  const res = await env.DB.prepare(`
    UPDATE saves SET data = NULL, data_sha256 = NULL, summary = NULL, version = version + 1, updated_at = ?
    WHERE player_id = ? AND slot = ? AND version = ? AND data IS NOT NULL`).bind(now, playerId, slot, expected).run();
  if (res.meta.changes === 0) {
    const current = await currentOf(env, playerId, slot);
    throw current ? conflict(current) : emptySlot();
  }
  return new Response(null, { status: 204 });
}

/** vars 的 CHAPTERS（逗號分隔）：允許回報的章節白名單，必須等於 web/data/manifest.json 的 chapters（測試把關）。 */
const chaptersOf = (env) => String(env.CHAPTERS ?? '').split(',').map((c) => c.trim()).filter(Boolean);

/**
 * vars 的 ENDINGS（逗號分隔的「章節:結局」，例如 finale:dawn）：允許回報的結局白名單（M5 P7；修正輪改成依章節），
 * 必須等於公開資料所有 story 的「story.id:endings[].id」（測試把關）。ending 只接受出現在該 chapter 的結局；
 * 格式不對（沒有章節或結局）的項目不生效。空字串＝還沒有結局：任何字串 ending 都 400。
 * 回傳 Set（"章節:結局"）。
 */
const endingsOf = (env) => new Set(String(env.ENDINGS ?? '').split(',').map((c) => c.trim()).filter((c) => /^[^:\s]+:[^:\s]+$/.test(c)));

/** maxSeconds：MAX_PLAYER_SECONDS（修訂 4 第 7 節：10 小時，超過 400）。 */
function validClear(body, chapters, endings, maxSeconds) {
  if (!isPlainObject(body)) return false;
  const { chapter, play_seconds: ps, collapse } = body;
  if (typeof chapter !== 'string' || !chapters.includes(chapter)) return false;
  // M5：ending 可以省略或 null（沒有結局的章節）；字串必須是該 chapter 在 ENDINGS 白名單內的結局
  if (Object.hasOwn(body, 'ending') && body.ending !== null && !(typeof body.ending === 'string' && endings.has(`${chapter}:${body.ending}`))) return false;
  if (typeof ps !== 'number' || !Number.isFinite(ps) || ps < 0 || ps > maxSeconds) return false;
  if (!Number.isInteger(collapse) || collapse < 0 || collapse > 100) return false;
  return true;
}

async function reportClear(request, env, now) {
  requireJsonContentType(request);
  const { player_id: playerId } = await authenticate(request, env, now);
  await hitWrite(env, playerId, WRITE_LIMITS.clear, now);
  const body = await readJson(request);
  if (!validClear(body, chaptersOf(env), endingsOf(env), limitOf(env, 'MAX_PLAYER_SECONDS', 36000))) throw badRequest();
  const playSeconds = Math.round(body.play_seconds);
  const ending = typeof body.ending === 'string' ? body.ending : null; // 同一列的 ending 欄位，不新增寫入
  // chapter_stats 由 clears 的 trigger 同步更新（新紀錄＋1 人；改善成績調整總時間）。
  const [, best] = await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO clears (player_id, chapter, ending, play_seconds, collapse, created_at) VALUES (?1, ?2, ?6, ?3, ?4, ?5)
      ON CONFLICT (player_id, chapter) DO UPDATE SET
        ending = excluded.ending, play_seconds = excluded.play_seconds, collapse = excluded.collapse, created_at = excluded.created_at
      WHERE excluded.play_seconds < clears.play_seconds`).bind(playerId, body.chapter, playSeconds, body.collapse, now, ending),
    env.DB.prepare('SELECT play_seconds FROM clears WHERE player_id = ? AND chapter = ?').bind(playerId, body.chapter),
  ]);
  return jsonResponse({ chapter: body.chapter, best_play_seconds: best.results[0].play_seconds });
}

/**
 * 公開統計（修訂 2 E）：Cache API 快取 60 秒，同一個時間窗內同一個資料中心最多查一次 D1；
 * 只讀 chapter_stats（列數＝章節數），只列出白名單內、完成人數 ≥ STATS_MIN_PLAYERS 的章節。
 * 快取的是不含 CORS 標頭的回應，CORS 依每個請求的 Origin 另外加。
 */
async function stats(request, env, now, ctx) {
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const key = new Request(new URL('/api/stats', request.url).toString(), { method: 'GET' });
  if (cache) {
    const cached = await cache.match(key);
    if (cached) return cached;
  }
  const min = limitOf(env, 'STATS_MIN_PLAYERS', 3);
  const allowed = new Set(chaptersOf(env));
  const { results } = await env.DB.prepare(`
    SELECT chapter, players, CAST(ROUND(total_seconds * 1.0 / players) AS INTEGER) AS avg_play_seconds
    FROM chapter_stats WHERE players >= ? ORDER BY chapter`).bind(min).all();
  const chapters = results.filter((r) => allowed.has(r.chapter))
    .map((r) => ({ chapter: r.chapter, players: r.players, avg_play_seconds: r.avg_play_seconds }));
  const response = jsonResponse({ chapters, generated_at: now }, 200, { 'Cache-Control': `public, max-age=${STATS_TTL}` });
  if (cache) {
    const put = cache.put(key, response.clone()).catch(() => {});
    if (ctx?.waitUntil) ctx.waitUntil(put);
    await put;
  }
  return response;
}

// Cron 要刪的玩家：超過 180 天未登入（?1），或建立超過 7 天（created_at < ?2，修訂 5a）而且沒有任何存檔
// （已刪除的空槽不算）也沒有通關紀錄。空帳號不看 last_seen：否則只要定期被碰一下（任何已登入請求每天更新一次 last_seen）
// 就永遠不會被刪。修訂 4b 第 3 節改看 last_seen 的規則由修訂 5a 取代。
// 符合條件的玩家不一定當天就刪：purgeRun 依估計寫入列數由小到大（相同時空帳號優先〔last_seen 未過期的排前面〕，再依 player_id）、在 PURGE_ROW_BUDGET 之內刪。
// 空帳號和沒有通關紀錄的過期玩家估計成本都是最低的 14 列，PURGE_ROW_BUDGET ≥ PURGE_BATCH × 14，所以這一級的前 PURGE_BATCH 位
// 每天一定刪得完（≥ 每日最多新建帳號數，空帳號不會累積）。有通關紀錄的過期玩家排在後面，刪到預算為止：同時過期的人很多、
// 又同時有大量空帳號時，最壞可能晚數週才刪（例如 27 章、5,000 位每章都通關的玩家同時過期，每天另有 375 個空帳號時，PURGE_BATCH 只剩 75 個名額，約 67 天清完；
// 兩者合計其實受 MAX_PLAYERS 限制，所以這是寬鬆上限）；不會比 180 天早。
const PURGE_WHERE = `(p.last_seen < ?1 OR (p.created_at < ?2
  AND NOT EXISTS (SELECT 1 FROM saves s WHERE s.player_id = p.player_id AND s.data IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM clears c WHERE c.player_id = p.player_id)))`;
// 刪除時把條件再判斷一次：在「選出名單」與「刪除」之間剛上傳存檔的玩家不會被誤刪。
const PURGE_TARGETS = `SELECT p.player_id FROM players p JOIN json_each(?3) j ON j.value = p.player_id WHERE ${PURGE_WHERE}`;

/**
 * Cron（每天一次）：刪除超過 180 天未登入的玩家，以及建立超過 7 天的空帳號（修訂 4 第 2 節、修訂 5a），連同其存檔、通關紀錄；
 * 另外刪除過期的限流紀錄。
 * 寫入列數預算制（2026-12）：選名單時估計每位候選人的寫入列數（成本＝PLAYER_FIXED_ROWS＋MAX_SAVE_SLOTS＋通關紀錄列數；
 * 存檔一律以 3 格計，所以是嚴格上限），依成本由小到大（相同時空帳號優先）、再依 player_id 排序，取「累計成本 ≤ budget（PURGE_ROW_BUDGET）」的最長前綴，
 * 而且最多 batch（PURGE_BATCH）人；遇到第一位會超過預算的就停（已經由小到大排序，後面不會更便宜）。
 * 成本最低的一級（14 列：空帳號、沒有通關紀錄的過期玩家）排在最前面，PURGE_ROW_BUDGET ≥ PURGE_BATCH × 14 時前 PURGE_BATCH 位一定刪得完；
 * 剩下的之後的清理繼續刪。章節統計整批最多每章寫 1 列，不算在預算裡（前提：migration 0006 已套用，見下方相容分支）。
 * 刪除時照舊再判斷一次條件，所以實際寫入只會比估計少。
 * budget 預設 Infinity（只受 batch 限制），直接呼叫的測試與工具行為不變；scheduled 傳 vars 的 PURGE_ROW_BUDGET。
 * 回傳匯總 { at, deleted_players, expired_rate_limits, batch, row_budget, rows_written, ms }（row_budget 不設預算時是 null）；
 * rows_written＝玩家清理那個 batch（含章節統計）每一句 meta.rows_written 的總和，不含過期限流清理（那部分是 expired_rate_limits，
 * WITHOUT ROWID 刪除每列寫 1 列；這次清理的總寫入＝rows_written＋expired_rate_limits）。另外 console.log 一行結構化 JSON
 * （event:'purge' 加上這些欄位），不含 player_id 或權杖；過期限流數與寫入列數取自 meta，不增加任何 D1 讀寫。
 * 執行紀錄（purge_runs）由 scheduled 另外寫（recordPurgeRun）。
 */
export async function purgeRun(db, now, { batch = 500, budget = Infinity } = {}) {
  const t0 = Date.now();
  const stale = now - INACTIVE_SEC;
  const empty = now - EMPTY_ACCOUNT_SEC;
  const { results } = await db.prepare(`SELECT p.player_id,
      ?4 + (SELECT COUNT(*) FROM clears c WHERE c.player_id = p.player_id) AS cost
    FROM players p WHERE ${PURGE_WHERE}
    ORDER BY cost, (p.last_seen < ?1), p.player_id LIMIT ?3`)
    .bind(stale, empty, batch, PLAYER_FIXED_ROWS + MAX_SAVE_SLOTS).all();
  const picked = [];
  let estimate = 0;
  for (const r of results) {
    if (estimate + r.cost > budget) break;
    estimate += r.cost;
    picked.push(r.player_id);
  }
  let deleted = 0;
  let rowsWritten = 0;
  if (picked.length > 0) {
    const ids = JSON.stringify(picked);
    const rs = await db.batch([
      // 章節統計按章節彙總扣除（每章最多寫 1 列），再刪通關紀錄（migration 0006 拿掉了逐筆更新統計的 trigger）。
      // 舊的 trigger 還在時（Worker 先部署、0006 還沒套）交給 trigger 扣，不重複扣；所以部署與 migration 的先後順序都不會算錯。
      // 但那時每刪一筆通關紀錄會多寫 1 列（trigger），實際寫入會超過預算：預算上限的前提是 0006 已套用（正式環境已套用）。
      db.prepare(`UPDATE chapter_stats SET players = players - x.n, total_seconds = total_seconds - x.s
        FROM (SELECT chapter, COUNT(*) AS n, SUM(play_seconds) AS s FROM clears WHERE player_id IN (${PURGE_TARGETS}) GROUP BY chapter) AS x
        WHERE chapter_stats.chapter = x.chapter
          AND NOT EXISTS (SELECT 1 FROM sqlite_master WHERE type = 'trigger' AND name = 'clears_stats_delete')`).bind(stale, empty, ids),
      db.prepare(`DELETE FROM saves WHERE player_id IN (${PURGE_TARGETS})`).bind(stale, empty, ids),
      db.prepare(`DELETE FROM clears WHERE player_id IN (${PURGE_TARGETS})`).bind(stale, empty, ids),
      db.prepare(`DELETE FROM rate_limits WHERE bucket IN (SELECT k.value || t.player_id FROM (${PURGE_TARGETS}) t, json_each(?4) k)`)
        .bind(stale, empty, ids, PLAYER_BUCKET_PREFIXES),
      db.prepare(`DELETE FROM players WHERE player_id IN (${PURGE_TARGETS}) RETURNING player_id`).bind(stale, empty, ids),
    ]);
    deleted = rs[4]?.results?.length ?? 0;
    for (const r of rs) rowsWritten += r?.meta?.rows_written ?? 0;
  }
  const [expiredRs] = await db.batch([purgeExpired(db, now)]); // 不算進 rows_written（見 expired_rate_limits）
  const summary = {
    at: now, deleted_players: deleted, expired_rate_limits: expiredRs?.meta?.changes ?? 0, batch,
    row_budget: Number.isFinite(budget) ? budget : null, rows_written: rowsWritten, ms: Date.now() - t0,
  };
  console.log(JSON.stringify({ event: 'purge', ...summary, at: new Date(now * 1000).toISOString() }));
  return summary;
}

/** 清理並回傳刪除的玩家數（purgeRun 的簡便版；測試與額度量測用）。 */
export async function purge(db, now, opts) {
  return (await purgeRun(db, now, opts)).deleted_players;
}

// 執行紀錄（purge_runs）：worker/src/purge-runs.js 的 recordPurgeRun，由 scheduled 呼叫。

// ---------- 鐘塔之夢（M4） ----------

/**
 * POST /api/dream/pass：權杖＋Turnstile（action dream_pass）→ 通行證（DREAM_PASS_TTL_S，預設 2 小時）＋ttl_s＋今日剩餘句數。
 * 修訂 1 B：權杖驗證 → 玩家 bucket（同一玩家每小時 RL_DREAM_PASS_PER_HOUR 次，滿了 429、不呼叫 siteverify）→ Turnstile →
 * 通過後才計入全站 g:dpass（RL_DREAM_PASS_GLOBAL_PER_HOUR）。Turnstile 失敗不消耗全站額度。
 * - 成功：玩家 bucket 與 g:dpass 一條敘述原子計數（全站滿了 → 429，玩家額度也不消耗）。
 * - 失敗：玩家 bucket 與「失敗」的全站 bucket g:dpassfail（RL_DREAM_PASS_FAIL_GLOBAL_PER_HOUR）一起計；g:dpassfail 滿了就一列都不寫
 *   （照樣回 403），改在記憶體裡計這位玩家的失敗次數，到 RL_DREAM_PASS_PER_HOUR 次就直接 429（不呼叫 siteverify）。
 *   這讓失敗的寫入有全站上限（每日寫入算式），又不會擋到成功的玩家。
 */
/**
 * g:dpassfail 已滿時，各玩家的 Turnstile 失敗次數（最後一輪修正）：這時失敗不寫 D1，pl:dpass 也就不會增加，
 * 改在記憶體裡計（每個 isolate 各自計，最多 PASS_FAIL_MEM_MAX 位玩家，滿了就整個清空）。
 * 達到 RL_DREAM_PASS_PER_HOUR 次 → 直接 429（不呼叫 siteverify、不寫入）。成功的玩家不受影響。
 */
const passFailMem = new Map();
const PASS_FAIL_MEM_MAX = 10000;

async function dreamPass(request, env, now) {
  requireJsonContentType(request);
  const { player_id: playerId } = await authenticate(request, env, now);
  const secret = env.DREAM_PASS_SECRET;
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('DREAM_PASS_SECRET 未設定或太短');
  const mine = { bucket: `pl:dpass:${playerId}`, limit: limitOf(env, 'RL_DREAM_PASS_PER_HOUR', 6) };
  await assertBelow(env.DB, mine.bucket, mine.limit, now);
  const failGlobal = { bucket: 'g:dpassfail', limit: limitOf(env, 'RL_DREAM_PASS_FAIL_GLOBAL_PER_HOUR', 10) };
  const failFull = !(await below(env.DB, failGlobal, now));
  let mem = passFailMem.get(playerId);
  if (mem && mem.resetAt <= now) { passFailMem.delete(playerId); mem = undefined; }
  if (failFull && mem && mem.count >= mine.limit) throw rateLimited(mem.resetAt, now);
  const body = await readJson(request);
  if (!isPlainObject(body)) throw badRequest();
  const ts = await verifyTurnstile(env, body.turnstile_token, 'dream_pass', clientIp(request));
  if (!ts.ok) {
    if (failFull) {
      if (!mem) {
        if (passFailMem.size >= PASS_FAIL_MEM_MAX) passFailMem.clear();
        mem = { count: 0, resetAt: now + WINDOW_SEC };
        passFailMem.set(playerId, mem);
      }
      mem.count++;
    } else {
      await tryHitAll(env.DB, [mine, failGlobal], now);
    }
    console.log(JSON.stringify({ event: 'turnstile_failed', action: 'dream_pass', reason: ts.reason }));
    throw new HttpError(403, 'turnstile_failed');
  }
  await hitAll(env.DB, [mine, { bucket: 'g:dpass', limit: limitOf(env, 'RL_DREAM_PASS_GLOBAL_PER_HOUR', 50) }], now);
  const pass = await signPass(secret, playerId, now, passTtlOf(env));
  return jsonResponse({ ...pass, remaining_today: await remainingToday(env, playerId, now) });
}

/** POST /api/dream/chat：權杖＋通行證；額度、提示詞、輸出處理見 dream.js。 */
async function dreamChatRoute(request, env, now) {
  requireJsonContentType(request);
  const { player_id: playerId } = await authenticate(request, env, now);
  const body = await readJson(request);
  // 最後一輪修正：每個 IP（IPv4 單一位址、IPv6 /64，每日換鹽）每日 AI 呼叫上限 ip:dcall。
  // 沒有 cf-connecting-ip（只有本機開發／測試；正式環境的 Cloudflare 一定會帶）就不計。
  const ip = clientIp(request);
  const ipCallBucket = ip === null ? null : `ip:dcall:${await ipBucketKey(requirePepper(env), ip, now)}`;
  return jsonResponse(await dreamChat(env, playerId, body, now, { ipCallBucket }));
}

// ---------- 路由 ----------

const SAVE_RE = /^\/api\/save\/([^/]+)$/;

async function route(request, env, ctx) {
  const { pathname } = new URL(request.url);
  const method = request.method;
  const now = nowSec();
  if (pathname === '/api/player' && method === 'POST') return createPlayer(request, env, now);
  if (pathname === '/api/saves' && method === 'GET') return listSaves(request, env, now);
  if (pathname === '/api/transfer' && method === 'POST') return transfer(request, env, now);
  if (pathname === '/api/transfer/rotate' && method === 'POST') return rotate(request, env, now);
  if (pathname === '/api/clear' && method === 'POST') return reportClear(request, env, now);
  if (pathname === '/api/stats' && method === 'GET') return stats(request, env, now, ctx);
  if (pathname === '/api/dream/pass' && method === 'POST') return dreamPass(request, env, now);
  if (pathname === '/api/dream/chat' && method === 'POST') return dreamChatRoute(request, env, now);
  const m = SAVE_RE.exec(pathname);
  if (m) {
    if (method === 'GET') return getSave(request, env, now, m[1]);
    if (method === 'PUT') return putSave(request, env, now, m[1]);
    if (method === 'DELETE') return deleteSave(request, env, now, m[1]);
  }
  throw new HttpError(404, 'not_found', { message: '找不到這個路徑。' });
}

export default {
  async fetch(request, rawEnv, ctx) {
    const db = new MeteredDb(rawEnv.DB);
    const env = { ...rawEnv, DB: db };
    const { origin, forbidden } = checkOrigin(request, env);
    const preflight = request.method === 'OPTIONS';
    let response;
    if (forbidden) {
      // 修訂 2 C：帶了 Origin 但不在允許清單（含預檢）→ 403，不碰資料庫。
      response = errorResponse(new HttpError(403, 'forbidden_origin'));
    } else if (preflight) {
      response = new Response(null, { status: 204 });
    } else {
      try {
        response = await route(request, env, ctx);
      } catch (e) {
        if (e instanceof HttpError) {
          response = errorResponse(e);
        } else {
          // 只記錄錯誤類型與訊息到 Worker log；回應不含任何內部細節。
          console.error('internal error:', e?.name, e?.message);
          response = internalError();
        }
      }
    }
    response = withCors(response, origin, { preflight });
    if (rawEnv.D1_METRICS === '1') response.headers.set('x-d1-rows', db.header());
    return response;
  },

  async scheduled(controller, env, ctx) {
    const now = Math.floor((controller?.scheduledTime ?? Date.now()) / 1000);
    // 先清理，再另外寫執行紀錄：紀錄寫失敗（資料表還沒建、D1 暫時錯誤）不影響已完成的清理，只多印一行 purge_record_failed
    const job = purgeRun(env.DB, now, { batch: limitOf(env, 'PURGE_BATCH', 500), budget: limitOf(env, 'PURGE_ROW_BUDGET', 9000) }).then(async (summary) => {
      try {
        await recordPurgeRun(env.DB, now, summary);
      } catch (e) {
        console.log(JSON.stringify({ event: 'purge_record_failed', at: new Date(now * 1000).toISOString(), error: String(e?.message ?? e).slice(0, 200) }));
      }
    });
    if (ctx?.waitUntil) ctx.waitUntil(job.catch(() => {}));
    await job;
  },
};
