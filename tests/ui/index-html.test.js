// index.html 的靜態檢查：全螢幕的提示框（#load-status、#boot-error）不能只靠 inset:0，
// 不支援 inset 的舊瀏覽器（例如 Safari 14.0 以前）會讓框縮成一小塊，所以先寫 top/right/bottom/left 再寫 inset。
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../web/index.html', import.meta.url), 'utf8');
/** 取出某個選擇器的第一個 CSS 規則內容。 */
const rule = (sel) => {
  const m = new RegExp(`\\n\\s*${sel.replace(/[#.]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(html);
  return m ? m[1] : null;
};

describe('index.html 全螢幕提示框的定位', () => {
  for (const sel of ['#load-status', '#boot-error']) {
    it(`${sel}：有 top/right/bottom/left: 0 的後備，且寫在 inset 之前`, () => {
      const r = rule(sel);
      expect(r, sel).not.toBeNull();
      expect(r).toMatch(/position:\s*fixed/);
      const fallback = r.search(/top:\s*0;\s*right:\s*0;\s*bottom:\s*0;\s*left:\s*0;/);
      expect(fallback, '缺少 top/right/bottom/left: 0').toBeGreaterThanOrEqual(0);
      expect(fallback).toBeLessThan(r.search(/inset:\s*0/));
    });
  }
});

describe('不支援 module 的舊瀏覽器', () => {
  it('有 <script nomodule>，而且放在載入監看之前（監看看到旗標就不再報「載入失敗」）', () => {
    const nomodule = html.indexOf('<script nomodule>');
    expect(nomodule).toBeGreaterThan(0);
    expect(nomodule).toBeLessThan(html.indexOf('__slBootWatch'));
    expect(html).toContain('瀏覽器版本太舊，請更新後再試');
  });
});

describe('提早抓遊戲資料（src/early.js）', () => {
  const head = html.slice(0, html.indexOf('</head>'));
  const tag = /<script\b[^>]*\bsrc="src\/early\.js"[^>]*><\/script>/.exec(head)?.[0] ?? null;
  it('在 <head> 裡、Google 字型樣式表之前，是 type="module" 而且 async', () => {
    expect(tag, '<head> 裡找不到 src/early.js 的 script').not.toBeNull();
    expect(tag).toMatch(/\btype="module"/);
    expect(tag).toMatch(/\basync\b/);
    expect(head.indexOf(tag)).toBeLessThan(head.indexOf('fonts.googleapis.com/css2'));
  });
  it('沒有用 <link rel=preload> 預載資料（WebKit 會下載兩次、Chrome 會讓 no-cache 失效）', () => {
    expect(html).not.toMatch(/rel="?(?:preload|prefetch)"?[^>]*pack\.json/);
  });
});

describe('載入監看略過選用的 script（data-optional：src/early.js）', () => {
  // 取出載入監看的 inline script，在假的 window／document 裡執行，直接觸發 error 事件
  const watcherCode = (() => {
    const at = html.indexOf('__slBootWatch');
    const start = html.lastIndexOf('<script>', at) + '<script>'.length;
    return html.slice(start, html.indexOf('</script>', at));
  })();
  const ORIGIN = 'http://localhost:8091';
  const EARLY = `${ORIGIN}/src/early.js?v=2026.12.06.1-abc1234`;
  const MAIN = `${ORIGIN}/src/main.js?v=2026.12.06.1-abc1234`;
  const el = (attrs = {}) => ({ hidden: true, className: '', textContent: '', setAttribute() {}, addEventListener() {}, ...attrs });
  const scriptEl = (src, optional) => ({
    nodeType: 1, tagName: 'SCRIPT', src,
    hasAttribute: (n) => optional && n === 'data-optional',
    getAttribute: (n) => (optional && n === 'data-optional' ? '' : null),
  });
  function boot() {
    const listeners = {};
    const els = { 'load-status': el(), 'load-status-msg': el(), 'load-status-reload': el() };
    const scripts = [scriptEl(EARLY, true), scriptEl(MAIN, false)];
    const win = { addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); } };
    const doc = {
      getElementById: (id) => els[id] ?? null,
      querySelectorAll: (sel) => (/data-optional/.test(sel) ? scripts.filter((s) => s.hasAttribute('data-optional')) : scripts),
    };
    const loc = new URL(`${ORIGIN}/?test=1`);
    new Function('window', 'document', 'location', 'history', watcherCode)(win, doc, loc, { state: null, replaceState() {} });
    const fire = (ev) => listeners.error.forEach((fn) => fn(ev));
    return { watch: win.__slBootWatch, fire, box: els['load-status'], scripts };
  }

  it('index.html 的 src/early.js 標了 data-optional', () => {
    const tag = /<script\b[^>]*\bsrc="src\/early\.js"[^>]*>/.exec(html)?.[0] ?? '';
    expect(tag).toMatch(/\bdata-optional\b/);
  });
  it('early.js 下載失敗（script 的 error 事件）：不報失敗', () => {
    const { watch, fire, box, scripts } = boot();
    fire({ target: scripts[0] });
    expect(watch.state).toBe('loading');
    expect(box.hidden).toBe(true);
  });
  it('early.js 模組連結失敗或執行期錯誤（filename 是 early.js）：不報失敗', () => {
    const { watch, fire } = boot();
    fire({ target: {}, filename: EARLY, message: 'SyntaxError' });
    fire({ target: {}, filename: `${ORIGIN}/src/early.js`, message: 'x' });
    expect(watch.state).toBe('loading');
  });
  it('其他本站 script 照舊：main.js 下載失敗、本站 .js 丟錯都報失敗', () => {
    let b = boot();
    b.fire({ target: b.scripts[1] });
    expect(b.watch.state).toBe('failed');
    expect(b.watch.reason).toBe('script-error');
    b = boot();
    b.fire({ target: {}, filename: `${ORIGIN}/src/data-pack.js?v=2026.12.06.1-abc1234`, message: 'x' });
    expect(b.watch.state).toBe('failed');
    expect(b.watch.reason).toBe('runtime-error');
  });
  it('註解寫明：日後移除 early.js 時要保留空檔至少跨過一次快取期限', () => {
    const early = readFileSync(new URL('../../web/src/early.js', import.meta.url), 'utf8');
    expect(early).toMatch(/移除/);
    expect(early).toMatch(/空的 early\.js/);
  });
});
