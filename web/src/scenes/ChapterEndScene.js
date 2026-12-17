// 章節結束：story 的 end_screen（標題、副標）→「繼續」（end_screen.continue，進下一章）／存檔／回標題。
// M5：終章判定了結局（state.ending）時改成結局畫面：結局名稱、end_screen.title（第一部完）、副標、致謝 → 存檔／回標題。
// 通關後交談（story 的 revisit，DATA-FORMAT「通關後交談」）：結局畫面多一個按鈕 → 夢客清單 → 交談畫面（暫停結局畫面，
// 關閉後恢復），不重新開始結局畫面、不回報通關、不存檔、不改 state 與遊戲時間。
import { continueTarget, clearRecord } from '../core/chapter.js';
import { WIDTH, HEIGHT, COLORS, TEST_MODE } from '../config.js';
import { session, claimKey } from '../session.js';
import { addText, ButtonList, addPixelText, fitPixel, panel } from '../ui/widgets.js';
import { enterMap } from '../core/grid.js';
import { cloud } from '../cloud-client.js';
import { endingScreen } from '../ui/m5-view.js';
import { notOpenDialogue } from '../core/dream.js';
import { revisitFor, revisitGuests, revisitContext } from '../core/revisit.js';
import { audio } from '../audio/index.js';

/** 有重訪按鈕時，按鈕與致謝底部至少隔這麼多，最後一顆按鈕的下緣不低於 HEIGHT − 這個值。 */
const CREDITS_GAP = 12;
const BOTTOM_MARGIN = 16;
/** 放不下時依序嘗試的（高度, 間距）：先縮間距，再縮高度（最低 44）。 */
const BUTTON_FITS = [[50, 10], [50, 8], [50, 6], [50, 4], [48, 4], [46, 4], [44, 4]];

/**
 * 結局畫面按鈕列的排版：{ y（第一顆的中心）, h, gap }。
 * 沒有重訪按鈕時和原本完全一樣（高 50、間距 10、y＝min(endingButtonsY, HEIGHT − 110 − (n − 2) × 60)）。
 * 有重訪按鈕時（按鈕變多，往上推可能蓋到致謝）：第一顆的上緣不高於致謝底部＋CREDITS_GAP、最後一顆的下緣不低於 HEIGHT − BOTTOM_MARGIN；
 * 放不下時縮小間距與高度；縮到最小仍放不下時只保證不超出畫面（會蓋到致謝）。
 */
export function endingButtonLayout({ n, endingButtonsY, creditsBottom, revisit }) {
  const legacy = Math.min(endingButtonsY, HEIGHT - 110 - (n - 2) * 60);
  if (!revisit) return { y: legacy, h: 50, gap: 10 };
  const top = creditsBottom + CREDITS_GAP;
  const bottom = HEIGHT - BOTTOM_MARGIN;
  const total = (h, gap) => n * h + (n - 1) * gap;
  const [h, gap] = BUTTON_FITS.find(([bh, bg]) => total(bh, bg) <= bottom - top) ?? BUTTON_FITS.at(-1);
  const firstTop = Math.min(Math.max(legacy - 25, top), bottom - total(h, gap));
  return { y: firstTop + h / 2, h, gap };
}

export class ChapterEndScene extends Phaser.Scene {
  constructor() { super('ChapterEnd'); }

  init(data) {
    this.chapter = data?.chapter ?? session.data?.manifest?.chapters?.[0] ?? null;
    this.notices = Array.isArray(data?.notices) ? data.notices : [];
    // 讀檔回到章節結束畫面（resumed）時不再回報通關
    this.resumed = data?.resumed === true;
  }

  /** 已啟用雲端時回報章節完成；失敗只記 console，不打擾玩家。 */
  reportClear() {
    if (this.resumed || !cloud.enabled()) return;
    const s = session.snapshot();
    if (!s || typeof this.chapter !== 'string') return;
    // M5：判定了結局的章節送結局 id（Worker 以 vars ENDINGS 白名單驗證）；沒有結局的章節送 null
    const ending = typeof s.ending === 'string' && endingScreen(this.chapter, s, session.data) ? s.ending : null;
    const rec = clearRecord(this.chapter, s, ending); // 遊戲時間扣掉時間起點（第二部從開場起算）
    this.clearReport = { status: 'pending', record: rec };
    cloud.reportClear(rec).then((r) => {
      this.clearReport = { status: r.ok ? 'ok' : 'failed', record: rec };
      if (!r.ok) console.warn(`通關紀錄回報失敗（${r.kind}）：${r.message ?? ''}`);
    }).catch((e) => {
      this.clearReport = { status: 'failed', record: rec };
      console.warn('通關紀錄回報失敗', e);
    });
  }

  /** 章節結束畫面的文字：story.end_screen，沒寫時用「<章名>　完」、無副標。 */
  screenTexts() {
    const story = session.data?.story?.find((c) => c?.id === this.chapter);
    const name = story?.title ?? this.chapter ?? '';
    const es = story?.end_screen;
    let ending = null;
    let cont = null;
    try {
      cont = continueTarget(this.chapter, session.state, session.data); // 下一章已開放時才有；結局畫面也可以繼續
    } catch (e) {
      console.warn('「繼續」的目的地資料有問題', e);
    }
    try {
      ending = endingScreen(this.chapter, session.state, session.data);
    } catch (e) {
      console.warn('結局畫面資料有問題', e);
    }
    return {
      title: typeof es?.title === 'string' ? es.title : `${name}　完`,
      subtitle: typeof es?.subtitle === 'string' ? es.subtitle : '',
      // 下一章已開放時才有「繼續」（結局畫面也一樣，例如第一部終章接第二部）
      continue: cont,
      ending: ending ? { id: ending.id, title: ending.title, partTitle: ending.partTitle } : null,
      credits: ending ? ending.credits : [],
    };
  }

  /** E2E 用的唯讀資訊。 */
  debugInfo() {
    if (!this.texts) return null;
    return {
      ...this.texts,
      clearReport: this.clearReport ?? null,
      creditsBottom: this.creditsBottom ?? null,
      revisit: this.revisit ? {
        label: this.revisit.label,
        view: this.revisitView, // buttons（結局畫面的按鈕列）／guests（夢客清單）／message（雲端沒有啟用的說明）／chat（交談畫面開著）
        guests: this.revisitList.map(({ id, name }) => ({ id, name })),
        chatting: this.revisitChat,
        message: this.revisitMsg,
      } : null,
      items: (this.list?.buttons ?? []).map((b, i) => ({
        label: b.label.text, enabled: b.enabled, focused: i === this.list.index, x: b.x - b.w / 2, y: b.y - b.h / 2, w: b.w, h: b.h,
      })),
    };
  }

  create() {
    session.scene = 'ChapterEnd';
    this.cameras.main.setBackgroundColor(0x07090c);
    this.list = null;
    this.creditsBottom = null; // 只有結局畫面會設（場景物件會重用，不留上一次的值）
    this.clearReport = null;
    this.reportClear();
    this.revisit = revisitFor(this.chapter, session.state, session.data);
    this.revisitList = this.revisit ? revisitGuests(this.revisit, session.data) : [];
    this.revisitView = 'buttons';
    this.revisitChat = null;
    this.revisitMsg = null;
    this.revisitLayer = [];
    this.revisitMsgLayer = [];
    const fade = TEST_MODE ? 150 : 900;

    this.texts = this.screenTexts();
    if (this.texts.ending) { this.createEnding(fade); return; }
    const t1 = addPixelText(this, WIDTH / 2, 230, this.texts.title, { n: 6, color: '#f0d2a0', outline: '#2a1a0c' }).setOrigin(0.5).setAlpha(0);
    fitPixel(t1, WIDTH - 32, { max: 6, min: 3 });
    const t2 = addText(this, WIDTH / 2, 290, this.texts.subtitle, {
      fontSize: '18px', color: COLORS.textDim, align: 'center', wordWrap: { width: WIDTH - 48, useAdvancedWrap: true },
    }).setOrigin(0.5).setAlpha(0);
    const prompt = this.texts.continue ? '要先存檔，再繼續下一章嗎？' : '要把目前的進度存檔嗎？';
    const t3 = addText(this, WIDTH / 2, 360, prompt, { fontSize: '15px', color: COLORS.text }).setOrigin(0.5).setAlpha(0);

    this.tweens.chain({
      tweens: [
        { targets: t1, alpha: 1, duration: fade },
        { targets: t2, alpha: 1, duration: fade, delay: fade / 2 },
        { targets: t3, alpha: 1, duration: fade / 2, delay: fade / 2, onComplete: () => this.showButtons() },
      ],
    });

    this.input.keyboard.on('keydown', (ev) => {
      if (ev.repeat || !claimKey(ev)) return;
      this.list?.handleKey(ev.code);
    });
    this.events.on('resume', this.onResume, this);
    this.events.once('shutdown', () => this.events.off('resume', this.onResume, this));
  }

  onResume() { session.scene = 'ChapterEnd'; }

  /** 結局畫面（第一部完結）：「結局」→ 結局名稱 → 第一部　…　完 → 副標 → 致謝 → 按鈕。 */
  createEnding(fade) {
    const t = this.texts;
    const slow = TEST_MODE ? fade : fade * 1.6;
    const label = addText(this, WIDTH / 2, 92, '結局', { fontSize: '14px', color: COLORS.textDim }).setOrigin(0.5).setAlpha(0);
    const name = addPixelText(this, WIDTH / 2, 140, t.ending.title, { n: 6, color: '#f0d2a0', outline: '#2a1a0c' }).setOrigin(0.5).setAlpha(0);
    fitPixel(name, WIDTH - 32, { max: 6, min: 3 });
    const line = this.add.rectangle(WIDTH / 2, 182, 200, 1, COLORS.gas, 0.8).setAlpha(0).setScale(0, 1);
    const part = addPixelText(this, WIDTH / 2, 214, t.title, { n: 3, color: '#e8e2d4' }).setOrigin(0.5).setAlpha(0);
    fitPixel(part, WIDTH - 32, { max: 3, min: 2 });
    const sub = addText(this, WIDTH / 2, 250, t.subtitle, {
      fontSize: '14px', color: COLORS.textDim, align: 'center', wordWrap: { width: WIDTH - 48, useAdvancedWrap: true },
    }).setOrigin(0.5, 0).setAlpha(0);
    const [head, ...rest] = t.credits;
    const credY = Math.max(318, sub.y + sub.height + 26);
    const ch = addText(this, WIDTH / 2, credY, head ?? '', { fontSize: '15px', fontStyle: 'bold', color: '#f0a848' }).setOrigin(0.5, 0).setAlpha(0);
    const cb = addText(this, WIDTH / 2, credY + 28, rest.join('\n'), {
      fontSize: '13px', color: COLORS.text, align: 'center', lineSpacing: 6, wordWrap: { width: WIDTH - 48, useAdvancedWrap: true },
    }).setOrigin(0.5, 0).setAlpha(0);
    this.creditsBottom = cb.y + cb.height;
    this.endingButtonsY = Math.max(this.creditsBottom + 40, 500);
    this.tweens.chain({
      tweens: [
        { targets: label, alpha: 1, duration: fade / 2 },
        { targets: name, alpha: 1, duration: slow },
        { targets: line, alpha: 1, scaleX: 1, duration: fade / 2 },
        { targets: [part, sub], alpha: 1, duration: fade, delay: fade / 3 },
        { targets: [ch, cb], alpha: 1, duration: fade, delay: fade / 2, onComplete: () => this.showEndingButtons() },
      ],
    });
    this.input.keyboard.on('keydown', (ev) => {
      if (ev.repeat || this.revisitView === 'chat' || !claimKey(ev)) return;
      if (ev.code === 'Escape' && this.revisitBack()) { audio.sfx('ui_cancel'); return; }
      this.list?.handleKey(ev.code);
    });
    this.events.on('resume', this.onResume, this);
    this.events.once('shutdown', () => this.events.off('resume', this.onResume, this));
  }

  /** 結局畫面的按鈕列。focusRevisit：從夢客清單返回時焦點放在重訪的按鈕。 */
  showEndingButtons(focusRevisit = false) {
    this.list?.destroy();
    const items = [
      ...(this.texts.continue ? [{ label: '繼續', onSelect: () => this.continueNext() }] : []),
      ...(this.revisit ? [{ label: this.revisit.label, revisit: true, onSelect: () => this.openRevisit() }] : []),
      { label: '存檔', onSelect: () => this.openSave() },
      { label: '回標題', onSelect: () => this.scene.start('Title') },
    ];
    // 沒有重訪按鈕時：按鈕高 50、間距 10（y 是第一個按鈕的中心），最後一個按鈕的中心不低於 HEIGHT − 110 再往下排（兩個按鈕時同原本）；
    // 有重訪按鈕時另外保證不蓋到致謝（endingButtonLayout）
    const { y, h, gap } = endingButtonLayout({ n: items.length, endingButtonsY: this.endingButtonsY, creditsBottom: this.creditsBottom, revisit: !!this.revisit });
    this.list = new ButtonList(this, { x: WIDTH / 2, y, w: 220, h, gap, items });
    this.revisitView = 'buttons';
    if (focusRevisit) {
      const i = items.findIndex((it) => it.revisit);
      if (i >= 0) this.list.focus(i);
    }
  }

  // ---------- 通關後交談（revisit） ----------

  /** 夢客清單（蓋在結局畫面上）：每位夢客的名字，最後一項「返回」。focus：焦點放在第幾位。 */
  openRevisit(focus = 0) {
    if (!this.revisit) return;
    this.list?.destroy();
    if (this.revisitLayer.length === 0) {
      const shade = this.add.rectangle(0, 0, WIDTH, HEIGHT, 0x07090c, 0.94).setOrigin(0).setDepth(20);
      const head = addText(this, WIDTH / 2, 120, this.revisit.label, {
        fontSize: '18px', fontStyle: 'bold', color: '#f0d2a0', align: 'center', wordWrap: { width: WIDTH - 48, useAdvancedWrap: true },
      }).setOrigin(0.5).setDepth(21);
      this.revisitLayer = [shade, head];
    }
    const items = [
      ...this.revisitList.map((g, i) => ({ label: g.name, onSelect: () => this.pickRevisitGuest(i) })),
      { label: '返回', sfx: 'cancel', onSelect: () => this.closeRevisit() },
    ];
    // 按鈕高 50、間距 10：整串置中，第一個按鈕的中心不高於 y=180（標題在 120）
    const y = Math.max(180, Math.round((HEIGHT - (items.length * 60 - 10)) / 2) + 25);
    this.list = new ButtonList(this, { x: WIDTH / 2, y, w: 240, h: 50, gap: 10, items });
    for (const b of this.list.buttons ?? []) b.setDepth?.(22);
    this.list.focus(Math.min(Math.max(0, focus), items.length - 1));
    this.revisitView = 'guests';
  }

  /** 夢客清單 →「返回」：回到結局畫面的按鈕列（焦點在重訪的按鈕）。 */
  closeRevisit() {
    if (this.revisitView !== 'guests') return;
    for (const o of this.revisitLayer) o.destroy();
    this.revisitLayer = [];
    this.showEndingButtons(true);
  }

  /** Escape：說明 → 夢客清單 → 結局畫面的按鈕列。有用到回 true。 */
  revisitBack() {
    if (this.revisitView === 'message') { this.closeRevisitMessage(); return true; }
    if (this.revisitView === 'guests') { this.closeRevisit(); return true; }
    return false;
  }

  /** 選了夢客：雲端沒有設定或沒有啟用 → 在結局畫面顯示說明；否則開交談畫面（同 MapScene.doOpenChat，但不改遊戲時間）。 */
  pickRevisitGuest(i) {
    const g = this.revisitList[i];
    if (!g || this.revisitView !== 'guests') return;
    if (!cloud.configured() || !cloud.enabled()) { this.showRevisitMessage(i); return; }
    this.revisitView = 'chat';
    this.revisitChat = g.id;
    let closed = false;
    this.scene.pause();
    this.scene.launch('DreamChat', {
      guest: g.id,
      context: revisitContext(this.revisit, session.state),
      onClose: () => {
        if (closed) return;
        closed = true;
        this.scene.stop('DreamChat');
        this.scene.resume();
        session.scene = 'ChapterEnd';
        this.revisitChat = null;
        this.revisitView = 'guests';
        this.list?.focus(i); // 回到夢客清單，焦點在剛才那位
      },
    });
  }

  /** 雲端沒有啟用時的說明（不經對話框，不改 state）：夢客的 not_open 台詞＋說明，同地圖上「自由交談」的那一段。 */
  showRevisitMessage(i) {
    const g = this.revisitList[i];
    const [lineNode, noteNode] = notOpenDialogue(g.guest ?? { name: g.name }).nodes;
    this.revisitMsg = { guest: g.id, name: lineNode.speaker ?? g.name, line: lineNode.text, note: noteNode.text };
    this.list?.destroy();
    const box = panel(this, 20, 170, WIDTH - 40, 300).setDepth(23);
    const name = addText(this, 40, 194, this.revisitMsg.name, { fontSize: '16px', fontStyle: 'bold', color: '#f0d2a0' }).setDepth(24);
    const line = addText(this, 40, 224, this.revisitMsg.line, {
      fontSize: '15px', color: COLORS.text, lineSpacing: 6, wordWrap: { width: WIDTH - 80, useAdvancedWrap: true },
    }).setDepth(24);
    const note = addText(this, 40, Math.max(290, line.y + line.height + 18), this.revisitMsg.note, {
      fontSize: '13px', color: COLORS.textDim, lineSpacing: 4, wordWrap: { width: WIDTH - 80, useAdvancedWrap: true },
    }).setDepth(24);
    this.revisitMsgLayer = [box, name, line, note];
    this.list = new ButtonList(this, { x: WIDTH / 2, y: 430, w: 180, h: 48, gap: 10, items: [{ label: '返回', sfx: 'cancel', onSelect: () => this.closeRevisitMessage() }] });
    for (const b of this.list.buttons ?? []) b.setDepth?.(25);
    this.revisitView = 'message';
  }

  closeRevisitMessage() {
    if (this.revisitView !== 'message') return;
    const at = this.revisitList.findIndex((g) => g.id === this.revisitMsg?.guest);
    for (const o of this.revisitMsgLayer) o.destroy();
    this.revisitMsgLayer = [];
    this.revisitMsg = null;
    this.openRevisit(Math.max(0, at));
  }

  showButtons() {
    const items = [];
    if (this.texts.continue) items.push({ label: '繼續', onSelect: () => this.continueNext() });
    items.push({ label: '存檔', onSelect: () => this.openSave() });
    items.push({ label: '回標題', onSelect: () => this.scene.start('Title') });
    this.list = new ButtonList(this, { x: WIDTH / 2, y: 418, w: 220, h: 52, gap: 12, items });
    addText(this, WIDTH / 2, HEIGHT - 40, '感謝遊玩', { fontSize: '13px', color: COLORS.textDisabled }).setOrigin(0.5);
  }

  /** 進下一章：移到 continue 的地圖與 spawn（依條件分流 alt），章節改成 manifest 的下一章，播 on_enter 與 continue 的 dialogue。 */
  continueNext() {
    const c = this.texts.continue;
    const s = session.state;
    if (!c || !s) return;
    let r;
    try {
      r = enterMap(s, session.data, c.map, c.spawn);
    } catch (e) {
      console.warn('無法進入下一章', e);
      return;
    }
    session.setState({ ...r.state, chapter: c.next });
    const intro = [...new Set([r.dialogue, c.dialogue].filter((d) => typeof d === 'string'))];
    this.scene.start('Map', { intro, notices: this.notices });
  }

  openSave() {
    this.scene.pause();
    this.scene.launch('Menu', { mode: 'save', from: 'ChapterEnd' });
  }
}
