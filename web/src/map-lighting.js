// M7 地圖光影：黑暗層（RenderTexture，平滑縮放）＋光源挖亮＋主角提燈＋飄動的霧＋鏡頭四周變暗。
// 設定來自 lighting.js（依環境音）；夢境地圖不套用。只加在地圖鏡頭上，介面不受影響。
// 測試模式（?test=1）：霧不飄、燈不搖曳，畫面可重現。
import { TILE, TEST_MODE, COLORS, MAP_VIEW } from './config.js';
import { lightingFor, lightSource, clusterLights, FLICKER } from './lighting.js';
import { mapSize, tileIdAt } from './core/grid.js';

/** 黑暗層的深度：在地磚、物件、主角之上，在夢境霧（20）之下。 */
export const DARK_DEPTH = 15;

/** Canvas 用的暗角貼圖（中央透明、四周變暗；寬高比和地圖可視範圍相同，平滑縮放，拉伸也看不出來）。 */
export const CANVAS_VIGNETTE = Object.freeze({ w: 240, h: Math.round((240 * MAP_VIEW.h) / MAP_VIEW.w), alpha: 0.3 });
function vignetteTexture(scene) {
  const key = 'fx:map-vignette';
  if (!scene.textures.exists(key)) {
    const { w, h } = CANVAS_VIGNETTE;
    const tex = scene.textures.createCanvas(key, w, h);
    const ctx = tex.getContext();
    const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) / 2);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, `rgba(0,0,0,${CANVAS_VIGNETTE.alpha})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    tex.refresh();
    tex.setFilter(Phaser.Textures.FilterMode.LINEAR); // 遊戲預設像素風（最近鄰）：放大後漸層會變色塊
  }
  return key;
}
export const FOG_DEPTH = 12; // 霧在黑暗層下面：暗處的霧被壓暗，燈旁的霧被照亮
const WARM_DEPTH = DARK_DEPTH + 1; // 暖色光（疊加）在黑暗層上面，照出地上的光圈
/** 黑暗層超出地圖的邊界（世界座標）：地圖比畫面小時，邊緣漸漸沒入背景色，不會硬切。 */
const MARGIN = TILE * 3;
const FEATHER = TILE * 2;
const LIGHT_KEY = 'fx:light';

/** 白色的放射狀漸層筆刷（挖亮黑暗用），只產生一次。 */
function ensureLightTexture(scene) {
  if (scene.textures.exists(LIGHT_KEY)) return;
  const size = 128;
  const tex = scene.textures.createCanvas(LIGHT_KEY, size, size);
  const ctx = tex.getContext();
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.85)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  tex.refresh();
  tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
}

/**
 * 四周變暗（Phaser Vignette）的參數。後製特效畫在整張畫布上，uv 的 y 從畫面底部往上算，
 * 所以中心要換算成「地圖可視範圍的中心」並翻轉 y。shader 在距離超過 radius 的地方直接全黑（硬邊），
 * 所以半徑要比可視範圍四角到中心的距離再大一點。
 */
export function vignetteParams(cam, W, H, strength = 0.24) {
  const x = (cam.x + cam.width / 2) / W;
  const y = 1 - (cam.y + cam.height / 2) / H;
  const corner = Math.hypot(cam.width / 2 / W, cam.height / 2 / H);
  return { x, y, radius: corner * 1.12, strength };
}

export class MapLighting {
  constructor(scene) {
    this.scene = scene;
    this.preset = null;
    this.rt = null;
    this.brush = null;
    this.brushes = [];
    this.holes = [];
    this.fogs = [];
    this.lights = [];
    this.warm = [];
    this.edges = null;
    this.vignette = null;
    this.mapId = null;
  }

  /** 換地圖時重建。map：地圖定義；回傳是否有套用光影。 */
  build(map) {
    this.clear();
    this.mapId = map?.id ?? null;
    this.preset = lightingFor(map);
    if (!this.preset) return false;
    const scene = this.scene;
    ensureLightTexture(scene);
    const { width, height } = mapSize(map);
    const mw = width * TILE;
    const mh = height * TILE;

    // 光源：glow 地形的格子中心偏上（燈罩的位置）
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const kind = tileIdAt(map, x, y);
        const src = lightSource(kind);
        if (src) this.lights.push({ x: x * TILE + TILE / 2, y: y * TILE + TILE / 3, ...src, kind, phase: (x * 7 + y * 13) % 10 });
      }
    }
    // 黑暗層每盞光源各挖一個洞（一整排窗戶每扇都亮）；暖色光才合併（一整排燈罩、彩繪玻璃疊加的暖色光會過曝）
    this.holes = this.lights;
    this.lights = clusterLights(this.lights);

    // 霧：一層平鋪的霧（在黑暗層下面）。只用一層：每多一層就多一次全地圖的繪製，低階手機的填充率有限
    if (this.preset.fog > 0) {
      const f = scene.add.tileSprite(0, 0, mw, mh, 'fx:fog').setOrigin(0).setDepth(FOG_DEPTH)
        .setAlpha(Math.min(0.5, this.preset.fog * 1.3)).setTileScale(1.8, 1.8);
      this.fogs.push(f);
    }

    // 黑暗層：比地圖大一圈（世界座標），用平滑縮放，地圖鏡頭放大 3 倍後仍然柔和
    this.mw = mw;
    this.mh = mh;
    this.rt = scene.add.renderTexture(-MARGIN, -MARGIN, mw + MARGIN * 2, mh + MARGIN * 2).setOrigin(0).setDepth(DARK_DEPTH);
    try { this.rt.texture.setFilter(Phaser.Textures.FilterMode.LINEAR); } catch { /* Canvas 模式不需要 */ }
    // 每個光源一支筆刷（位置、大小固定），提燈一支（跟著主角）：整批交給 rt.erase([...])，只做一輪繪製，
    // 而且 erase() 在 WebGL 與 Canvas 下都會用擦除模式（beginDraw／batchDraw 在 Canvas 下不會擦除）
    this.brushes = this.holes.map((l) => scene.make.image({ key: LIGHT_KEY, add: false })
      .setPosition(l.x + MARGIN, l.y + MARGIN).setDisplaySize(l.r * 2, l.r * 2));
    this.brush = this.preset.lantern
      ? scene.make.image({ key: LIGHT_KEY, add: false }).setDisplaySize(this.preset.lanternR * 2, this.preset.lanternR * 2).setAlpha(0.9)
      : null;
    this.webgl = scene.renderer?.type === Phaser.WEBGL;
    // 邊緣淡出：WebGL 用 Graphics 的漸層；Canvas 渲染器不支援 fillGradientStyle（會畫成硬邊色帶），改用 2D 漸層畫成貼圖
    this.edges = this.webgl ? this.makeEdges(mw, mh) : this.makeEdgesTexture(mw, mh);

    // 暖色光：每個光源一團疊加的光（顏色依光源），照出地上的光圈
    for (const l of this.lights) {
      const g = scene.add.image(l.x, l.y + TILE / 3, LIGHT_KEY).setDepth(WARM_DEPTH).setTint(l.color)
        .setBlendMode(Phaser.BlendModes.ADD).setDisplaySize(l.r * 1.8, l.r * 1.5);
      g.baseAlpha = Math.min(0.42, 0.32 * l.strength * this.preset.warm); // 上限：疊加的光再強也不會變成白色
      g.setAlpha(g.baseAlpha);
      this.warm.push({ img: g, light: l });
    }

    // 鏡頭四周變暗（只在 WebGL）：後製特效的座標是整張畫布，中心要換算到地圖可視範圍的中心
    const cam = scene.cameras.main;
    if (this.webgl && cam.postFX) {
      const v = vignetteParams(cam, scene.renderer.width, scene.renderer.height);
      this.vignette = cam.postFX.addVignette(v.x, v.y, v.radius, v.strength);
      // 記住鏡頭：場景關閉時 Phaser 會先銷毀鏡頭（cameras.main 變成 undefined），之後才輪到 clear()，
      // 要用這個參考才移除得掉；沒移除的後製特效會留著全畫布的緩衝區（GPU 記憶體洩漏）
      this.vignetteCam = cam;
    } else {
      // Canvas：沒有後製特效，改用放射漸層的貼圖蓋在鏡頭可視範圍上。
      // 跟著鏡頭：在鏡頭算完這一格的位置之後（FOLLOW_UPDATE）才擺，不會慢一格；場景 update 時的 worldView 是上一格的
      this.vignetteImg = scene.add.image(0, 0, vignetteTexture(scene)).setDepth(WARM_DEPTH + 1);
      this.followCam = cam;
      cam.on(Phaser.Cameras.Scene2D.Events.FOLLOW_UPDATE, this.followCamera, this);
      this.followCamera();
    }

    this.drawn = null;
    this.redraws = 0;
    this.redraw();
    return true;
  }

  /**
   * 每個畫格呼叫：霧飄動、暖色光搖曳（只改透明度，很便宜）；黑暗層只在主角移動時重畫（提燈跟著走）。
   * 測試模式：霧不飄、燈不搖曳。
   */
  update(time, delta) {
    if (!this.preset) return;
    if (!TEST_MODE) {
      for (const f of this.fogs) f.tilePositionX += (delta / 1000) * 7;
      const k = (phase) => 1 - FLICKER.depth * (0.5 + 0.5 * Math.sin((time / FLICKER.periodMs) * Math.PI * 2 + phase));
      for (const w of this.warm) w.img.setAlpha(w.img.baseAlpha * k(w.light.phase));
    }
    const p = this.scene.player;
    if (this.preset.lantern && p && (!this.drawn || this.drawn.x !== p.x || this.drawn.y !== p.y)) this.redraw();
    this.followCamera();
  }

  /** Canvas 的暗角貼圖：蓋滿鏡頭目前看得到的範圍。 */
  followCamera() {
    const v = this.scene.cameras.main?.worldView;
    if (this.vignetteImg && v && v.width > 0) this.vignetteImg.setPosition(v.centerX, v.centerY).setDisplaySize(v.width, v.height);
  }

  /** Canvas 用的邊緣淡出：和 makeEdges 一樣的形狀，用 2D 漸層畫進貼圖。 */
  makeEdgesTexture(mw, mh) {
    const W = mw + MARGIN * 2;
    const H = mh + MARGIN * 2;
    const key = `fx:edges:${W}x${H}`;
    this.edgesKey = key; // clear() 時移除（每張地圖大小不同，留著會越積越多）
    if (!this.scene.textures.exists(key)) {
      const tex = this.scene.textures.createCanvas(key, W, H);
      const ctx = tex.getContext();
      const c = Phaser.Display.Color.IntegerToColor(COLORS.bg);
      const rgba = (a) => `rgba(${c.red},${c.green},${c.blue},${a})`;
      const band = (x, y, w, h, x0, y0, x1, y1) => {
        const g = ctx.createLinearGradient(x0, y0, x1, y1);
        g.addColorStop(0, rgba(1));
        g.addColorStop(1, rgba(0));
        ctx.fillStyle = g;
        ctx.fillRect(x, y, w, h);
      };
      const x0 = MARGIN - FEATHER;
      const y0 = MARGIN - FEATHER;
      const x1 = MARGIN + mw;
      const y1 = MARGIN + mh;
      band(MARGIN, y0, mw, FEATHER, 0, y0, 0, MARGIN); // 上：外側不透明 → 地圖邊透明
      band(MARGIN, y1, mw, FEATHER, 0, y1 + FEATHER, 0, y1); // 下
      band(x0, MARGIN, FEATHER, mh, x0, 0, MARGIN, 0); // 左
      band(x1, MARGIN, FEATHER, mh, x1 + FEATHER, 0, x1, 0); // 右
      const corner = (cx, cy, x, y) => {
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, FEATHER);
        g.addColorStop(0, rgba(0));
        g.addColorStop(1, rgba(1));
        ctx.fillStyle = g;
        ctx.fillRect(x, y, FEATHER, FEATHER);
      };
      corner(MARGIN, MARGIN, x0, y0);
      corner(x1, MARGIN, x1, y0);
      corner(MARGIN, y1, x0, y1);
      corner(x1, y1, x1, y1);
      ctx.fillStyle = rgba(1);
      ctx.fillRect(0, 0, W, y0);
      ctx.fillRect(0, y1 + FEATHER, W, H - y1 - FEATHER);
      ctx.fillRect(0, y0, x0, y1 + FEATHER - y0);
      ctx.fillRect(x1 + FEATHER, y0, W - x1 - FEATHER, y1 + FEATHER - y0);
      tex.refresh();
    }
    return this.scene.make.image({ key, add: false }).setOrigin(0);
  }

  /** 地圖四周的淡出：從地圖邊緣往外 FEATHER 內由透明漸變成背景色，再往外全是背景色（畫進黑暗層，座標已加上 MARGIN）。 */
  makeEdges(mw, mh) {
    const g = this.scene.make.graphics({ add: false });
    const bg = COLORS.bg;
    const W = mw + MARGIN * 2;
    const H = mh + MARGIN * 2;
    const x0 = MARGIN - FEATHER;
    const y0 = MARGIN - FEATHER;
    const x1 = MARGIN + mw;
    const y1 = MARGIN + mh;
    // 漸層帶（貼著地圖外緣）
    g.fillGradientStyle(bg, bg, bg, bg, 1, 1, 0, 0).fillRect(MARGIN, y0, mw, FEATHER); // 上
    g.fillGradientStyle(bg, bg, bg, bg, 0, 0, 1, 1).fillRect(MARGIN, y1, mw, FEATHER); // 下
    g.fillGradientStyle(bg, bg, bg, bg, 1, 0, 1, 0).fillRect(x0, MARGIN, FEATHER, mh); // 左
    g.fillGradientStyle(bg, bg, bg, bg, 0, 1, 0, 1).fillRect(x1, MARGIN, FEATHER, mh); // 右
    g.fillGradientStyle(bg, bg, bg, bg, 1, 1, 1, 0).fillRect(x0, y0, FEATHER, FEATHER); // 四個角
    g.fillGradientStyle(bg, bg, bg, bg, 1, 1, 0, 1).fillRect(x1, y0, FEATHER, FEATHER);
    g.fillGradientStyle(bg, bg, bg, bg, 1, 0, 1, 1).fillRect(x0, y1, FEATHER, FEATHER);
    g.fillGradientStyle(bg, bg, bg, bg, 0, 1, 1, 1).fillRect(x1, y1, FEATHER, FEATHER);
    // 漸層帶外面：全是背景色
    g.fillStyle(bg, 1);
    g.fillRect(0, 0, W, y0).fillRect(0, y1 + FEATHER, W, H - y1 - FEATHER);
    g.fillRect(0, y0, x0, y1 + FEATHER - y0).fillRect(x1 + FEATHER, y0, W - x1 - FEATHER, y1 + FEATHER - y0);
    return g;
  }

  /**
   * 重畫黑暗層：填滿黑暗 → 所有光源與提燈一次擦掉（rt.erase 一整批）→ 邊緣淡出。
   * 每次只有 3 輪繪製，不會隨光源數量增加（逐一 erase 每次都要整張複製一次）。
   */
  redraw() {
    const { rt, preset } = this;
    if (!rt) return;
    rt.clear();
    rt.fill(preset.color, preset.dark);
    const p = this.scene.player;
    const list = [...this.brushes];
    if (this.brush && p) list.push(this.brush.setPosition(p.x + MARGIN, p.y + MARGIN));
    if (list.length) rt.erase(list);
    if (this.edges) rt.draw(this.edges);
    this.redraws = (this.redraws ?? 0) + 1;
    this.drawn = p ? { x: p.x, y: p.y } : { x: null, y: null };
  }

  clear() {
    this.rt?.destroy();
    this.rt = null;
    this.brush?.destroy();
    this.brush = null;
    for (const b of this.brushes ?? []) b.destroy();
    this.brushes = [];
    for (const f of this.fogs) f.destroy();
    this.fogs = [];
    for (const w of this.warm) w.img.destroy();
    this.warm = [];
    this.edges?.destroy();
    this.edges = null;
    if (this.edgesKey) {
      try { if (this.scene.textures.exists(this.edgesKey)) this.scene.textures.remove(this.edgesKey); } catch { /* 移除失敗也不影響遊戲 */ }
      this.edgesKey = null;
    }
    try { this.followCam?.off(Phaser.Cameras.Scene2D.Events.FOLLOW_UPDATE, this.followCamera, this); } catch { /* 鏡頭已銷毀 */ }
    this.followCam = null;
    this.vignetteImg?.destroy();
    this.vignetteImg = null;
    this.lights = [];
    this.holes = [];
    if (this.vignette) {
      try { this.vignetteCam?.postFX?.remove(this.vignette); } catch { /* 移除失敗也不影響遊戲 */ }
      this.vignette = null;
      this.vignetteCam = null;
    }
    this.preset = null;
  }

  /** E2E 用的摘要。 */
  info() {
    if (!this.preset) return null;
    return {
      map: this.mapId, dark: this.preset.dark, lights: this.lights.length, holes: this.holes.length, lantern: this.preset.lantern,
      fog: this.fogs.length, vignette: !!this.vignette || !!this.vignetteImg, edges: !!this.edges, renderer: this.webgl ? 'webgl' : 'canvas', depth: DARK_DEPTH, redraws: this.redraws ?? 0,
    };
  }
}
