// M7 招牌畫面（只加在地圖鏡頭，介面不受影響；只改畫面，不影響規則）：
// - 崩解：崩解值越高，畫面越褪色（玩家不用看數字也感覺得到快撐不住）。
// - 殘響：發動時畫面短暫泛成舊照片的褐色，像看見「過去」。
// 光敏性安全：殘響一次只有一個淡入淡出，兩次之間至少 1 秒；崩解的褪色只隨數值慢慢變化。
// WebGL 用後製特效（ColorMatrix）；Canvas 渲染器沒有後製特效，改用半透明的色層蓋在鏡頭可視範圍上（崩解：冷灰色、殘響：褐色）。
// 測試模式不播動畫，但崩解的褪色照樣套用（可檢查）。
import { TEST_MODE } from './config.js';

/** 崩解值 → 飽和度調整（Phaser ColorMatrix.saturate 的參數，負數＝褪色）：20 以下不變，100 時 -0.55。 */
export function collapseSaturation(collapse) {
  const c = Number.isFinite(collapse) ? Math.min(100, Math.max(0, collapse)) : 0;
  if (c <= 20) return 0;
  return (-0.55 * (c - 20)) / 80;
}

/** 殘響的舊照片色：淡入、停留、淡出（毫秒），兩次之間至少 minIntervalMs。 */
export const ECHO_PULSE = Object.freeze({ inMs: 220, holdMs: 260, outMs: 420, alpha: 0.65, minIntervalMs: 1200 });

/**
 * Canvas 的替代色層（色彩相乘：只會變暗、變色，不會把地圖外的黑底刷亮）：
 * 崩解＝冷灰藍（透明度隨褪色程度，最多 0.6）、殘響＝暖褐（最高 0.55）。
 * 深度 21：在夢境的霧（20）之上，和 WebGL 的後製特效一樣蓋住整個地圖畫面。
 */
export const CANVAS_FALLBACK = Object.freeze({ collapseColor: 0x9aa4b4, collapseMax: 0.6, echoColor: 0xd0a060, echoAlpha: 0.55, depth: 21 });
export const collapseOverlayAlpha = (saturation) => Math.min(CANVAS_FALLBACK.collapseMax, Math.max(0, (-saturation / 0.55) * CANVAS_FALLBACK.collapseMax));

/** 距離上次觸發夠久才再觸發（last：上次的時間，null＝還沒觸發過）。 */
export function canPulse(last, now) {
  return last === null || now - last >= ECHO_PULSE.minIntervalMs;
}

export class SignatureFx {
  constructor(scene) {
    this.scene = scene;
    this.collapseFx = null;
    this.echoFx = null;
    this.saturation = 0;
    this.lastPulse = null;
    this.pulses = 0;
    // 記住鏡頭：場景關閉時 Phaser 會先銷毀鏡頭（cameras.main 變成 undefined），之後才輪到 clear()，
    // 要用這個參考才移除得掉後製特效（不然全畫布的緩衝區會洩漏）
    this.cam = scene.cameras.main;
  }

  get enabled() {
    return this.scene.renderer?.type === Phaser.WEBGL && !!this.cam?.postFX;
  }

  /** Canvas 的替代色層（第一次用到才建立）。 */
  layer(name, color) {
    if (!this[name]) {
      this[name] = this.scene.add.rectangle(0, 0, 4, 4, color, 1).setAlpha(0).setDepth(CANVAS_FALLBACK.depth).setBlendMode(Phaser.BlendModes.MULTIPLY);
      // 鏡頭算完這一格的位置後（FOLLOW_UPDATE）才擺，不會慢一格；只註冊一次
      if (!this.following) {
        this.cam?.on(Phaser.Cameras.Scene2D.Events.FOLLOW_UPDATE, this.update, this);
        this.following = true;
      }
      this.update();
    }
    return this[name];
  }

  /** Canvas 的色層蓋滿鏡頭目前看得到的範圍（鏡頭跟隨時每格由 FOLLOW_UPDATE 呼叫；場景 update 也呼叫一次，鏡頭平移時用）。 */
  update() {
    const v = this.cam?.worldView;
    if (!v || v.width <= 0) return;
    for (const r of [this.collapseLayer, this.echoLayer]) if (r) r.setPosition(v.centerX, v.centerY).setSize(v.width, v.height);
  }

  /** 依目前的崩解值更新褪色（數值沒變就不動）。 */
  setCollapse(collapse) {
    const s = collapseSaturation(collapse);
    if (s === this.saturation && (s === 0 || this.collapseFx)) return;
    this.saturation = s;
    if (!this.enabled) {
      if (s !== 0 || this.collapseLayer) this.layer('collapseLayer', CANVAS_FALLBACK.collapseColor).setAlpha(collapseOverlayAlpha(s));
      return;
    }
    if (s === 0) {
      if (this.collapseFx) this.remove(this.collapseFx);
      this.collapseFx = null;
      return;
    }
    if (!this.collapseFx) this.collapseFx = this.cam.postFX.addColorMatrix();
    this.collapseFx.saturate(s); // saturate 不疊加時會先 reset（alpha 也回到 1）
  }

  /** 殘響發動：畫面短暫泛成舊照片色（太密集時略過）。 */
  echoPulse() {
    const now = this.scene.time.now;
    if (!canPulse(this.lastPulse, now)) return false;
    this.lastPulse = now;
    this.pulses += 1;
    if (TEST_MODE) return true;
    if (!this.enabled) {
      const r = this.layer('echoLayer', CANVAS_FALLBACK.echoColor);
      this.scene.tweens.killTweensOf(r);
      r.setAlpha(0);
      this.scene.tweens.chain({
        targets: r,
        tweens: [
          { alpha: CANVAS_FALLBACK.echoAlpha, duration: ECHO_PULSE.inMs, ease: 'Sine.easeOut' },
          { alpha: CANVAS_FALLBACK.echoAlpha, duration: ECHO_PULSE.holdMs },
          { alpha: 0, duration: ECHO_PULSE.outMs, ease: 'Sine.easeIn' },
        ],
      });
      return true;
    }
    if (!this.echoFx) {
      this.echoFx = this.cam.postFX.addColorMatrix();
      this.echoFx.sepia();
    }
    const fx = this.echoFx;
    this.scene.tweens.killTweensOf(fx);
    fx.alpha = 0;
    this.scene.tweens.chain({
      targets: fx,
      tweens: [
        { alpha: ECHO_PULSE.alpha, duration: ECHO_PULSE.inMs, ease: 'Sine.easeOut' },
        { alpha: ECHO_PULSE.alpha, duration: ECHO_PULSE.holdMs },
        { alpha: 0, duration: ECHO_PULSE.outMs, ease: 'Sine.easeIn' },
      ],
      // 淡出後移除：即使 alpha 0，後製特效仍然每個畫格做一次全畫布繪製
      onComplete: () => {
        if (this.echoFx === fx) {
          this.remove(fx);
          this.echoFx = null;
        }
      },
    });
    return true;
  }

  remove(fx) {
    try { this.cam?.postFX?.remove(fx); } catch { /* 移除失敗也不影響遊戲 */ }
  }

  clear() {
    if (this.collapseFx) this.remove(this.collapseFx);
    if (this.echoFx) {
      this.scene.tweens.killTweensOf(this.echoFx);
      this.remove(this.echoFx);
    }
    if (this.following) {
      try { this.cam?.off(Phaser.Cameras.Scene2D.Events.FOLLOW_UPDATE, this.update, this); } catch { /* 鏡頭已銷毀 */ }
      this.following = false;
    }
    for (const name of ['collapseLayer', 'echoLayer']) {
      if (this[name]) { this.scene.tweens?.killTweensOf(this[name]); this[name].destroy(); }
      this[name] = null;
    }
    this.collapseFx = null;
    this.echoFx = null;
    this.saturation = 0;
  }

  /** E2E 用的摘要。 */
  info() {
    return { saturation: this.saturation, collapseFx: !!this.collapseFx, collapseLayer: this.collapseLayer ? this.collapseLayer.alpha : null, pulses: this.pulses };
  }
}
