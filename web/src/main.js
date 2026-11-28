// 進入點：建立 Phaser 遊戲、註冊場景、測試模式掛勾。
import { CANVAS_W, CANVAS_H, COLORS, TEST_MODE, TEST_REAL_AUDIO, TEST_CANVAS } from './config.js';
import { installRenderScale, renderReport } from './render.js';
import { session } from './session.js';
import { BootScene } from './scenes/BootScene.js';
import { TitleScene } from './scenes/TitleScene.js';
import { NameScene } from './scenes/NameScene.js';
import { MapScene } from './scenes/MapScene.js';
import { UIScene } from './scenes/UIScene.js';
import { MenuScene } from './scenes/MenuScene.js';
import { ChapterEndScene } from './scenes/ChapterEndScene.js';
import { BattleScene } from './scenes/BattleScene.js';
import { GameOverScene } from './scenes/GameOverScene.js';
import { DreamChatScene } from './scenes/DreamChatScene.js';
import { artReport, walkKey, hasWalker } from './textures.js';
import { cloud, cloudApiBase } from './cloud-client.js';
import { loadAnalytics } from './analytics.js';
import { initAudio, audioDebugInfo } from './audio/index.js';

loadAnalytics();

const SCENES = [BootScene, TitleScene, NameScene, MapScene, UIScene, BattleScene, GameOverScene, DreamChatScene, MenuScene, ChapterEndScene];
// 畫布用 RENDER_SCALE 倍解析度繪製：每個場景建立前先把鏡頭放大（見 render.js）
installRenderScale(SCENES);

const game = new Phaser.Game({
  type: TEST_CANVAS ? Phaser.CANVAS : Phaser.AUTO,
  parent: 'game',
  width: CANVAS_W,
  height: CANVAS_H,
  backgroundColor: COLORS.bg,
  pixelArt: true,
  dom: { createContainer: true },
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  input: { activePointers: 3 },
  // ?test=1：完全不建立 AudioContext（聲音改用 NullBackend，只記錄要求播放了什麼）；?test=1&audio=1 才用真實後端
  audio: TEST_MODE && !TEST_REAL_AUDIO ? { noAudio: true } : {},
  // 順序＝繪製順序：Battle 蓋在（睡眠中的）Map／UI 上，Menu 一律 bringToTop
  scene: SCENES,
});

// 告訴 index.html 的載入監看（非 module 的小腳本）：模組圖已連結、執行到這裡且 Phaser 已建立，不必顯示「載入失敗」。
globalThis.__slBootWatch?.ok?.();

initAudio(game, { test: TEST_MODE && !TEST_REAL_AUDIO });

// 旋轉或改變視窗大小（例如遊戲中 375×667 → 667×375）：讓 FIT 重新計算畫布大小。
// 行動裝置旋轉時 innerWidth／innerHeight 可能晚一點才更新，所以下一幀與稍後各再算一次。
{
  const refit = () => {
    try { game.scale.refresh(); } catch { /* 遊戲尚未初始化完成時略過 */ }
  };
  const onResize = () => {
    refit();
    requestAnimationFrame(refit);
    setTimeout(refit, 250);
  };
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);
  window.visualViewport?.addEventListener('resize', onResize);
}

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    Object.values(o).forEach(deepFreeze);
  }
  return o;
}

// E2E 掛勾：只在 ?test=1 時暴露，而且只給唯讀的複本
if (TEST_MODE) {
  const ro = (v) => (v === undefined || v === null ? null : deepFreeze(structuredClone(v)));
  const activeScene = (key) => {
    const sc = game.scene.getScene(key);
    return sc && (sc.sys.isActive() || sc.sys.isPaused()) ? sc : null;
  };
  const api = Object.freeze({
    getState: () => {
      const s = session.snapshot();
      return s ? deepFreeze(structuredClone(s)) : null;
    },
    currentScene: () => session.scene,
    /**
     * 對話節點的序號與時間（E2E 確認按鍵已生效、分辨接續的對話用）：seq 每換一句或關閉就加 1；closeSeq 是最近一次關閉時的 seq；
     * openAt／closeAt 是最近一次顯示、關閉的遊戲時間；now 是目前的遊戲時間（毫秒）。
     */
    dialogueSeq: () => ({
      seq: session.dialogueSeq, closeSeq: session.dialogueCloseSeq,
      openAt: session.dialogueOpenAt, closeAt: session.dialogueCloseAt, now: game.loop.time,
    }),
    dialogue: () => (session.dialogueView ? deepFreeze(structuredClone(session.dialogueView)) : null),
    /** 標題選單各項是否可用、是否顯示橫向提示。不在標題畫面時為 null。 */
    title: () => ro(activeScene('Title')?.debugInfo()),
    /** 選單目前頁面與各項（含邏輯座標）。選單沒開時為 null。 */
    menu: () => ro(activeScene('Menu')?.debugInfo()),
    /** 意見回饋提示頁：{ open, blocked（新分頁被擋下）, origin（Title／Menu） }。沒開時為 null。 */
    feedback: () => ro(activeScene('Menu')?.feedbackInfo() ?? null),
    /** HUD 顯示的文字。不在地圖時為 null。 */
    hud: () => ro(activeScene('UI')?.debugInfo()),
    /** 對話選項按鈕的位置（邏輯座標 360×640）。 */
    choiceRects: () => ro(activeScene('UI')?.dialogue?.choiceRects() ?? []),
    /** 名牌排版：給定名字時名牌實際顯示的文字與寬度。 */
    nameplate: (name) => ro(activeScene('UI')?.dialogue?.nameplateLayout(String(name ?? '')) ?? null),
    /** 雲端存檔的唯讀狀態（不含權杖）：是否啟用、轉移碼、各槽記住的版本、最後的錯誤、API 位址。 */
    cloud: () => ro({ ...cloud.status(), apiBase: cloudApiBase() }),
    /** 戰鬥畫面的唯讀摘要：行動者、指令、敵我生命、被揭露的意圖、選單按鈕位置、結果、完整 log。不在戰鬥中時為 null。 */
    battle: () => ro(activeScene('Battle')?.debugInfo()),
    /** 戰鬥說明框的排版量測：每段文字換行後的行數、高度與框的位置（不改畫面）。 */
    measureHelp: (texts) => ro(activeScene('Battle')?.measureHelp(Array.isArray(texts) ? texts.map(String) : []) ?? null),
    /** 夢客自由交談畫面（訊息、剩餘句數、輸入框狀態、人機驗證、按鈕位置）。不在該畫面時為 null。 */
    chat: () => ro(activeScene('DreamChat')?.debugInfo()),
    /**
     * 聲音（M6）：{ backend（測試模式一律 'null'）, unlocked, catalog（目錄已載入）, settings, saved（最後一次寫入 localStorage 是否成功）,
     * lastSfx（最近實際送出播放的音效 id，靜音或音量 0 時不會增加）, requests（每個播放要求：id、result、t＝毫秒、
     * f＝送出時的 game.loop.frame（該步更新完成後的值））, hint／toast／toastRect（M 鍵提示與位置）, broken（無法播放的 cue）,
     * bgm／amb／battle／paused／music（M6 P3 的背景音樂與環境音）, scatter（響過的隨機單次音）,
     * real（?test=1&audio=1 的真實後端：context 狀態、master 增益、已載入的 buffer 數；NullBackend 時 null） }。
     */
    audio: () => ro(audioDebugInfo()),
    /** 畫布倍率（M7）：畫布尺寸、各場景鏡頭、放大倍率不是整數的像素圖。 */
    render: () => ro(renderReport(game)),
    /** 地圖場景的唯讀資訊（目前地圖、夢境視覺）。 */
    map: () => ro(activeScene('Map')?.debugInfo()),
    /** Game Over 畫面（標題、按鈕位置）。不在該畫面時為 null。 */
    gameOver: () => ro(activeScene('GameOver')?.debugInfo()),
    /** 美術覆蓋：資料裡出現但沒有專屬畫法的 sprite／tile／戰鬥背景，以及貼圖是否都已產生。 */
    art: () => {
      const rep = artReport(session.data);
      const tex = game.textures;
      const sprites = new Set();
      for (const m of session.data?.maps ?? []) for (const o of m.objects ?? []) if (typeof o.sprite === 'string') sprites.add(o.sprite);
      const hereMap = (session.data?.maps ?? []).find((m) => m.id === session.state?.location?.map);
      const here = (hereMap?.objects ?? []).map((o) => o.sprite);
      const fighters = [...(session.data?.characters ?? []), ...(session.data?.enemies ?? [])].map((c) => c.sprite ?? c.id);
      const missingTextures = [
        ...[...sprites, ...fighters].filter((n) => !tex.exists(`spr:${n}`)).map((n) => `spr:${n}`),
        ...fighters.filter((n) => !tex.exists(`bspr:${n}`)).map((n) => `bspr:${n}`),
        ...(session.data?.tiles ?? []).filter((t) => !tex.exists(`tile:${t.id}`)).map((t) => `tile:${t.id}`),
        ...(session.data?.encounters ?? []).filter((e) => e.bg && !tex.exists(`bg:${e.bg}`)).map((e) => `bg:${e.bg}`),
        // M7 走路角色：主角，以及目前這張地圖上有設定的 NPC（NPC 的走路圖在進地圖時才產生）
        ...['hero', ...here].filter((n) => hasWalker(n) && !tex.exists(walkKey(n))).map(walkKey),
      ];
      return ro({ ...rep, missingTextures });
    },
    /** 除錯資訊：場景順序、監聽器數量、光暈數量、章節結束畫面文字。 */
    debug: () => ro({
      // 繪製順序（後面的畫在上面），包含暫停中但仍顯示的場景
      sceneOrder: game.scene.scenes.filter((s) => s.sys.isActive() || s.sys.isPaused()).map((s) => s.sys.settings.key),
      listeners: Object.fromEntries(['Map', 'Title', 'ChapterEnd', 'Menu', 'UI', 'Battle', 'GameOver', 'DreamChat'].map((k) => {
        const sc = game.scene.getScene(k);
        return [k, {
          resume: sc?.events?.listenerCount('resume') ?? 0,
          keydown: sc?.input?.keyboard?.listenerCount('keydown') ?? 0,
        }];
      })),
      stateListeners: session.events.listenerCount('state'),
      glows: activeScene('Map')?.debugInfo().glows ?? null,
      chapterEnd: activeScene('ChapterEnd')?.debugInfo() ?? null,
    }),
  });
  Object.defineProperty(window, '__SL', { value: api, writable: false, configurable: false, enumerable: false });
}

export { game };
