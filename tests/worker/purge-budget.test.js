// Cron 清理改成寫入列數預算制（PURGE_ROW_BUDGET）：選名單時估計每位候選人的寫入列數（成本），
// 依成本由小到大（相同時空帳號優先）、再依 player_id 排序，取「累計不超過預算」的最長前綴。存檔一律以 3 格計，成本最低的一級是 14 列
// （空帳號、沒有通關紀錄的過期玩家），PURGE_ROW_BUDGET ≥ PURGE_BATCH × 14 時這一級的前 PURGE_BATCH 位一定刪得完；
// 有通關紀錄的過期玩家刪到預算為止，剩下的之後的清理繼續刪。章節統計整批最多每章 1 列，不算在預算裡；
// rows_written 只算玩家清理（含章節統計），過期限流清理另計在 expired_rate_limits。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { startWorker, metered, readWranglerConfig, seedExpiredIpBuckets, ROOT } from './helpers.js';
import worker, { purgeRun } from '../../worker/src/index.js';
import { PLAYER_BUCKET_KINDS, PLAYER_FIXED_ROWS, MAX_SAVE_SLOTS } from '../../worker/src/ratelimit.js';

const DAY = 86400;
const nowSec = () => Math.floor(Date.now() / 1000);
const CHAPTERS = String(readWranglerConfig().vars.CHAPTERS).split(',');
/** 測試用的成本公式（和 worker 的估計相同）：players 本身＋計數 trigger＋每一種玩家 bucket＋存檔一律 3 格＋通關紀錄列數。 */
const cost = ({ clears = 0 } = {}) => 2 + PLAYER_BUCKET_KINDS.length + 3 + clears;
const ids = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix}${String(i).padStart(4, '0')}`);

/**
 * 直接寫 SQL 造玩家（trigger 照常運作：計數、章節統計）。slots：存檔格數（後 nullSlots 格是已刪除的空槽 data IS NULL）；
 * chapters：每位都通關的章節（秒數依玩家與章節而不同）；buckets：每位都有的玩家 bucket 種類。
 */
async function seed(w, { prefix, n, created, lastSeen, slots = 0, nullSlots = 0, chapters = [], buckets = PLAYER_BUCKET_KINDS }) {
  const list = JSON.stringify(ids(prefix, n));
  const slotList = JSON.stringify(Array.from({ length: slots }, (_, i) => i + 1));
  await w.db.batch([
    w.db.prepare(`INSERT INTO players (player_id, token_hash, transfer_hash, created_at, last_seen)
      SELECT value, 't' || value, 'x' || value, ?, ? FROM json_each(?)`).bind(created, lastSeen, list),
    w.db.prepare(`INSERT INTO saves (player_id, slot, version, data, data_sha256, summary, updated_at)
      SELECT p.value, s.value, 1, CASE WHEN s.value > ? THEN NULL ELSE '{}' END, 'h', '{}', ? FROM json_each(?) p, json_each(?) s`)
      .bind(slots - nullSlots, created, list, slotList),
    w.db.prepare(`INSERT INTO clears (player_id, chapter, ending, play_seconds, collapse, created_at)
      SELECT p.value, c.value, NULL, 10 + p.key * 7 + c.key, 0, ? FROM json_each(?) p, json_each(?) c`).bind(created, list, JSON.stringify(chapters)),
    w.db.prepare(`INSERT INTO rate_limits (bucket, count, reset_at)
      SELECT 'pl:' || k.value || ':' || p.value, 1, 1 FROM json_each(?) p, json_each(?) k`).bind(list, JSON.stringify(buckets)),
  ]);
}
const countLike = async (w, prefix) => (await w.db.prepare('SELECT COUNT(*) AS n FROM players WHERE player_id LIKE ?').bind(`${prefix}%`).first()).n;
const exists = async (w, pid) => (await w.db.prepare('SELECT COUNT(*) AS n FROM players WHERE player_id = ?').bind(pid).first()).n === 1;

describe('Cron 清理：寫入列數預算制（PURGE_ROW_BUDGET）', () => {
  let logSpy;
  beforeEach(() => { logSpy = vi.spyOn(console, 'log').mockImplementation(() => {}); });
  afterEach(() => { logSpy.mockRestore(); });

  it('成本最低的空帳號全部刪除、過期的重度玩家刪到預算為止，隔天繼續刪；rows_written ≤ 預算＋章數（不含過期限流清理），加上 expired_rate_limits 等於實際寫入', async () => {
    const w = await startWorker();
    try {
      const now = nowSec();
      const E = 375; // 每日最多新建帳號數（RL_PLAYER_GLOBAL_PER_HOUR 15 × 25 窗）
      const H = 200;
      const budget = 9000;
      const batch = 450;
      await seed(w, { prefix: 'e', n: E, created: now - 8 * DAY, lastSeen: now - DAY });
      await seed(w, { prefix: 'h', n: H, created: 1000, lastSeen: 1000, slots: 3, chapters: CHAPTERS });
      const emptyCost = cost();
      const heavyCost = cost({ clears: CHAPTERS.length });
      // 用同一個公式算每天預期刪幾位：空帳號先刪，剩下的預算給重度玩家（不超過 batch 人）
      const expected = [];
      for (let e = E, h = H; e + h > 0;) {
        const de = Math.min(e, batch, Math.floor(budget / emptyCost));
        const dh = Math.min(h, batch - de, Math.floor((budget - de * emptyCost) / heavyCost));
        expect(de + dh).toBeGreaterThan(0);
        expected.push({ de, dh });
        e -= de;
        h -= dh;
      }
      expect(expected[0].de).toBe(E);
      expect(expected[0].dh).toBeGreaterThan(0);
      expect(expected[0].dh).toBeLessThan(H); // 第一天刪不完，要隔天繼續
      expect(expected.length).toBeGreaterThanOrEqual(2);

      let e = E;
      let h = H;
      for (let d = 0; d < expected.length; d++) {
        const IP = 3000; // 每天另有大量過期的 IP bucket：不算在預算裡，也不算進 rows_written
        await seedExpiredIpBuckets(w.db, IP);
        const meter = metered(w.db);
        const s = await purgeRun(meter.db, now + d * DAY, { batch, budget });
        e -= expected[d].de;
        h -= expected[d].dh;
        expect(s.deleted_players, `第 ${d + 1} 天`).toBe(expected[d].de + expected[d].dh);
        expect(await countLike(w, 'e')).toBe(e);
        expect(await countLike(w, 'h')).toBe(h);
        expect(s.row_budget).toBe(budget);
        expect(s.expired_rate_limits).toBe(IP);
        expect(s.rows_written + s.expired_rate_limits).toBe(meter.written());
        expect(s.rows_written).toBeLessThanOrEqual(budget + CHAPTERS.length);
        expect(s.rows_written).toBeGreaterThan(0);
      }
      expect(e + h).toBe(0);
      // 再跑一次：沒有人可刪
      expect((await purgeRun(w.db, now + expected.length * DAY, { batch, budget })).deleted_players).toBe(0);
      // 存檔、通關紀錄、玩家 bucket 都刪光
      for (const t of ['saves', 'clears']) expect((await w.db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).first()).n).toBe(0);
      expect((await w.db.prepare("SELECT COUNT(*) AS n FROM rate_limits WHERE substr(bucket, 1, 3) = 'pl:'").first()).n).toBe(0);
    } finally {
      await w.close();
    }
  });

  it('估計成本是上限：所有玩家相關資料表都造滿的玩家，實際寫入（扣掉章節統計）≤ 估計；bucket 種類與玩家相關資料表都算進去了', async () => {
    // 估計成本的固定部分＝players 本身＋計數 trigger＋玩家 bucket 種類數；存檔一律以格數上限計（saves.slot 的 CHECK）
    expect(PLAYER_FIXED_ROWS).toBe(2 + PLAYER_BUCKET_KINDS.length);
    expect(MAX_SAVE_SLOTS).toBe(3);
    expect(readFileSync(join(ROOT, 'worker', 'migrations', '0001_init.sql'), 'utf8')).toContain(`CHECK (slot BETWEEN 1 AND ${MAX_SAVE_SLOTS})`);
    // worker 程式裡每一種 pl:<kind>: bucket 都在清單裡（以後新增 bucket 種類卻忘了算進成本、忘了刪，這裡會擋下來）
    const src = readdirSync(join(ROOT, 'worker', 'src')).filter((f) => f.endsWith('.js'))
      .map((f) => readFileSync(join(ROOT, 'worker', 'src', f), 'utf8')).join('\n');
    const literal = [...src.matchAll(/pl:([a-z0-9]+):/g)].map((m) => m[1]);
    const dynamic = [...src.matchAll(/pl:\$\{(\w+)\}:/g)].map((m) => m[1]);
    // 只允許兩處組字串：hitWrite 的 pl:${kind}:（kind 來自 WRITE_LIMITS），和 index.js 由 PLAYER_BUCKET_KINDS 組前綴的 pl:${k}:
    expect([...new Set(dynamic)].sort()).toEqual(['k', 'kind']);
    const writeKinds = [...readFileSync(join(ROOT, 'worker', 'src', 'index.js'), 'utf8').matchAll(/kind: '([a-z0-9]+)'/g)].map((m) => m[1]);
    expect(writeKinds.length).toBeGreaterThan(0);
    expect([...new Set([...literal, ...writeKinds])].sort()).toEqual([...PLAYER_BUCKET_KINDS].sort());

    const w = await startWorker();
    try {
      // 有 player_id 欄位的資料表只有 players、saves、clears（新增和玩家有關的資料表時，成本公式和這裡都要改）
      const tables = (await w.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all()).results.map((r) => r.name);
      const withPlayer = [];
      for (const t of tables) {
        const cols = (await w.db.prepare(`SELECT name FROM pragma_table_info('${t}')`).all()).results.map((c) => c.name);
        if (cols.includes('player_id')) withPlayer.push(t);
      }
      expect(withPlayer.sort()).toEqual(['clears', 'players', 'saves']);
      // 刪除時會多寫的 trigger 只有容量計數（counters）一個
      const delTriggers = (await w.db.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND sql LIKE '%AFTER DELETE%'").all()).results.map((r) => r.name);
      expect(delTriggers).toEqual(['players_count_delete']);

      const now = nowSec();
      await seed(w, { prefix: 'full', n: 1, created: 1000, lastSeen: 1000, slots: 3, nullSlots: 1, chapters: CHAPTERS });
      expect((await w.db.prepare('SELECT COUNT(*) AS n FROM saves WHERE data IS NULL').first()).n).toBe(1);
      await w.db.prepare("DELETE FROM rate_limits WHERE substr(bucket, 1, 3) <> 'pl:'").run(); // 只量玩家本身
      const est = cost({ clears: CHAPTERS.length });
      // 預算差 1 列 → 不刪；剛好等於估計 → 刪（SQL 算的成本就是這個公式）
      expect((await purgeRun(w.db, now, { budget: est - 1 })).deleted_players).toBe(0);
      const meter = metered(w.db);
      const s = await purgeRun(meter.db, now, { budget: est });
      expect(s.deleted_players).toBe(1);
      expect(s.rows_written).toBe(meter.written());
      // 只刪一人時，章節統計每章寫 1 列（這位玩家每章都通關）
      expect(meter.written() - CHAPTERS.length).toBeLessThanOrEqual(est);
      expect((await w.db.prepare("SELECT COUNT(*) AS n FROM rate_limits WHERE bucket LIKE '%full0000'").first()).n).toBe(0);
    } finally {
      await w.close();
    }
  });

  it('排序：成本低的先刪；成本相同時依 player_id；遇到第一位超過預算的就停', async () => {
    const w = await startWorker();
    try {
      const now = nowSec();
      // k1：成本最高但 player_id 最小；k2：過期、通關 1 章；k3：空帳號
      await seed(w, { prefix: 'k1-', n: 1, created: 1000, lastSeen: 1000, slots: 3, chapters: CHAPTERS });
      await seed(w, { prefix: 'k2-', n: 1, created: 1000, lastSeen: 1000, slots: 3, chapters: CHAPTERS.slice(0, 1) });
      await seed(w, { prefix: 'k3-', n: 1, created: now - 8 * DAY, lastSeen: now });
      const [c1, c2, c3] = [cost({ clears: CHAPTERS.length }), cost({ clears: 1 }), cost()];
      expect(c3 < c2 && c2 < c1).toBe(true);
      // 預算只夠最便宜的一位（差 1 列就夠第二位）
      expect((await purgeRun(w.db, now, { budget: c3 + c2 - 1 })).deleted_players).toBe(1);
      expect([await exists(w, 'k1-0000'), await exists(w, 'k2-0000'), await exists(w, 'k3-0000')]).toEqual([true, true, false]);
      // 剩 k2、k1：預算夠 k2、不夠兩位一起
      expect((await purgeRun(w.db, now, { budget: c2 + c1 - 1 })).deleted_players).toBe(1);
      expect([await exists(w, 'k1-0000'), await exists(w, 'k2-0000')]).toEqual([true, false]);
      // 成本相同：player_id 小的先刪（t1 < t2），k1 太貴不會被跳過去挑
      await seed(w, { prefix: 't2-', n: 1, created: now - 8 * DAY, lastSeen: now });
      await seed(w, { prefix: 't1-', n: 1, created: now - 8 * DAY, lastSeen: now });
      expect((await purgeRun(w.db, now, { budget: c3 })).deleted_players).toBe(1);
      expect([await exists(w, 't1-0000'), await exists(w, 't2-0000'), await exists(w, 'k1-0000')]).toEqual([false, true, true]);
      expect((await purgeRun(w.db, now, { budget: c3 + c1 - 1 })).deleted_players).toBe(1);
      expect([await exists(w, 't2-0000'), await exists(w, 'k1-0000')]).toEqual([false, true]);
    } finally {
      await w.close();
    }
  });

  it('同一級成本裡空帳號優先：player_id 較小的過期玩家（1 格存檔、沒通關，同為 14 列）很多時，375 個空帳號仍然當天全部刪除', async () => {
    const w = await startWorker();
    try {
      const now = nowSec();
      await seed(w, { prefix: 'a', n: 500, created: 1000, lastSeen: 1000, slots: 1 });
      await seed(w, { prefix: 'e', n: 375, created: now - 8 * DAY, lastSeen: now });
      const s = await purgeRun(w.db, now, { batch: 450, budget: 9000 });
      expect(s.deleted_players).toBe(450);
      expect(await countLike(w, 'e')).toBe(0);
      expect(await countLike(w, 'a')).toBe(500 - 75);
    } finally {
      await w.close();
    }
  });

  it('存檔一律以 3 格計：沒有存檔、3 格都是已刪除空槽的空帳號，和有存檔沒通關的過期玩家，估計成本都是 14', async () => {
    const w = await startWorker();
    try {
      const now = nowSec();
      expect(cost()).toBe(14);
      await seed(w, { prefix: 'a-', n: 1, created: now - 8 * DAY, lastSeen: now }); // 0 格
      await seed(w, { prefix: 'b-', n: 1, created: now - 8 * DAY, lastSeen: now, slots: 3, nullSlots: 3 }); // 3 格空槽
      await seed(w, { prefix: 'c-', n: 1, created: 1000, lastSeen: 1000, slots: 1 }); // 過期、1 格存檔、沒通關
      // 預算 13：一位都刪不了；14：只刪 player_id 最小的一位；28：剩下兩位一起刪
      expect((await purgeRun(w.db, now, { budget: 13 })).deleted_players).toBe(0);
      expect((await purgeRun(w.db, now, { budget: 14 })).deleted_players).toBe(1);
      expect([await exists(w, 'a-0000'), await exists(w, 'b-0000'), await exists(w, 'c-0000')]).toEqual([false, true, true]);
      expect((await purgeRun(w.db, now, { budget: 27 })).deleted_players).toBe(1);
      expect((await purgeRun(w.db, now, { budget: 14 })).deleted_players).toBe(1);
      expect([await exists(w, 'b-0000'), await exists(w, 'c-0000')]).toEqual([false, false]);
    } finally {
      await w.close();
    }
  });

  it('預算不夠任何一位：刪 0 人、不執行刪除的 batch，rows_written 是 0（過期限流清理另計在 expired_rate_limits），不報錯', async () => {
    const w = await startWorker();
    try {
      const now = nowSec();
      await seed(w, { prefix: 'p', n: 1, created: now - 8 * DAY, lastSeen: now });
      await w.db.batch([
        w.db.prepare('INSERT INTO rate_limits (bucket, count, reset_at) VALUES (?, 1, ?)').bind('test:old1', now - 1),
        w.db.prepare('INSERT INTO rate_limits (bucket, count, reset_at) VALUES (?, 1, ?)').bind('test:old2', now - 5),
      ]);
      const meter = metered(w.db);
      const s = await purgeRun(meter.db, now, { budget: cost() - 1 });
      expect(s.deleted_players).toBe(0);
      expect(meter.batches()).toBe(1); // 只有過期限流紀錄那一個 batch
      expect(s.expired_rate_limits).toBe(2);
      expect(s.rows_written).toBe(0);
      expect(meter.written()).toBe(2);
      expect(await exists(w, 'p0000')).toBe(true);
    } finally {
      await w.close();
    }
  });

  it('選名單之後才上傳存檔的空帳號不刪（刪除時再判斷一次條件）；上傳再刪除、留下空槽的仍會刪，實際寫入不超過估計', async () => {
    const w = await startWorker();
    try {
      const now = nowSec();
      await seed(w, { prefix: 'u', n: 2, created: now - 8 * DAY, lastSeen: now });
      // 第一次 .all()（選名單）回來之後，u0000 上傳了一份存檔；u0001 上傳又刪除 3 格（留下 3 格空槽，仍是空帳號）
      let picked = null;
      const hooked = {
        prepare: (sql) => {
          const st = w.db.prepare(sql);
          return {
            bind: (...a) => {
              const b = st.bind(...a);
              return {
                raw: b,
                all: async () => {
                  const r = await b.all();
                  if (picked === null) {
                    picked = r.results.map((x) => x.player_id);
                    await w.db.prepare("INSERT INTO saves (player_id, slot, version, data, data_sha256, summary, updated_at) VALUES ('u0000', 1, 1, '{}', 'h', '{}', ?)").bind(now).run();
                    await w.db.prepare(`INSERT INTO saves (player_id, slot, version, data, data_sha256, summary, updated_at)
                      SELECT 'u0001', value, 2, NULL, NULL, NULL, ? FROM json_each('[1,2,3]')`).bind(now).run();
                  }
                  return r;
                },
              };
            },
          };
        },
        batch: (sts) => w.db.batch(sts.map((x) => x.raw ?? x)),
      };
      const s = await purgeRun(hooked, now, { budget: 9000, batch: 450 });
      expect(picked).toEqual(['u0000', 'u0001']);
      expect(s.deleted_players).toBe(1);
      expect(await exists(w, 'u0000')).toBe(true);
      expect(await exists(w, 'u0001')).toBe(false);
      expect((await w.db.prepare("SELECT COUNT(*) AS n FROM rate_limits WHERE bucket LIKE '%:u0000'").first()).n).toBe(PLAYER_BUCKET_KINDS.length);
      // u0001 的實際寫入（3 格空槽＋9 個 bucket＋玩家本身＋計數）剛好等於估計；u0000 算在估計裡但沒有刪
      expect(s.rows_written).toBe(cost());
      expect(s.rows_written).toBeLessThanOrEqual(2 * cost());
    } finally {
      await w.close();
    }
  });

  it('預算只刪掉部分重度玩家時，章節統計（人數、總秒數）等於剩下的通關紀錄重算的結果', async () => {
    const w = await startWorker();
    try {
      const now = nowSec();
      await seed(w, { prefix: 'old', n: 50, created: 1000, lastSeen: 1000, slots: 3, chapters: CHAPTERS });
      await seed(w, { prefix: 'new', n: 5, created: now - 30 * DAY, lastSeen: now, slots: 1, chapters: CHAPTERS.slice(0, 5) });
      const heavyCost = cost({ clears: CHAPTERS.length });
      const s = await purgeRun(w.db, now, { budget: 20 * heavyCost + heavyCost - 1, batch: 450 });
      expect(s.deleted_players).toBe(20);
      expect(await countLike(w, 'old')).toBe(30);
      expect(await countLike(w, 'new')).toBe(5);
      const stats = (await w.db.prepare('SELECT chapter, players, total_seconds FROM chapter_stats ORDER BY chapter').all()).results;
      const truth = Object.fromEntries((await w.db.prepare('SELECT chapter, COUNT(*) AS n, SUM(play_seconds) AS s FROM clears GROUP BY chapter').all()).results.map((r) => [r.chapter, r]));
      expect(stats.length).toBe(CHAPTERS.length);
      for (const r of stats) {
        expect(r.players, r.chapter).toBe(truth[r.chapter]?.n ?? 0);
        expect(r.total_seconds, r.chapter).toBe(truth[r.chapter]?.s ?? 0);
      }
    } finally {
      await w.close();
    }
  });

  it('scheduled()：用 wrangler.toml 的 PURGE_ROW_BUDGET；purge_runs 當天的 rows_written 等於 log 的 rows_written；log 不含 player_id', async () => {
    const vars = readWranglerConfig().vars;
    const w = await startWorker();
    try {
      const now = nowSec();
      await seed(w, { prefix: 'sa', n: 3, created: now - 8 * DAY, lastSeen: now });
      await seed(w, { prefix: 'sb', n: 2, created: 1000, lastSeen: 1000, slots: 3, chapters: CHAPTERS.slice(0, 3) });
      await w.db.prepare('DELETE FROM purge_runs').run();
      await worker.scheduled({ scheduledTime: now * 1000 }, { ...vars, DB: w.db }, null);
      const lines = logSpy.mock.calls.map((c) => c.join(' ')).filter((l) => l.includes('"event":"purge"'));
      expect(lines).toHaveLength(1);
      const log = JSON.parse(lines[0]);
      expect(log.row_budget).toBe(Number(vars.PURGE_ROW_BUDGET));
      expect(log.batch).toBe(Number(vars.PURGE_BATCH));
      expect(log.deleted_players).toBe(5);
      // 實際寫入：空帳號沒有存檔（估計以 3 格計，實際少 3 列）；過期玩家 3 格存檔＋3 章；章節統計 3 章各 1 列
      expect(log.rows_written).toBe(3 * (cost() - 3) + 2 * cost({ clears: 3 }) + 3);
      const row = await w.db.prepare('SELECT * FROM purge_runs WHERE day = ?').bind(new Date(now * 1000).toISOString().slice(0, 10)).first();
      expect(row.rows_written).toBe(log.rows_written);
      for (const pid of [...ids('sa', 3), ...ids('sb', 2)]) expect(lines[0]).not.toContain(pid);
      // 不設預算（直接呼叫 purgeRun 的測試與工具）：row_budget 記 null（JSON 不能放 Infinity）
      const s = await purgeRun(w.db, now);
      expect(s.row_budget).toBeNull();
      expect(JSON.parse(JSON.stringify(s)).row_budget).toBeNull();
    } finally {
      await w.close();
    }
  });
});
