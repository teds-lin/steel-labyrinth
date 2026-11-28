// M7 招牌畫面（只加在地圖鏡頭，介面不受影響；只改畫面，不影響規則）：
// - 崩解：崩解值越高，畫面越褪色（玩家不用看數字也感覺得到快撐不住）。
// - 殘響：發動時畫面短暫泛成舊照片的褐色，像看見「過去」。
// 光敏性安全：殘響一次只有一個淡入淡出，兩次之間至少 1 秒；崩解的褪色只隨數值慢慢變化。
// 只在 WebGL（Canvas 渲染器沒有後製特效，略過）。測試模式不播動畫，但崩解的褪色照樣套用（可檢查）。
import { TEST_MODE } from './config.js';

/** 崩解值 → 飽和度調整（Phaser ColorMatrix.saturate 的參數，負數＝褪色）：20 以下不變，100 時 -0.55。 */
export function collapseSaturation(collapse) {
  const c = Number.isFinite(collapse) ? Math.min(100, Math.max(0, collapse)) : 0;
  if (c <= 20) return 0;
  return (-0.55 * (c - 20)) / 80;
}

/** 殘響的舊照片色：淡入、停留、淡出（毫秒），兩次之間至少 minIntervalMs。 */
export const ECHO_PULSE = Object.freeze({ inMs: 220, holdMs: 260, outMs: 420, alpha: 0.65, minIntervalMs: 1200 });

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

  /** 依目前的崩解值更新褪色（數值沒變就不動）。 */
  setCollapse(collapse) {
    const s = collapseSaturation(collapse);
    if (s === this.saturation && (s === 0 || this.collapseFx)) return;
    this.saturation = s;
    if (!this.enabled) return;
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
    if (!this.enabled || TEST_MODE) return true;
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
    this.collapseFx = null;
    this.echoFx = null;
    this.saturation = 0;
  }

  /** E2E 用的摘要。 */
  info() {
    return { saturation: this.saturation, collapseFx: !!this.collapseFx, pulses: this.pulses };
  }
}
