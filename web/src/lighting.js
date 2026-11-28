// M7 光影設定：依地圖的環境音（amb）決定黑暗程度、色調、霧與主角提燈。
// 「像素世界，加上清晰的光」：地磚維持像素圖，黑暗與光用平滑的高解析度貼圖疊上去（見 MapScene 的 lighting）。
// 只作用在地圖鏡頭，HUD、對話框、按鈕不受影響。
import { isDreamMap } from './core/dream.js';

/**
 * 環境預設：dark＝黑暗層的不透明度（0～0.75）、color＝黑暗的色調、fog＝飄動霧層的不透明度、
 * lantern＝主角是否帶提燈（暗處需要）、warm＝光源的暖色光暈強度倍率。
 */
export const LIGHT_PRESETS = Object.freeze({
  amb_rain: { dark: 0.68, color: 0x050914, fog: 0.3, lantern: true, warm: 1.2 }, // 雨夜街道
  amb_rain_sea: { dark: 0.68, color: 0x050a14, fog: 0.34, lantern: true, warm: 1.2 }, // 雨夜港口
  amb_harbor: { dark: 0.56, color: 0x081020, fog: 0.36, lantern: true, warm: 1.1 }, // 港口、燈塔
  amb_wind: { dark: 0.42, color: 0x0a0c18, fog: 0.1, lantern: false, warm: 1 }, // 禮拜堂
  amb_rain_in: { dark: 0.36, color: 0x120c08, fog: 0, lantern: false, warm: 1 }, // 室內，聽得到雨聲
  amb_machine: { dark: 0.24, color: 0x0e0c0a, fog: 0, lantern: false, warm: 0.9 }, // 事務所、倉庫
  amb_sewer: { dark: 0.7, color: 0x040806, fog: 0.12, lantern: true, warm: 1.2 }, // 下水道
});
/** 個別地圖的例外（覆寫環境預設的部分欄位）。 */
const MAP_OVERRIDES = Object.freeze({
  office_dawn: { dark: 0.08, color: 0x1a1410, warm: 0.5 }, // 黎明：天快亮了
});
const DEFAULT_PRESET = Object.freeze({ dark: 0.4, color: 0x080a12, fog: 0, lantern: false, warm: 1 });

/** 夢境或沒有環境音的地圖（鐘塔之夢）：沿用夢境效果，不套光影。 */
export const isDreamLike = (map) => !map || isDreamMap(map) || !map.amb;

/** 地圖的光影設定；夢境類地圖回傳 null。 */
export function lightingFor(map) {
  if (isDreamLike(map)) return null;
  return Object.freeze({ ...DEFAULT_PRESET, ...(LIGHT_PRESETS[map.amb] ?? {}), ...(MAP_OVERRIDES[map.id] ?? {}) });
}

/**
 * 光源地形：r＝光照半徑（邏輯像素；一格 24）、color＝暖色光的顏色、strength＝暖色光強度（0～1）。
 * 窗戶是弱光：讓建築正面有生活感，但不會比路燈亮。
 */
const LIGHT_SOURCES = Object.freeze({
  gas_lamp: { r: 68, color: 0xffb060, strength: 1 },
  wall_lamp: { r: 56, color: 0xffb060, strength: 0.9 },
  candle_stand: { r: 46, color: 0xffa050, strength: 0.8 },
  lamp_lens: { r: 96, color: 0xfff0c0, strength: 1 },
  stained_glass: { r: 52, color: 0x9fb4ff, strength: 0.6 },
  clock_face: { r: 48, color: 0xf0e6c0, strength: 0.6 },
  window: { r: 30, color: 0xffc070, strength: 0.45 },
});
/** 地形的光源設定；不是光源回傳 null。 */
export function lightSource(tileId) {
  return LIGHT_SOURCES[tileId] ?? null;
}
/** 光源地形的光照半徑（邏輯像素）；不是光源回傳 0。 */
export function lightRadius(tileId) {
  return LIGHT_SOURCES[tileId]?.r ?? 0;
}
/** 主角提燈的光照半徑（邏輯像素）。 */
export const LANTERN_RADIUS = 46;

/** 燈光搖曳：週期至少 1 秒、亮度變化不超過 15%（光敏性安全：1 秒內不會有 3 次明暗交替）。 */
export const FLICKER = Object.freeze({ periodMs: 2400, depth: 0.08 });
