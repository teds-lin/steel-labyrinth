// 地圖：繪製地形與物件、主角格子移動（補間）、鏡頭跟隨、出口／觸發點／互動。
// 劇情流程（對話 → pending 的 battle／goto → 戰鬥 → on_win 對話 → …）都在這裡依序 await。
import { TILE, MAP_ZOOM, MAP_VIEW, RENDER_SCALE, COLORS, TEST_MODE, battleSeed } from '../config.js';
import { MapLighting } from '../map-lighting.js';
import { SignatureFx } from '../signature-fx.js';
import { session } from '../session.js';
import { step, enterMap, mapSize, tileIdAt, objectVisible, isUnlocked, fleeBackLocation } from '../core/grid.js';
import { takePending } from '../core/effects.js';
import { facingTarget } from '../core/interact.js';
import { tileKey, spriteKey, walkKey, ensureWalker } from '../textures.js';
import { walkFrameName } from '../doll.js';
import { ACTOR_ORIGIN_Y, actorDepth, faceToward, nextFoot, NPC_DEFAULT_DIR, STAND_AFTER } from '../actor-view.js';
import { investigateFacing, echoFacing, loadNotice } from '../adapters.js';
import { isDreamMap, enterDream, wakeUp, guestFor, dreamChoiceDialogue, notOpenDialogue } from '../core/dream.js';
import { resolveEnding } from '../core/ending.js';
import { promoteFailedDialogue, heroTagLabel } from '../ui/m5-view.js';
import { screenOf } from '../ui/DialogueBox.js';
import { cloud } from '../cloud-client.js';

const MOVE_MS = 150;

export class MapScene extends Phaser.Scene {
  constructor() { super('Map'); }

  init(data) {
    this.intro = Array.isArray(data?.intro) ? data.intro : [];
    this.notice = loadNotice(data?.notices);
  }

  create() {
    session.scene = 'Map';
    this.moving = false;
    this.busy = false;
    this.flow = 0;
    this.queued = null;
    this.triggerFrom = null;
    this.ended = false;
    const cam = this.cameras.main;
    // 畫布是 RENDER_SCALE 倍：可視範圍換成畫布像素，放大倍率也乘上去（實際 1.5 × 2 ＝ 3，整數倍才不會格子大小不一）。
    // 鏡頭要跟著主角置中，所以原點維持在中心（介面場景是左上角，見 render.js）。
    cam.setOrigin(0.5, 0.5);
    cam.setViewport(MAP_VIEW.x * RENDER_SCALE, MAP_VIEW.y * RENDER_SCALE, MAP_VIEW.w * RENDER_SCALE, MAP_VIEW.h * RENDER_SCALE);
    cam.setZoom(MAP_ZOOM * RENDER_SCALE);
    cam.setBackgroundColor(COLORS.bg);
    cam.setRoundPixels(true);

    this.cursors = this.input.keyboard.createCursorKeys();
    this.wasd = this.input.keyboard.addKeys('W,A,S,D', false);

    this.backdrop = this.add.container(0, 0).setDepth(-5); // 夢境的鐘面背景
    this.layer = this.add.container(0, 0);
    this.objLayer = this.add.container(0, 0);
    // M7：主角與 NPC 是 24×32 的走路圖，位置是格子中心、腳底對齊格子底部，深度依 y 排序（見 actor-view.js）
    this.player = this.add.image(0, 0, walkKey('hero'), walkFrameName('down', 0)).setOrigin(0.5, ACTOR_ORIGIN_Y).setDepth(actorDepth(0));
    this.foot = 2;
    this.actors = [];
    this.fogLayer = this.add.container(0, 0).setDepth(20); // 夢境的霧
    this.lighting = new MapLighting(this); // M7：現實地圖的黑暗、光源、提燈、霧
    this.events.once('shutdown', () => this.lighting.clear());
    this.signature = new SignatureFx(this); // M7：崩解越高越褪色、殘響的舊照片色
    this.events.once('shutdown', () => this.signature.clear());
    this.buildMap();

    // 第一段對話從黑幕開始（screen: "dark"）：介面一建好就是黑的，不會先閃一下亮的地圖
    const dark = screenOf(session.dialogueById(this.intro[0])) === 'dark';
    if (!this.scene.isActive('UI')) this.scene.launch('UI', { dark });
    else if (dark) this.ui.darkScreen(true);
    this.scene.bringToTop('UI');

    const onState = () => {
      this.refreshObjects();
      this.signature.setCollapse(session.state?.collapse);
    };
    session.events.on('state', onState);
    this.events.once('shutdown', () => {
      session.events.off('state', onState);
    });
    // resume 監聽器：場景的 events 跨 restart 保留，所以要在 shutdown 時拿掉，否則每次讀檔多一個
    this.events.on('resume', this.onResume, this);
    this.events.on('wake', this.onResume, this);
    this.events.once('shutdown', () => {
      this.events.off('resume', this.onResume, this);
      this.events.off('wake', this.onResume, this);
    });

    if (this.notice) {
      const msg = this.notice;
      this.notice = null;
      this.waitUi().then(() => { if (!this.ended) this.ui.toast(msg, 2600); });
    }

    // 新遊戲的開場對話（UI 場景要等它 create 完）
    if (this.intro.length) {
      const list = this.intro;
      this.intro = [];
      this.flow += 1; // 開場對話開始前就鎖住移動
      this.time.delayedCall(0, () => {
        this.flow -= 1;
        this.runDialogues(list);
      });
    }
  }

  onResume() { session.scene = 'Map'; }

  get ui() { return this.scene.get('UI'); }

  /** E2E 用的唯讀資訊。 */
  debugInfo() {
    return {
      glows: this.glowCount ?? 0, map: this.currentMapId ?? null,
      dream: this.dreamView ?? null, // 夢境視覺：{ fog, clock, tinted }；現實地圖為 null
      lighting: this.lighting?.info() ?? null, // M7 光影：{ map, dark, lights, lantern, fog, vignette, depth }；夢境地圖為 null
      signature: this.signature?.info() ?? null, // M7 招牌畫面：{ saturation（崩解褪色）, collapseFx, pulses（殘響觸發次數） }
      tagFx: this.tagFxView ?? null, // 最近一次探索標籤（借聲、換影…）解鎖的演出：{ tag, label, target, toast }
      // M7 走路角色：主角的貼圖、格名、深度與位置；NPC（有走路圖的）目前的格名與深度
      actors: this.player ? {
        player: { key: this.player.texture.key, frame: this.player.frame?.name ?? null, depth: this.player.depth, x: this.player.x, y: this.player.y, originY: this.player.originY, foot: this.foot },
        npcs: Object.fromEntries([...(this.objSprites ?? new Map())].filter(([, e]) => e.walker).map(([id, e]) => [id, { frame: e.img.frame?.name ?? null, depth: e.img.depth, visible: e.img.visible, tinted: e.img.isTinted }])),
      } : null,
    };
  }

  /** UI 場景是在本場景 create 時 launch 的，第一個畫格可能還沒建好。 */
  waitUi() {
    return new Promise((res) => {
      const check = () => {
        if (this.ui?.dialogue && this.scene.isActive('UI')) res();
        else this.time.delayedCall(16, check);
      };
      check();
    });
  }

  /** 離開地圖（章節結束、回標題、讀檔重進）：先停 UI 再切場景。 */
  leave(target, data) {
    this.ended = true;
    this.scene.stop('UI');
    this.scene.start(target, data);
  }

  get mapDef() { return session.mapById(session.state.location.map); }

  buildMap() {
    const map = this.mapDef;
    this.currentMapId = map.id;
    this.layer.removeAll(true);
    this.objLayer.removeAll(true);
    const { width, height } = mapSize(map);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const id = tileIdAt(map, x, y);
        const key = id && this.textures.exists(tileKey(id)) ? tileKey(id) : null;
        if (key) this.layer.add(this.add.image(x * TILE, y * TILE, key).setOrigin(0));
      }
    }
    // 燈光光暈：tiles.json 裡 glow 為 true 的地形
    const glowIds = new Set((session.data.tiles ?? []).filter((t) => t?.glow === true).map((t) => t.id));
    this.glowCount = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const id = tileIdAt(map, x, y);
        if (glowIds.has(id)) {
          this.glowCount += 1;
          this.layer.add(this.add.image(x * TILE + TILE / 2, y * TILE + TILE / 3, 'fx:glow').setScale(1.3).setAlpha(0.7).setBlendMode(Phaser.BlendModes.ADD));
        }
      }
    }
    this.objSprites = new Map();
    for (const a of this.actors) a.destroy();
    this.actors = [];
    for (const o of map.objects ?? []) {
      const walker = ensureWalker(this, o.sprite); // 第一次進到有這個 NPC 的地圖時才產生走路圖
      let img;
      if (walker) {
        // 人物不放進物件層（容器不會依深度排序）：直接放在場景上，和主角一起依 y 排前後
        const cy = o.y * TILE + TILE / 2;
        img = this.add.image(o.x * TILE + TILE / 2, cy, walkKey(o.sprite), walkFrameName(NPC_DEFAULT_DIR, 0)).setOrigin(0.5, ACTOR_ORIGIN_Y).setDepth(actorDepth(cy));
        this.actors.push(img);
      } else {
        img = this.add.image(o.x * TILE, o.y * TILE, spriteKey(o.sprite ?? 'unknown')).setOrigin(0);
        this.objLayer.add(img);
      }
      this.objSprites.set(o.id, { obj: o, img, walker });
    }
    this.refreshObjects();
    this.applyDreamLook(map, width * TILE, height * TILE);
    this.lighting.build(map);
    this.signature?.setCollapse(session.state?.collapse);

    // 鏡頭：地圖比畫面小時置中，否則跟隨主角
    const cam = this.cameras.main;
    const mw = width * TILE;
    const mh = height * TILE;
    const vw = MAP_VIEW.w / MAP_ZOOM;
    const vh = MAP_VIEW.h / MAP_ZOOM;
    const bx = mw < vw ? -(vw - mw) / 2 : 0;
    const by = mh < vh ? -(vh - mh) / 2 : 0;
    cam.setBounds(bx, by, Math.max(mw, vw), Math.max(mh, vh));
    this.placePlayer();
    cam.startFollow(this.player, true, 1, 1);
    cam.centerOn(this.player.x, this.player.y);
  }

  /** 夢境地圖：偏冷色、霧氣、鐘面背景；現實地圖還原。 */
  applyDreamLook(map, mw, mh) {
    const cam = this.cameras.main;
    this.backdrop.removeAll(true);
    this.fogLayer.removeAll(true);
    this.tweens.killTweensOf(this.fogLayer.list);
    if (!isDreamMap(map)) {
      for (const a of this.actors) a.clearTint();
      cam.setBackgroundColor(COLORS.bg);
      this.dreamView = null;
      return;
    }
    cam.setBackgroundColor(0x0b1020);
    const cold = 0x9fb2dc;
    for (const img of this.layer.list) if (img.setTint && img.blendMode !== Phaser.BlendModes.ADD) img.setTint(cold);
    for (const img of this.objLayer.list) img.setTint?.(0xc4d2f0);
    for (const a of this.actors) a.setTint(0xc4d2f0); // 夢裡的人物和物件一樣偏冷（主角不上色）
    // 鐘面：比地圖大一圈，畫在地圖後面（地圖外露出的部分看得到）
    const cx = mw / 2;
    const cy = mh / 2;
    const R = Math.max(mw, mh) * 0.75;
    const g = this.add.graphics();
    g.fillStyle(0x121a2e, 1).fillCircle(cx, cy, R);
    g.lineStyle(3, 0x3a4c78, 0.9).strokeCircle(cx, cy, R);
    g.lineStyle(1, 0x3a4c78, 0.6).strokeCircle(cx, cy, R * 0.9);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const r1 = i % 3 === 0 ? R * 0.8 : R * 0.85;
      g.lineStyle(i % 3 === 0 ? 4 : 2, 0x5a6c98, 0.8);
      g.lineBetween(cx + Math.sin(a) * r1, cy - Math.cos(a) * r1, cx + Math.sin(a) * R * 0.9, cy - Math.cos(a) * R * 0.9);
    }
    this.backdrop.add(g);
    // 霧：數團半透明的雲，緩慢飄動（測試模式不動）
    const n = Math.max(4, Math.round((mw * mh) / 9000));
    let seed = 7;
    const rand = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    for (let i = 0; i < n; i++) {
      const f = this.add.image(rand() * mw, rand() * mh, 'fx:fog').setAlpha(0.35 + rand() * 0.25).setScale(1.2 + rand());
      this.fogLayer.add(f);
      if (!TEST_MODE) {
        this.tweens.add({ targets: f, x: f.x + 30 + rand() * 40, duration: 6000 + rand() * 5000, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      }
    }
    this.dreamView = { fog: n, clock: true, tinted: true };
  }

  placePlayer() {
    const loc = session.state.location;
    this.player.setPosition(loc.x * TILE + TILE / 2, loc.y * TILE + TILE / 2);
    this.setPlayerFrame(loc.dir ?? 'down', 0);
  }

  /** 主角的走路圖：方向加格數（0 站立、1 左腳、2 右腳）；順便依 y 更新深度。 */
  setPlayerFrame(dir, frame) {
    const name = walkFrameName(dir, frame);
    if (this.player.texture.key !== walkKey('hero') || this.player.frame.name !== name) this.player.setTexture(walkKey('hero'), name);
    this.player.setDepth(actorDepth(this.player.y));
  }

  /** 依 state 更新物件：if 不成立的不畫，已解開的門畫成開啟。 */
  refreshObjects() {
    const s = session.state;
    if (!s || !this.objSprites) return;
    for (const { obj, img, walker } of this.objSprites.values()) {
      const vis = objectVisible(obj, s);
      img.setVisible(vis);
      if (vis && obj.lock && !walker) { // 走路角色沒有「開啟」的圖，不換貼圖
        const key = spriteKey(obj.sprite ?? 'unknown', isUnlocked(obj, s));
        if (img.texture.key !== key && this.textures.exists(key)) img.setTexture(key);
      }
    }
  }

  // ---------- 移動 ----------
  queueDir(dir) {
    if (this.canAct()) this.queued = dir;
  }

  canAct() {
    return !this.moving && !this.busy && this.flow === 0 && !this.ended && !session.inDialogue && session.state !== null;
  }

  heldDir() {
    const c = this.cursors;
    const k = this.wasd;
    if (c.up.isDown || k.W.isDown) return 'up';
    if (c.down.isDown || k.S.isDown) return 'down';
    if (c.left.isDown || k.A.isDown) return 'left';
    if (c.right.isDown || k.D.isDown) return 'right';
    return this.ui?.heldDir ?? null;
  }

  update(_t, delta) {
    this.lighting?.update(_t, delta);
    this.signature?.update(); // Canvas 的替代色層跟著鏡頭
    // 遊戲時間：地圖場景執行中（含對話）都累加；選單開啟時本場景暫停，不累加
    session.elapsed += delta / 1000;
    if (session.elapsed >= 1 && !session.inDialogue) session.foldPlaytime();

    if (!this.canAct()) { this.queued = null; return; }
    const dir = this.queued ?? this.heldDir();
    this.queued = null;
    if (dir) this.tryStep(dir);
  }

  tryStep(dir) {
    const map = this.mapDef;
    const before = session.state.location;
    const r = step(map, session.state, dir, session.data);
    session.setState(r.state);
    if (!r.moved) {
      this.setPlayerFrame(dir, 0);
      if (r.event?.type === 'blocked' && r.event.dialogue) this.runDialogue(r.event.dialogue);
      return;
    }
    this.moving = true;
    const loc = r.state.location;
    // 走路動畫：前半段踏步（左右腳輪流）、後半段站立
    this.foot = nextFoot(this.foot);
    this.setPlayerFrame(dir, this.foot);
    this.tweens.add({
      targets: this.player,
      x: loc.x * TILE + TILE / 2,
      y: loc.y * TILE + TILE / 2,
      duration: MOVE_MS,
      onUpdate: (tw) => this.setPlayerFrame(dir, tw.progress >= STAND_AFTER ? 0 : this.foot),
      onComplete: () => {
        this.setPlayerFrame(dir, 0);
        this.moving = false;
        this.handleEvent(r.event, before);
      },
    });
  }

  /** before：踩上這一格之前的位置（core 的 trigger 事件有 from 時以它為準）。 */
  async handleEvent(ev, before = null) {
    if (!ev) return;
    if (ev.type === 'trigger' && (ev.dialogue || ev.battle)) {
      // 觸發點引發的戰鬥：逃跑成功後回到踩上觸發點之前的那一格（規格補充 2 第 9 條）
      const from = ev.from ?? before;
      this.triggerFrom = from && before ? { map: before.map, x: from.x, y: from.y, dir: from.dir ?? before.dir } : null;
      try {
        await this.locked(async () => {
          if (ev.dialogue) await this.runDialogue(ev.dialogue);
          if (ev.battle && !this.ended) await this.doBattle(ev.battle);
        });
      } finally {
        this.triggerFrom = null;
      }
    } else if (ev.type === 'exit') {
      await this.locked(async () => {
        await this.fade(false);
        const r = enterMap(session.state, session.data, ev.to, ev.spawn);
        session.setState(r.state);
        this.buildMap();
        await this.fade(true);
        if (r.dialogue) await this.runDialogue(r.dialogue);
      });
    }
  }

  /** 劇情流程鎖：流程進行中（含等待戰鬥結束）不能移動或開選單。 */
  async locked(fn) {
    this.flow += 1;
    try {
      await fn();
    } finally {
      this.flow -= 1;
    }
  }

  fade(fadeIn, ms = 160) {
    const cam = this.cameras.main;
    const d = TEST_MODE ? 60 : ms;
    return new Promise((res) => {
      if (fadeIn) { cam.fadeIn(d, 0, 0, 0); cam.once('camerafadeincomplete', res); } else { cam.fadeOut(d, 0, 0, 0); cam.once('camerafadeoutcomplete', res); }
    });
  }

  // ---------- 互動 ----------
  onAction(name) {
    if (name === 'menu') {
      if (!this.canAct()) return;
      this.openMenu();
      return;
    }
    if (!this.canAct()) return;
    const fn = name === 'echo' ? echoFacing : investigateFacing;
    let r;
    try {
      r = fn(this.mapDef, session.state, session.data);
    } catch (e) {
      console.warn(e);
      this.ui.toast('這裡好像出了點問題');
      return;
    }
    if (r.lookFirst) { this.lookThenUnlock(r.dialogues[0]); return; }
    // 用探索標籤（借聲、換影…）解開了鎖：先播標籤的提示與動畫，再播對話
    const target = r.unlock ? this.facingObject() : null;
    // 觸發原因交給探索音效判斷（audio/events.js）：面前有可互動的對象（hit）才響調查／殘響音
    const hit = r.dialogues.length > 0 || !!r.battle || !!r.dream || !!r.guest || !!r.unlock;
    session.setState(r.state, { cause: name === 'echo' ? 'echo' : 'investigate', hit });
    // M7：殘響真的發動（面前有可互動的對象）才泛舊照片色；沒對象、次數用完時只有提示，不給矛盾的視覺回饋
    if (name === 'echo' && hit) this.signature.echoPulse();
    const extra = { dream: r.dream ?? null, guest: r.guest ?? null, tagFx: r.unlock ? { tag: r.unlock.tag, obj: target } : null };
    if (r.dialogues.length || r.battle || extra.dream || extra.guest || extra.tagFx) {
      // M7：跟 NPC 說話時 NPC 轉向主角，這一串對話（含之後的戰鬥）結束後轉回預設方向
      const npc = r.dialogues.length ? this.turnNpcToPlayer() : null;
      const run = this.runDialogues(r.dialogues, r.battle ?? null, extra);
      if (npc) run.finally(() => this.resetNpcFacing(npc));
    } else if (r.message) this.ui.toast(r.message);
  }

  /**
   * 【調查】這一次會解開的鎖：先在還沒開的狀態播 look（「鎖得很緊」），播完才開鎖、播標籤演出與開鎖對話。
   * look 播完後用當下的狀態重新算一次開鎖，不沿用先前算好的 state。
   */
  async lookThenUnlock(look) {
    await this.locked(async () => {
      const target = this.facingObject(); // 標籤演出的目標：開鎖後物件可能換圖或消失，先記住
      session.setState(session.state, { cause: 'investigate', hit: true }); // 調查音；開鎖音等真的開鎖那一刻
      await this.runDialogue(look);
      if (this.ended) return;
      const r = investigateFacing(this.mapDef, session.state, session.data);
      session.setState(r.state, { cause: 'investigate', hit: true });
      await this.runDialogues(r.lookFirst ? r.dialogues.slice(1) : [], r.battle ?? null, { dream: r.dream ?? null, tagFx: r.unlock ? { tag: r.unlock.tag, obj: target } : null });
    });
  }

  /** 面前那一格如果是有走路圖的 NPC，轉向主角；回傳它的 objSprites 項目（沒有就是 null）。 */
  turnNpcToPlayer() {
    const entry = this.objSprites?.get(this.facingObject()?.id);
    if (!entry?.walker || !entry.img.active) return null;
    entry.img.setFrame(walkFrameName(faceToward(session.state?.location?.dir), 0));
    return entry;
  }

  /** 對話結束：轉回預設方向（地圖已經重建、圖片已銷毀時什麼都不做）。 */
  resetNpcFacing(entry) {
    if (entry?.img?.active && this.objSprites?.get(entry.obj.id) === entry) entry.img.setFrame(walkFrameName(NPC_DEFAULT_DIR, 0));
  }

  /** 面前那一格的物件（標籤演出的目標；只用來畫，不影響規則）。 */
  facingObject() {
    try {
      return facingTarget(this.mapDef, session.state, session.data);
    } catch {
      return null;
    }
  }

  /**
   * 探索標籤的解鎖演出（M5）：提示「【借聲】發動」，並依標籤播動畫——
   * voice：聲波從主角擴散到門；shadow：主角的影子滑到門那裡、門閃一下；其他標籤：門的位置亮一下。
   */
  playTagFx(tag, obj) {
    const label = heroTagLabel(tag, session.state, session.data); // 名稱用給這個標籤的那條譜系、已到達的那一階
    const toast = `【${label}】發動`;
    this.tagFxView = { tag, label, target: obj?.id ?? null, toast };
    this.ui?.toast(toast, 1400);
    const tx = obj ? obj.x * TILE + TILE / 2 : this.player.x;
    const ty = obj ? obj.y * TILE + TILE / 2 : this.player.y;
    const px = this.player.x;
    const py = this.player.y;
    const ms = TEST_MODE ? 120 : 650;
    const done = [];
    // onDone 不可以放進 tween 設定（Phaser 會把不認得的鍵當成要補間的屬性）
    const tween = ({ onDone, ...cfg }) => new Promise((res) => { this.tweens.add({ ...cfg, onComplete: () => { onDone?.(); res(); } }); });
    if (tag === 'voice') {
      for (let i = 0; i < 3; i++) {
        const ring = this.add.circle(px, py, 4, 0x000000, 0).setStrokeStyle(1.5, 0xf0d2a0, 0.9).setDepth(15);
        done.push(tween({ targets: ring, x: tx, y: ty, radius: 16, alpha: 0, delay: TEST_MODE ? 0 : i * 160, duration: ms, onDone: () => ring.destroy() }));
      }
    } else if (tag === 'shadow') {
      const ghost = this.add.image(px, py, this.player.texture.key, this.player.frame.name).setOrigin(this.player.originX, this.player.originY).setTint(0x000000).setAlpha(0.65).setDepth(9);
      done.push(tween({ targets: ghost, x: tx, y: ty, alpha: 0.2, duration: ms, ease: 'Sine.easeInOut', onDone: () => ghost.destroy() }));
      const img = obj ? this.objSprites?.get(obj.id)?.img : null;
      if (img) done.push(tween({ targets: img, alpha: 0.3, duration: ms / 3, yoyo: true, repeat: 1, delay: ms / 2 }));
    } else {
      const glow = this.add.image(tx, ty, 'fx:glow').setAlpha(0).setDepth(15).setBlendMode(Phaser.BlendModes.ADD);
      done.push(tween({ targets: glow, alpha: 0.9, duration: ms / 2, yoyo: true, onDone: () => glow.destroy() }));
    }
    return Promise.all(done);
  }

  /** 依序播放多段對話（例如調查上鎖的門：look → on_item／locked）；章節結束就停。battle：播完後開戰。 */
  async runDialogues(ids, battle = null, { dream = null, guest = null, tagFx = null } = {}) {
    await this.locked(async () => {
      if (tagFx) await this.playTagFx(tagFx.tag, tagFx.obj);
      for (const id of ids) {
        if (this.ended) return;
        await this.runDialogue(id);
      }
      if (battle && !this.ended) await this.doBattle(battle);
      // 鐘塔之夢：look 之後問「入夢」（look 對話本身已經入夢時就不再問）
      if (dream && !this.ended && !isDreamMap(this.mapDef)) await this.runDialogue(dreamChoiceDialogue(dream));
      // 沒有 look 對話的夢客：直接開啟自由交談
      if (guest && ids.length === 0 && !this.ended) await this.doOpenChat(guest);
    });
  }

  /**
   * 播放對話；結束後若發生 chapter_end 就進章節結束畫面，否則依序處理對話留下的 pending（battle／goto）。
   */
  async runDialogue(id) {
    await this.locked(async () => {
      const before = new Set(session.state.chapter_done ?? []);
      await this.waitUi();
      if (this.ended) return;
      await this.ui.dialogue.play(id);
      this.refreshObjects();
      const ended = (session.state.chapter_done ?? []).find((c) => !before.has(c));
      if (ended && !this.ended) {
        this.ended = true;
        session.setState(takePending(session.state).state); // 章節結束後不再執行剩下的 pending
        session.foldPlaytime();
        this.cameras.main.fadeOut(TEST_MODE ? 150 : 600, 0, 0, 0);
        this.cameras.main.once('camerafadeoutcomplete', () => this.leave('ChapterEnd', { chapter: ended }));
        return;
      }
      await this.runPending();
    });
  }

  /** 取出 state.pending 依序執行：goto 移動地圖（再播 on_enter／dialogue），battle 開戰並等它結束。 */
  async runPending() {
    for (let guard = 0; guard < 50 && !this.ended; guard++) {
      const { state, pending } = takePending(session.state);
      if (pending.length === 0) return;
      session.setState(state);
      for (const p of pending) {
        if (this.ended) return;
        if (p.type === 'goto') await this.doGoto(p);
        else if (p.type === 'battle') await this.doBattle(p.encounter);
        else if (p.type === 'enter_dream') await this.doEnterDream(p);
        else if (p.type === 'wake') await this.doWake(p);
        else if (p.type === 'open_chat') await this.doOpenChat(p.guest);
        else if (p.type === 'open_trade') await this.doOpenTrade(p.guest);
        else if (p.type === 'resolve_ending') await this.doResolveEnding();
        else if (p.type === 'promote_failed') await this.runDialogue(promoteFailedDialogue(p, session.data));
        else if (p.type === 'promoted') { /* 晉升演出已在對話中由 DialogueBox 播過（promotionFxView 讀 pending 的 promoted） */ }
        else console.warn('不認得的 pending', p);
      }
    }
  }

  async doGoto(p) {
    this.triggerFrom = null; // 換了地圖，觸發點的「前一格」就不適用了
    await this.fade(false, 300);
    let r;
    try {
      r = enterMap(session.state, session.data, p.map, p.spawn);
    } catch (e) {
      console.warn('goto 失敗', e);
      await this.fade(true);
      return;
    }
    session.setState(r.state);
    this.buildMap();
    await this.fade(true, 300);
    for (const d of [...new Set([r.dialogue, p.dialogue].filter((x) => typeof x === 'string'))]) {
      if (this.ended) return;
      await this.runDialogue(d);
    }
  }

  // ---------- 鐘塔之夢 ----------
  /** 入夢：霧與鐘聲淡入 → 記住現實位置、移到夢境地圖 → 淡出 → 第一次進入時播 on_enter。 */
  async doEnterDream(p) {
    this.triggerFrom = null;
    await this.waitUi();
    await this.ui.dreamVeil(true);
    let r;
    try {
      r = enterDream(session.state, session.data, p.map, p.spawn);
    } catch (e) {
      console.warn('入夢失敗', e);
      await this.ui.dreamVeil(false);
      this.ui.toast('夢境好像出了點問題');
      return;
    }
    session.setState(r.state);
    this.buildMap();
    await this.ui.dreamVeil(false);
    if (r.dialogue && !this.ended) await this.runDialogue(r.dialogue);
  }

  /** 醒來：回到 dream_return（不重播 on_enter），之後播 wake 帶的對話。 */
  async doWake(p) {
    this.triggerFrom = null;
    await this.waitUi();
    await this.ui.dreamVeil(true);
    let r;
    try {
      r = wakeUp(session.state, session.data);
    } catch (e) {
      console.warn('醒來失敗', e);
      await this.ui.dreamVeil(false);
      return;
    }
    session.setState(r.state);
    this.buildMap();
    await this.ui.dreamVeil(false);
    if (r.relocated) this.ui.toast('醒來的位置異常，已回到這一章的起點', 2400);
    if (typeof p.dialogue === 'string' && !this.ended) await this.runDialogue(p.dialogue);
  }

  // ---------- 第一部完結（M5） ----------
  /** 交換：開啟選單的交換頁（Menu 的 trade 模式），等它關閉。夢客以目前章節為準（guestFor）。 */
  async doOpenTrade(guestId) {
    if (!guestFor(guestId, session.state, session.data)) {
      console.warn(`找不到夢客「${guestId}」`);
      return;
    }
    await this.waitUi();
    session.foldPlaytime();
    await new Promise((resolve) => {
      this.scene.pause('UI');
      this.scene.pause();
      this.scene.launch('Menu', { mode: 'trade', from: 'Map', guest: guestId, onClose: resolve });
    });
    session.scene = 'Map';
    this.refreshObjects();
  }

  /** 結局判定：resolveEnding → 寫回 state.ending → 播該結局的對話（最後的 chapter_end 會進結局畫面）。 */
  async doResolveEnding() {
    let r;
    try {
      r = resolveEnding(session.state, session.data);
    } catch (e) {
      console.warn('結局判定失敗', e);
      this.ui.toast('結局資料有問題');
      return;
    }
    session.setState(r.state);
    if (typeof r.ending.dialogue === 'string' && !this.ended) await this.runDialogue(r.ending.dialogue);
  }

  /** 自由交談：未啟用雲端時改播 not_open 預寫台詞；否則開啟聊天畫面，等它關閉。夢客以目前章節為準（guestFor）。 */
  async doOpenChat(guestId) {
    const guest = guestFor(guestId, session.state, session.data);
    if (!guest) {
      console.warn(`找不到夢客「${guestId}」`);
      return;
    }
    if (!cloud.configured() || !cloud.enabled()) {
      await this.runDialogue(notOpenDialogue(guest));
      return;
    }
    await this.waitUi();
    session.foldPlaytime();
    await new Promise((resolve) => {
      this.scene.pause('UI');
      this.scene.pause();
      this.scene.launch('DreamChat', {
        guest: guestId,
        onClose: () => {
          this.scene.stop('DreamChat');
          this.scene.resume('UI');
          this.scene.resume();
          session.scene = 'Map';
          resolve();
        },
      });
    });
  }

  /** 開戰（先自動存檔），等戰鬥結束回到地圖後播 on_win 的對話。 */
  async doBattle(encId) {
    const res = await this.battle(encId);
    if (this.ended || !res) return;
    if (res.next?.type === 'dialogue') await this.runDialogue(res.next.dialogue);
  }

  battle(encId) {
    session.foldPlaytime();
    const snap = session.snapshot();
    // 戰前自動存檔：給「重新挑戰」用；儲存空間不能用時，GameOver 改用記憶體中的備份
    const saved = session.saveBattleAuto(snap, encId);
    session.preBattle = { state: snap, encounter: encId };
    const notice = saved.ok ? null : saved.notice;
    const fleeBack = this.triggerFrom;
    this.triggerFrom = null; // 只套用在觸發點引發的第一場戰鬥
    return new Promise((resolve) => {
      session.battleReturn = (res) => {
        const loc = session.state?.location;
        if (res?.outcome === 'fled' && fleeBack && loc?.map === fleeBack.map) {
          // 前一格目前不能站（canMove false）時留在原地（規格補充 3 第 5 條）
          const map = session.mapById(loc.map);
          if (map) session.setState({ ...session.state, location: fleeBackLocation(map, session.state, fleeBack, session.data) });
        }
        this.scene.wake('UI');
        this.scene.wake();
        session.scene = 'Map';
        this.refreshObjects();
        this.placePlayer();
        this.cameras.main.fadeIn(TEST_MODE ? 0 : 250, 0, 0, 0);
        resolve(res);
      };
      const go = () => {
        if (this.ended) return;
        this.scene.sleep('UI');
        this.scene.sleep();
        this.scene.launch('Battle', { encounter: encId, seed: battleSeed(), notice });
      };
      if (TEST_MODE) { go(); return; }
      this.cameras.main.flash(180, 240, 240, 255);
      this.time.delayedCall(200, go);
    });
  }

  openMenu() {
    session.foldPlaytime();
    this.scene.pause('UI');
    this.scene.pause();
    this.scene.launch('Menu', { mode: 'game', from: 'Map' });
  }
}
