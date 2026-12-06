// 提早抓合併資料檔（開機加速第二階段）：index.html 在 <head>、Google 字型樣式表之前以 <script type="module" async> 載入。
// 正式版而且沒有 ?test=1&data= 時，在主程式（main.js 的整個模組圖、Phaser）還在下載時就發出 data/pack.json 的請求，
// data-loader 開機時接手（見 data-pack.js 的 startEarlyPack／takeEarlyPack）。本機開發（'dev'）什麼都不做。
// 規則：
// - 絕不丟錯：本站 .js 丟出的錯誤會讓 index.html 的載入監看顯示「載入失敗」，所以呼叫包在 try 裡（startEarlyPack 本身也不丟錯）。
// - 只 import 小模組。version.js、asset-url.js 是 data-pack.js 的相依，這裡直接列出來，讓瀏覽器第一輪就一起下載
//   （不必等 data-pack.js 解析完才發現）；它們和主程式共用同一個網址（tools/stamp-urls.mjs 加上相同的 ?v=），不會載入兩次。
// - 不可使用 top-level await（載入監看的判斷前提，見 tools/lib/stamp-urls.mjs 的說明）。
// - index.html 的 script 標了 data-optional：這個檔案下載、連結或執行失敗時，載入監看不顯示「載入失敗」，只是變成 data-loader 自己抓。
// - 日後若要移除 early.js：先從 index.html 拿掉它的 script，但保留一個空的 early.js 至少跨過一次快取期限（GitHub Pages 的 max-age 10 分鐘），
//   否則快取裡的舊 index.html 會抓到 404（雖然有 data-optional 不會顯示失敗，仍會在主控台留下錯誤）。
import './version.js';
import './asset-url.js';
import { startEarlyPack } from './data-pack.js';

try { startEarlyPack(); } catch { /* 提早抓只是加速：失敗就交給 data-loader 自己抓 */ }
