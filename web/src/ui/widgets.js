// 共用介面元件：文字、按鈕、可用鍵盤操作的按鈕清單。
// 所有字串一律經 Phaser Text 的 setText 顯示（不經過 HTML）。
import { FONT, COLORS, TEXT_RESOLUTION, RENDER_SCALE } from '../config.js';
import { PIXEL_FONT, pixelSize, crispen, hexRgb, pixelCovers, pixelFontReady, onPixelFontReady } from './pixel-font.js';
import { graphemes } from '../core/name.js';
import { audio } from '../audio/index.js';

/** 按鈕的介面音：confirm（預設）／cancel（返回、取消類）／null（不響，例如由呼叫端自己決定音效的按鈕）。 */
const BUTTON_SFX = { confirm: 'ui_confirm', cancel: 'ui_cancel' };

export const ELLIPSIS = '…';

/**
 * 把 render(part) 的結果放進 textObj，寬度超過 maxW 時從 part 尾端一個字（grapheme）一個字砍，
 * 補上「…」，直到放得下。只改顯示，不改資料。回傳最後顯示的字串。
 * part 連一個字都放不下時顯示 render('…')。
 */
export function fitPart(textObj, part, render, maxW) {
  const str = String(part ?? '');
  textObj.setText(render(str));
  if (textObj.width <= maxW) return textObj.text;
  const g = graphemes(str);
  // 二分搜尋可以保留的字數
  let lo = 0;
  let hi = g.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    textObj.setText(render(g.slice(0, mid).join('') + ELLIPSIS));
    if (textObj.width <= maxW) lo = mid; else hi = mid - 1;
  }
  textObj.setText(render(g.slice(0, lo).join('') + ELLIPSIS));
  return textObj.text;
}

/** 整段文字超出 maxW 時以「…」截斷。 */
export function fitText(textObj, str, maxW) {
  return fitPart(textObj, str, (x) => x, maxW);
}

/**
 * 建立文字。pixelArt 模式下 Phaser 每次重畫文字都會把貼圖設回 NEAREST，
 * 中文字會鋸齒化，所以包一層：每次 updateText 後改回 LINEAR。
 */
export function addText(scene, x, y, str, style = {}) {
  const t = scene.add.text(x, y, str, {
    fontFamily: FONT,
    fontSize: '16px',
    color: COLORS.text,
    resolution: TEXT_RESOLUTION,
    ...style,
  });
  const linear = () => {
    try { t.texture?.setFilter?.(Phaser.Textures.FilterMode.LINEAR); } catch { /* Canvas 模式不需要 */ }
  };
  const orig = t.updateText;
  t.updateText = function patchedUpdateText(...args) {
    const r = orig.apply(this, args);
    linear();
    return r;
  };
  linear();
  return t;
}

/**
 * 像素字型的文字（標題、地名、章節名）：n＝每個字型像素格佔幾個畫布像素（見 pixelSize）。
 * 每次重畫後：貼圖用 NEAREST、二值化去掉半透明邊緣；有 outline 時加上 1 個字型像素寬的方正外框。
 * 像素字型沒有粗體，傳進來的 fontStyle 會被忽略（瀏覽器的假粗體會把像素格弄糊）。
 * 字串有像素字型沒收錄的字（例如玩家自取的名字），或像素字型還沒載入完成時，整段改用一般字型、平滑縮放、不做二值化，外框改用描邊。
 */
export function addPixelText(scene, x, y, str, { n = 3, color = COLORS.text, outline = null, ...style } = {}) {
  delete style.fontStyle;
  delete style.fontSize;
  delete style.stroke;
  delete style.strokeThickness;
  let cell = n;
  const padFor = (k) => (outline ? k / RENDER_SCALE : 0); // 外框寬 1 個字型像素格＝k 個畫布像素＝k ÷ 倍率 個邏輯像素
  const pad = padFor(n);
  const t = scene.add.text(x, y, str, {
    fontFamily: PIXEL_FONT,
    fontSize: pixelSize(n),
    color,
    resolution: TEXT_RESOLUTION,
    padding: { x: pad, y: pad },
    ...style,
  });
  const rgb = outline ? hexRgb(outline) : null;
  let pixel = true;
  let switching = false;
  /** 依目前字串決定字型；需要換字型時回傳 true（換字型本身會再觸發一次重畫）。 */
  const chooseFamily = () => {
    const want = pixelFontReady() && pixelCovers(t._text); // 字型還沒載入（逾時、離線）也改用一般字型
    if (want === pixel) return false;
    pixel = want;
    switching = true;
    if (outline) t.style.setStroke(pixel ? '#000' : outline, pixel ? 0 : Math.max(2, cell / RENDER_SCALE));
    t.style.setFontFamily(pixel ? PIXEL_FONT : FONT); // 會呼叫 updateText（switching 時直接畫）
    switching = false;
    return true;
  };
  const post = () => {
    if (!pixel) {
      try { t.texture?.setFilter?.(Phaser.Textures.FilterMode.LINEAR); } catch { /* Canvas 模式不需要 */ }
      return;
    }
    const c = t.canvas;
    if (c?.width && c.height) {
      const ctx = t.context;
      const img = ctx.getImageData(0, 0, c.width, c.height);
      crispen(img.data, c.width, c.height, { radius: outline ? cell : 0, outline: rgb });
      ctx.putImageData(img, 0, 0);
      try { t.frame?.source?.update?.(); } catch { /* Canvas 模式不需要重新上傳 */ }
    }
    try { t.texture?.setFilter?.(Phaser.Textures.FilterMode.NEAREST); } catch { /* Canvas 模式不需要 */ }
  };
  const orig = t.updateText;
  t.updateText = function patchedUpdateText(...args) {
    if (!switching && chooseFamily()) return this;
    const r = orig.apply(this, args);
    post();
    return r;
  };
  /** 換字級（n 同 addPixelText），外框寬度跟著變。字級沒變就不重畫；有變也只重畫一次（先改 padding 再改字級）。 */
  t.setPixelN = (k) => {
    if (k === cell) return t;
    cell = k;
    const p = padFor(k);
    Object.assign(t.padding, { left: p, right: p, top: p, bottom: p });
    t.setFontSize(pixelSize(k));
    return t;
  };
  t.getPixelN = () => cell;
  if (!chooseFamily()) post(); // 建立時 Phaser 已經用像素字型畫過一次：有缺字就換字型重畫，否則做後處理
  // 字型還沒載入（BootScene 等了 2.5 秒仍沒好）：載入完成時重新判斷，換回像素字型
  if (!pixelFontReady()) {
    const off = onPixelFontReady(() => { if (t.active) t.updateText(); });
    t.once('destroy', off);
  }
  return t;
}

/**
 * 像素字的寬度超過 maxW 時，改用較小的整數 n（不用 setScale，非整數倍縮放會把像素格弄糊）。
 * 連 min 都放不下時才退回等比縮小（盡量避免：資料裡的名稱應該控制長度）。
 */
export function fitPixel(t, maxW, { max, min = 2 }) {
  if (t.getPixelN() === max && t.width <= maxW) { if (t.scaleX !== 1) t.setScale(1); return t; } // 最常見：最大字級就放得下，不必重畫
  for (let k = max; k >= min; k--) {
    t.setPixelN(k);
    if (t.width <= maxW) { t.setScale(1); return t; }
  }
  t.setScale(maxW / t.width);
  return t;
}

/** 按鈕：圓角底板＋文字（可有第二行小字）。onClick 在放開時觸發；觸發時播 sfx 指定的介面音（M6）。 */
export class Button extends Phaser.GameObjects.Container {
  constructor(scene, x, y, w, h, label, { onClick, sub = null, fontSize = 17, align = 'center', sfx = 'confirm' } = {}) {
    super(scene, x, y);
    this.w = w;
    this.h = h;
    this.onClick = onClick;
    this.sfx = sfx;
    this.enabled = true;
    this.focused = false;
    this.pressed = false;
    this.pressedDisabled = false;
    this.dimmed = false;
    this.align = align;
    this.bg = scene.add.graphics();
    this.hit = scene.add.rectangle(0, 0, w, h, 0x000000, 0).setInteractive({ useHandCursor: true });
    const tx = align === 'left' ? -w / 2 + 14 : 0;
    const ox = align === 'left' ? 0 : 0.5;
    // 副標可以有多行（以 \n 分隔，例如交換清單的「給出／得到」）：標題往上移，副標整塊放在下面
    const subLines = sub !== null ? String(sub).split('\n').length : 0;
    const labelY = sub === null ? 0 : (subLines > 1 ? -8 * subLines + 2 : -9);
    this.label = addText(scene, tx, labelY, label, { fontSize: `${fontSize}px` }).setOrigin(ox, 0.5);
    this.sub = sub !== null
      ? addText(scene, tx, subLines > 1 ? labelY + 12 : 12, sub, { fontSize: '13px', color: COLORS.textDim, lineSpacing: 3, align: align === 'left' ? 'left' : 'center' })
        .setOrigin(ox, subLines > 1 ? 0 : 0.5)
      : null;
    this.add([this.bg, this.hit, this.label]);
    if (this.sub) this.add(this.sub);
    this.fit();

    this.hit.on('pointerover', (ptr) => this.emit('hover', this, ptr));
    this.hit.on('pointerdown', () => {
      if (this.enabled) { this.pressed = true; this.redraw(); } else this.pressedDisabled = true;
    });
    this.hit.on('pointerout', () => { this.pressed = false; this.pressedDisabled = false; this.redraw(); });
    this.hit.on('pointerup', (ptr) => {
      const was = this.pressed;
      const wasDisabled = this.pressedDisabled;
      this.pressed = false;
      this.pressedDisabled = false;
      this.redraw();
      if (was && this.enabled) this.activate(ptr);
      else if (wasDisabled && !this.enabled) this.denied();
    });
    this.redraw();
    scene.add.existing(this);
  }

  /** ptr：觸發點擊的指標（滑鼠或觸控；鍵盤啟動時沒有）。 */
  activate(ptr) {
    if (!this.enabled) { this.denied(); return; }
    if (typeof this.onClick !== 'function') return;
    if (BUTTON_SFX[this.sfx]) audio.sfx(BUTTON_SFX[this.sfx]);
    this.onClick(this, ptr);
  }

  /** 點到停用的按鈕：播 ui_error（sfx 為 null 的按鈕由呼叫端自己處理，例如戰鬥選單）。 */
  denied() {
    if (this.sfx !== null) audio.sfx('ui_error');
  }

  /** 變暗（仍可操作），例如全部靜音時的音量列。 */
  setDimmed(v) {
    this.dimmed = !!v;
    this.redraw();
    return this;
  }

  setLabel(text, sub) {
    this.label.setText(text);
    if (this.sub && sub !== undefined) this.sub.setText(sub);
    this.fit();
    return this;
  }

  /** 文字太長時等比縮小，避免超出按鈕。 */
  fit() {
    const room = this.w - 24;
    for (const t of [this.label, this.sub]) {
      if (!t) continue;
      t.setScale(1);
      if (t.width > room) t.setScale(room / t.width);
    }
  }

  setEnabled(v) {
    this.enabled = !!v;
    this.hit.input.cursor = this.enabled ? 'pointer' : 'default';
    this.redraw();
    return this;
  }

  setFocused(v) {
    this.focused = !!v;
    this.redraw();
    return this;
  }

  redraw() {
    const g = this.bg;
    const { w, h } = this;
    g.clear();
    const fill = !this.enabled ? 0x161a21 : this.pressed ? 0x3a3020 : this.focused ? COLORS.panelHi : COLORS.panel;
    const stroke = !this.enabled ? 0x2a303a : this.focused || this.pressed ? COLORS.gas : COLORS.line;
    g.fillStyle(fill, 0.94);
    g.fillRoundedRect(-w / 2, -h / 2, w, h, 6);
    g.lineStyle(2, stroke, 1);
    g.strokeRoundedRect(-w / 2, -h / 2, w, h, 6);
    const on = this.dimmed ? COLORS.textDim : COLORS.text;
    this.label.setColor(this.enabled ? (this.focused ? '#ffe2b0' : on) : COLORS.textDisabled);
    if (this.sub) this.sub.setColor(this.enabled ? COLORS.textDim : COLORS.textDisabled);
  }
}

/**
 * 垂直按鈕清單：滑鼠移過去會聚焦，方向鍵上下移動、Enter/空白鍵確認。
 * items: [{ label, sub?, enabled?, onSelect, x?, y?, w?, h?, fontSize?, align?, sfx? }]
 * 個別項目可以用 x／y／w／h／fontSize 指定自己的位置與大小（自訂版面，例如雲端存檔頁）；鍵盤仍依清單順序移動。
 * sfx：確認時的介面音（'confirm' 預設、'cancel'、null）；方向鍵移動焦點時播 ui_move（M6）。
 */
export class ButtonList {
  constructor(scene, { x, y, w, h = 48, gap = 10, items, fontSize = 17, align = 'center' }) {
    this.y0 = y;
    this.scene = scene;
    this.buttons = items.map((it, i) => {
      const b = new Button(scene, it.x ?? x, it.y ?? y + i * (h + gap), it.w ?? w, it.h ?? h, it.label, {
        sub: it.sub ?? null, fontSize: it.fontSize ?? fontSize, align: it.align ?? align, onClick: () => it.onSelect?.(i),
        sfx: it.sfx === undefined ? 'confirm' : it.sfx,
      });
      b.setEnabled(it.enabled !== false);
      b.on('hover', () => { if (b.enabled) this.focus(i); });
      return b;
    });
    this.index = -1;
    const first = this.buttons.findIndex((b) => b.enabled);
    if (first >= 0) this.focus(first);
  }

  focus(i) {
    this.index = i;
    this.buttons.forEach((b, j) => b.setFocused(j === i));
  }

  move(delta) {
    const n = this.buttons.length;
    if (!n) return;
    let i = this.index;
    for (let step = 0; step < n; step++) {
      i = (i + delta + n) % n;
      if (this.buttons[i].enabled) {
        if (i !== this.index) audio.sfx('ui_move');
        this.focus(i);
        return;
      }
    }
  }

  /** 確認目前焦點的按鈕；停用的按鈕播 ui_error（Button.activate 處理）。 */
  activate() {
    this.buttons[this.index]?.activate();
  }

  /** 處理鍵盤；有用到回 true。 */
  handleKey(code) {
    if (code === 'ArrowUp' || code === 'KeyW') { this.move(-1); return true; }
    if (code === 'ArrowDown' || code === 'KeyS') { this.move(1); return true; }
    if (code === 'Enter' || code === 'Space' || code === 'NumpadEnter') { this.activate(); return true; }
    return false;
  }

  destroy() {
    this.buttons.forEach((b) => b.destroy());
    this.buttons = [];
  }
}

/** 半透明面板。 */
export function panel(scene, x, y, w, h, { alpha = 0.95, stroke = COLORS.gas, radius = 8 } = {}) {
  const g = scene.add.graphics();
  g.fillStyle(COLORS.panel, alpha);
  g.fillRoundedRect(x, y, w, h, radius);
  g.lineStyle(2, stroke, 1);
  g.strokeRoundedRect(x, y, w, h, radius);
  return g;
}
