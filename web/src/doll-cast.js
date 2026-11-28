// M7 第 5 階段：地圖上走路角色的紙娃娃設定（只寫外觀；樣式與顏色鍵見 doll.js、palette.js）。
// 這裡列出的名稱，地圖上改畫 24×32 的走路圖；沒列出的（物件、怪物、羅絲的鐵籠）維持 24×24 的舊圖。
// 戰鬥立繪、選單與夢客對話的小圖不受影響。
export const DOLL_CAST = {
  hero: { body: 'coat', hair: 'messy', acc: ['chain'], colors: { hair: 'h', top: 'c', under: 'w', bottom: 'C', acc: 's' } },
  marlo: { body: 'long', hair: 'short', hat: 'wide', acc: ['pin', 'highcollar'], colors: { hair: 'h', hat: 'k', acc: 'K', top: 'K', under: 'w', bottom: 'k', metal: 'x' } },
  white_lamp_man: { body: 'long', hair: 'short', hat: 'wide', acc: ['pin', 'highcollar'], colors: { hair: 'h', hat: 'k', acc: 'K', top: 'K', under: 'w', bottom: 'k', metal: 'x' } },
  herb: { body: 'coat', hair: 'slick', face: ['glasses', 'moustache'], colors: { hair: 'l', top: 'm', under: 'w', bottom: 'M', metal: 'B' } },
  ada: { body: 'dress', hair: 'long', colors: { hair: 'r', top: 'A', under: 'x', bottom: 'a' } },
  landlady: { body: 'dress', hair: 'bun', acc: ['apron', 'lantern'], colors: { hair: 's', top: 'r', under: 'x', bottom: 'r', glass: 'o', metal: 'B' } },
  foreman: { body: 'coat', hair: 'short', hat: 'cap', face: ['moustache', 'pipe'], colors: { hair: 'h', hat: 'g', top: 'q', under: 'w', bottom: 'C', wood: 'w' } },
  inspector: { body: 'long', hair: 'bun', face: ['glasses'], acc: ['highcollar', 'pin', 'case'], colors: { hair: 'h', top: 'g', under: 'w', bottom: 'G', glove: 'x', metal: 'x', dark: 'k' } },
  lina: { body: 'dress', hair: 'short', hat: 'scarf', acc: ['shawl'], colors: { hair: 'm', hat: 'u', top: 'd', bottom: 'd', acc: 'U' } },
  boatman: { body: 'coat', hair: 'short', hat: 'knit', acc: ['pole'], colors: { hair: 'G', hat: 'g', top: 'q', under: 'G', bottom: 'C', wood: 'm' } },
  tide_priest: { body: 'robe', hair: 'long', acc: ['barnacles', 'lantern'], colors: { hair: 'k', top: 'K', paper: 'P', glass: 'N', metal: 'G' } },
  florist: { body: 'dress', hair: 'tied', acc: ['apron', 'board'], colors: { hair: 'm', top: 'e', under: 'w', bottom: 'M', acc: 'w', paper: 'x', dark: 'K' } },
  usher: { body: 'coat', hair: 'slick', colors: { hair: 'k', top: 'K', under: 'x', bottom: 'K', glove: 'x' } },
  owen: { body: 'vest', hair: 'short', hat: 'cap', colors: { hair: 'm', hat: 'm', top: 'b', under: 'g', bottom: 'C' } },
  patrolman: { body: 'coat', hair: 'short', hat: 'peaked', acc: ['bells'], colors: { hair: 'h', hat: 'C', acc: 'B', top: 'C', under: 'w', bottom: 'C' } },
  newsboy: { body: 'coat', hair: 'short', hat: 'newsboy', acc: ['papers'], colors: { hair: 'm', hat: 'g', top: 'q', under: 'w', bottom: 'C', paper: 'w', dark: 'g' } },
  matilda: { body: 'robe', hair: 'bun', face: ['wax'], acc: ['stole'], colors: { hair: 'l', top: 'x', under: 'w', acc: 'd', glove: 'x', paper: 'w' } },
  oswald: { body: 'robe', hat: 'hood', face: ['mask'], acc: ['bells'], colors: { hat: 'G', top: 'G', acc: 'B', glove: 'S', metal: 'S', dark: 'k' } },
  hush_monk: { body: 'robe', hat: 'hood', face: ['mask'], colors: { hat: 'g', top: 'g', metal: 'G', dark: 'k' } },
  guest_nine: { body: 'robe', hat: 'hood', face: ['fog'], acc: ['scarf'], colors: { hat: 'a', top: 'a', acc: 'o' } },
  guest_three: { body: 'coat', hair: 'short', face: ['fog'], colors: { hair: 'K', top: 'C', under: 'K', bottom: 'K', glove: 'K' } },
  deserter: { body: 'coat', hair: 'short', colors: { hair: 'h', top: 'q', under: 'b', bottom: 'C' } },
};
