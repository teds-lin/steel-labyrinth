import { titleFooter, TITLE_KEY_HINT } from '../ui/m5-view.js';
// 標題畫面：遊戲名稱、新遊戲、繼續（沒有可讀存檔時停用）、用轉移碼接續（雲端存檔）、設定（聲音，M6）、意見回饋、霧氣飄動。
import { WIDTH, HEIGHT, COLORS, TEST_MODE } from '../config.js';
import { session, claimKey } from '../session.js';
import { addText, ButtonList, addPixelText } from '../ui/widgets.js';
import { FEEDBACK_LABEL } from '../ui/feedback.js';
import { SETTINGS_LABEL } from '../ui/audio-view.js';

export class TitleScene extends Phaser.Scene {
  constructor() { super('Title'); }

  create() {
    session.scene = 'Title';
    session.reset();
    this.cameras.main.setBackgroundColor(COLORS.bg);
    this.drawBackdrop();
    this.drawFog();

    addPixelText(this, WIDTH / 2, 170, '鋼鐵迷都', { n: 8, color: '#f0d2a0', outline: '#2a1a0c' }).setOrigin(0.5);
    addText(this, WIDTH / 2, 222, '蒸汽與迷霧交織的城市', { fontSize: '15px', color: COLORS.textDim }).setOrigin(0.5);

    // 只要有任何非空的存檔槽（包含損壞、版本較新）就可以按「繼續」，在讀取選單裡看到狀態
    const hasSave = session.hasAnySave();
    this.buildMainMenu(hasSave);
    // 操作說明分兩行（13px 一行放不下；等比縮小會讓字變回 11px 左右）：最後一個按鈕下緣 572，兩行約 578～612
    this.keyHint = addText(this, WIDTH / 2, HEIGHT - 45, TITLE_KEY_HINT.replace('　E ', '\nE '), {
      fontSize: '13px', color: COLORS.textDisabled, align: 'center', lineSpacing: 2,
    }).setOrigin(0.5);
    this.afterMenu();
  }

  /** 主選單。五個按鈕（M6 加「設定」）：從 y=316 起排、高 48、間距 10，最後一個下緣 572，不壓到下方的操作說明（約 581 起）。 */
  buildMainMenu(hasSave = session.hasAnySave()) {
    this.menu?.destroy();
    this.inNewGameMenu = false;
    this.menu = new ButtonList(this, {
      x: WIDTH / 2, y: 316, w: 220, h: 48, gap: 10,
      items: [
        { label: '新遊戲', onSelect: () => this.startNew() },
        {
          label: '繼續', enabled: hasSave, onSelect: () => this.openLoad(),
          sub: hasSave ? null : (session.storageAvailable ? '目前沒有存檔' : '瀏覽器封鎖了儲存空間'),
        },
        {
          label: '用轉移碼接續', enabled: session.storageAvailable, onSelect: () => this.openTransfer(),
          sub: session.storageAvailable ? null : '瀏覽器封鎖了儲存空間',
        },
        { label: SETTINGS_LABEL, onSelect: () => this.openSettings() },
        { label: FEEDBACK_LABEL, onSelect: () => this.openFeedback() },
      ],
    });
  }

  /**
   * 新遊戲：manifest 有其他起點（alt_starts，例如「從第二部開始」）時，先選從哪裡開始；沒有就直接取名。
   * 子選單和主選單同一個位置（從頭開始＋各起點＋返回）。
   */
  startNew() {
    const alts = (session.data?.manifest?.alt_starts ?? []).filter((a) => a && typeof a.id === 'string' && typeof a.label === 'string');
    if (alts.length === 0) { this.scene.start('Name'); return; }
    this.menu.destroy();
    this.inNewGameMenu = true; // Esc 回主選單
    this.menu = new ButtonList(this, {
      x: WIDTH / 2, y: 316, w: 220, h: 48, gap: 10,
      items: [
        { label: '從頭開始', onSelect: () => this.scene.start('Name') },
        ...alts.map((a) => ({ label: a.label, onSelect: () => this.scene.start('Name', { altStart: a.id }) })),
        { label: '返回', onSelect: () => this.buildMainMenu() },
      ],
    });
  }

  /** 原本接在主選單後面的設定（字型不同時縮小操作說明等）。 */
  afterMenu() {
    // 字型不同時寬度會變：真的還放不下才等比縮小，左右各留 8
    if (this.keyHint.width > WIDTH - 16) this.keyHint.setScale((WIDTH - 16) / this.keyHint.width);
    const footer = titleFooter(session.data);
    if (footer) {
      addText(this, WIDTH / 2, HEIGHT - 15, footer, { fontSize: '13px', color: COLORS.textDisabled }).setOrigin(0.5);
    }

    // 橫向手機（高度不夠）：本版沒有橫向版面，提示改用直向
    this.landscapeHint = addText(this, WIDTH / 2, 28, '建議直向遊玩', {
      fontSize: '14px', color: '#ffe2b0', backgroundColor: '#1a1f28dd', padding: { x: 12, y: 6 },
    }).setOrigin(0.5).setDepth(50);
    const onResize = () => this.updateLandscapeHint();
    this.scale.on('resize', onResize);
    window.addEventListener('resize', onResize);
    this.events.once('shutdown', () => {
      this.scale.off('resize', onResize);
      window.removeEventListener('resize', onResize);
    });
    this.updateLandscapeHint();

    this.input.keyboard.on('keydown', (ev) => {
      if (ev.repeat || !claimKey(ev)) return; // 按住不放的自動重複不算（避免「新遊戲」連帶選中子選單的第一項）
      if (this.inNewGameMenu && ev.code === 'Escape') { this.buildMainMenu(); return; }
      this.menu.handleKey(ev.code);
    });
    this.events.on('resume', this.onResume, this);
    this.events.once('shutdown', () => this.events.off('resume', this.onResume, this));
  }

  onResume() { session.scene = 'Title'; }

  updateLandscapeHint() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.landscapeHint?.setVisible(w > h && h < 500);
  }

  /** E2E 用的唯讀資訊。 */
  debugInfo() {
    return {
      items: this.menu.buttons.map((b, i) => ({
        label: b.label.text, enabled: b.enabled, focused: i === this.menu.index, sub: b.sub?.text ?? null, x: b.x, y: b.y, w: b.w, h: b.h,
      })),
      landscapeHint: !!this.landscapeHint?.visible,
      hintWidth: this.keyHint.displayWidth,
    };
  }

  openTransfer() {
    this.scene.pause();
    this.scene.launch('Menu', { mode: 'transfer', from: 'Title' });
  }

  /** 設定（聲音）：選單場景的 settings 模式疊在標題上，關閉後回到標題。 */
  openSettings() {
    this.scene.pause();
    this.scene.launch('Menu', { mode: 'settings', from: 'Title' });
  }

  /** 意見回饋：提示頁（選單場景的 feedback 模式）疊在標題上，關閉後回到標題。 */
  openFeedback() {
    this.scene.pause();
    this.scene.launch('Menu', { mode: 'feedback', from: 'Title' });
  }

  openLoad() {
    this.scene.pause();
    this.scene.launch('Menu', { mode: 'load', from: 'Title' });
  }

  drawBackdrop() {
    const g = this.add.graphics();
    // 遠方的城市剪影＋煤氣燈
    g.fillStyle(0x161b23, 1);
    const rand = new Phaser.Math.RandomDataGenerator(['steel']);
    let x = 0;
    while (x < WIDTH) {
      const w = rand.between(24, 54);
      const h = rand.between(60, 170);
      g.fillRect(x, HEIGHT - 110 - h, w, h + 110);
      x += w + rand.between(0, 6);
    }
    g.fillStyle(0x1d232d, 1);
    g.fillRect(0, HEIGHT - 120, WIDTH, 120);
    for (let i = 0; i < 5; i++) {
      const lx = 30 + i * 75;
      this.add.image(lx, HEIGHT - 150, 'fx:glow').setScale(1.4).setAlpha(0.8);
      g.fillStyle(0x0d1015, 1);
      g.fillRect(lx - 1, HEIGHT - 150, 3, 50);
      g.fillStyle(COLORS.gas, 1);
      g.fillRect(lx - 3, HEIGHT - 156, 7, 7);
    }
  }

  drawFog() {
    this.fog = [];
    for (let i = 0; i < 7; i++) {
      const img = this.add.image(Phaser.Math.Between(-60, WIDTH + 60), 120 + i * 70, 'fx:fog')
        .setScale(3 + (i % 3)).setAlpha(0.35 + (i % 2) * 0.15);
      img.speed = 6 + (i % 4) * 4;
      this.fog.push(img);
    }
  }

  update(_t, delta) {
    if (TEST_MODE) return; // 測試模式關閉霧氣動畫
    for (const img of this.fog) {
      img.x += (img.speed * delta) / 1000;
      if (img.x - img.displayWidth / 2 > WIDTH) img.x = -img.displayWidth / 2;
    }
  }
}
