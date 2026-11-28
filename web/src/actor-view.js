// M7 第 5 階段：地圖上走路角色的位置、深度與方向（純函式；MapScene 使用）。
import { TILE } from './config.js';
import { DOLL_H } from './doll.js';

/** 圖片原點：位置仍是格子中心，腳底對齊格子底部，頭往上突出 DOLL_H − TILE 像素。 */
export const ACTOR_ORIGIN_Y = (DOLL_H - TILE / 2) / DOLL_H;
/** 人物的深度：10 加上 y／100000（越下面越前面）。地圖最高也不到 1000 格（y < 24000），一定比霧（FOG_DEPTH）和黑暗層（DARK_DEPTH）低。 */
export const ACTOR_DEPTH = 10;
export const actorDepth = (y) => ACTOR_DEPTH + (Number.isFinite(y) ? y : 0) / 100000;
export const OPPOSITE_DIR = Object.freeze({ up: 'down', down: 'up', left: 'right', right: 'left' });
/** NPC 預設朝向（地圖資料目前沒有朝向欄位）。 */
export const NPC_DEFAULT_DIR = 'down';
/** 跟主角說話的 NPC 轉向主角：主角朝哪邊，NPC 就朝反方向。 */
export const faceToward = (playerDir) => OPPOSITE_DIR[playerDir] ?? NPC_DEFAULT_DIR;
/** 走一格的踏步：左右腳輪流（1、2），前半段踏步、後半段站立，形成 1-0-2-0 的節奏。 */
export const nextFoot = (foot) => (foot === 1 ? 2 : 1);
export const STAND_AFTER = 0.5;
