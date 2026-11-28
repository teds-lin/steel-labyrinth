// 畫布倍率（M7）：每個場景建立前，把主鏡頭設成以左上角為原點、放大 RENDER_SCALE 倍，
// 讓場景照舊用 360×640 的邏輯座標排版，實際卻畫在 RENDER_SCALE 倍的畫布上。
// 地圖場景會在自己的 create 裡另外設定可視範圍與放大倍率（見 MapScene）。
import { RENDER_SCALE, WIDTH } from './config.js';

/** 像素圖的實際放大倍率是否為整數（容許浮點誤差；負數是翻轉，看絕對值）。 */
export function isIntegerScale(s) {
  const a = Math.abs(s);
  return a >= 0.5 && Math.abs(a - Math.round(a)) < 1e-6;
}

/**
 * 鏡頭震動的強度換算：Phaser 的震動位移是「強度 × 鏡頭寬 × zoom」，又放進已經乘過 zoom 的矩陣，
 * 所以畫布 2 倍、鏡頭 zoom 2 之後會變成原本的 4 倍。換算成「和原本 360 寬、zoom 1 時一樣的邏輯位移」。
 */
export function shakeIntensity(cam, intensity) {
  return (intensity * WIDTH * RENDER_SCALE) / (cam.width * cam.zoom * cam.zoom);
}
/** 震動鏡頭（強度沿用原本 360×640 時的數值）。 */
export function shakeCamera(scene, duration, intensity) {
  const cam = scene.cameras.main;
  cam.shake(duration, shakeIntensity(cam, intensity));
}

/** 介面場景的主鏡頭：左上角為原點、放大 RENDER_SCALE 倍。 */
export function applyUiCamera(scene) {
  const cam = scene.cameras.main;
  cam.setOrigin(0, 0);
  cam.setZoom(RENDER_SCALE);
}

/**
 * 包裝每個場景類別的 create：先套用介面鏡頭，再執行原本的 create。
 * 場景每次 start／restart 都會呼叫 create，所以每次都會重新套用。
 */
export function installRenderScale(sceneClasses) {
  for (const S of sceneClasses) {
    const orig = S.prototype.create;
    if (orig?.__renderScaled) continue;
    const wrapped = function createWithRenderScale(...args) {
      applyUiCamera(this);
      return orig?.apply(this, args);
    };
    wrapped.__renderScaled = true;
    S.prototype.create = wrapped;
  }
}

/**
 * E2E 用的報告：畫布尺寸、每個顯示中場景的鏡頭，以及放大倍率不是整數的像素圖（NEAREST 貼圖）。
 * 一般文字（LINEAR）、光暈等平滑貼圖不檢查；像素字型的文字（NEAREST）要檢查；旋轉中的物件不檢查。
 */
export function renderReport(game) {
  const scenes = game.scene.scenes
    .filter((s) => s.sys.isActive() || s.sys.isPaused())
    .map((scene) => {
      const cams = scene.cameras.cameras.map((c) => ({
        zoom: c.zoom, originX: c.originX, originY: c.originY, x: c.x, y: c.y, w: c.width, h: c.height,
        fx: c.postPipelines?.length ?? 0, // 後製特效數量（光影的四周變暗只加在地圖鏡頭；postFX 的特效掛在 postPipelines，不在 postFX.list）
      }));
      const cam = scene.cameras.main;
      const offenders = [];
      const walk = (list) => {
        for (const o of list) {
          if (typeof o.willRender === 'function' && !o.willRender(cam)) continue;
          if (o.list) { walk(o.list); continue; }
          if (!o.texture || !o.frame) continue;
          const src = o.texture.source?.[0];
          if (!src || src.scaleMode !== 1) continue; // 只看 NEAREST（像素圖與像素字；一般文字是 LINEAR）
          if (o.texture.key === '__DEFAULT' || o.texture.key === '__MISSING' || o.texture.key === '__WHITE') continue;
          const m = o.getWorldTransformMatrix?.();
          if (!m || Math.abs(m.rotationNormalized ?? m.rotation ?? 0) > 1e-6) continue;
          const sx = m.scaleX * cam.zoom;
          const sy = m.scaleY * cam.zoom;
          if (!isIntegerScale(sx) || !isIntegerScale(sy)) {
            offenders.push({ type: o.type, key: o.texture.key, frame: String(o.frame.name), sx: +sx.toFixed(3), sy: +sy.toFixed(3) });
          }
        }
      };
      walk(scene.children.list);
      return { key: scene.sys.settings.key, cams, offenders };
    });
  return { canvas: { w: game.canvas.width, h: game.canvas.height }, scenes };
}
