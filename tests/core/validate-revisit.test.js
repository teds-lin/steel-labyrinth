// validate.js：有結局的章節的 revisit（通關後從結局畫面再和夢客交談）。假章節、假夢客。
import { describe, it, expect } from 'vitest';
import { validateBundle } from '../../web/src/core/validate.js';

const SCRIPTED = () => ({
  greeting: ['你好。'], fallback: ['嗯。'], quota: ['明天見。'], filtered: ['算了。'], not_open: ['還不行。'],
});
const one = (id, text, extra = {}) => ({ id, start: 'n1', nodes: [{ id: 'n1', text, next: 'END', ...extra }] });

function fixture() {
  return {
    manifest: {
      chapters: ['ch_a', 'ch_b', 'ch_c'],
      start: { map: 'room', spawn: 'default', dialogue: 'd_start' },
      files: { maps: ['room'], story: ['ch_a', 'ch_b', 'ch_c'] },
    },
    tiles: [{ id: 'wall', solid: true }, { id: 'floor', solid: false }],
    items: [],
    lineages: [],
    maps: [
      { id: 'room', name: '房間', tiles: ['....'], legend: { '.': 'floor' }, spawns: [{ id: 'default', x: 0, y: 0 }],
        objects: [{ id: 'box', x: 1, y: 0, solid: true, look: 'd_box' }] },
    ],
    story: [
      {
        id: 'ch_a', title: '甲', end_screen: { title: '甲　完', subtitle: '待續' },
        guests: [{ id: 'g_one', name: '一號', scripted: SCRIPTED() }, { id: 'g_two', name: '二號', scripted: SCRIPTED() }],
        dialogues: [
          one('d_start', '開始。', { effects: [{ set_flag: 'saw_y' }] }),
          { id: 'd_box', start: 'n1', nodes: [{ id: 'n1', text: '箱子。', choices: [
            { text: '拿', effects: [{ set_flag: 'pick_x' }], next: 'END' }, { text: '不拿', next: 'END' }] }] },
        ],
      },
      {
        id: 'ch_b', title: '乙', end_screen: { title: '乙　完', subtitle: '待續' },
        guests: [{ id: 'g_three', name: '三號', scripted: SCRIPTED() }],
        dialogues: [one('d_b', '乙。')],
      },
      {
        id: 'ch_c', title: '丙', end_screen: { title: '第一部　完', subtitle: '感謝遊玩' },
        endings: [
          { id: 'e_good', title: '好', if: { flag: 'saw_y' }, dialogue: 'd_end_a' },
          { id: 'e_plain', title: '平', dialogue: 'd_end_b' },
        ],
        revisit: { chapter: 'ch_a', guests: ['g_one', 'g_two'], omit_flags: ['pick_x'], label: '重訪' },
        dialogues: [
          one('d_final', '結束。', { effects: [{ resolve_ending: true }] }),
          one('d_end_a', '好。', { effects: [{ chapter_end: 'ch_c' }] }),
          one('d_end_b', '平。', { effects: [{ chapter_end: 'ch_c' }] }),
        ],
      },
    ],
  };
}
const fin = (b) => b.story[2];
const rv = (b) => fin(b).revisit;
const expectError = (b, re) => {
  const errs = validateBundle(b);
  expect(errs.some((e) => re.test(e)), `預期有錯誤符合 ${re}，實際：\n${errs.join('\n')}`).toBe(true);
  return errs;
};

describe('validate：revisit', () => {
  it('合法 fixture 沒有錯誤；省略 omit_flags 也可以', () => {
    expect(validateBundle(fixture())).toEqual([]);
    const b = fixture();
    delete rv(b).omit_flags;
    expect(validateBundle(b)).toEqual([]);
  });
  it('夢客剛好 6 位可以', () => {
    const b = fixture();
    const extra = ['g_c', 'g_d', 'g_e', 'g_f'];
    b.story[0].guests.push(...extra.map((id) => ({ id, name: id, scripted: SCRIPTED() })));
    rv(b).guests = ['g_one', 'g_two', ...extra];
    expect(validateBundle(b)).toEqual([]);
  });
  it('夢客照 guestFor 的規則往前找：在更前面的章節定義也可以', () => {
    const b = fixture();
    rv(b).chapter = 'ch_b';
    rv(b).guests = ['g_three', 'g_one'];
    expect(validateBundle(b)).toEqual([]);
  });

  it.each([
    ['不是物件', (b) => { fin(b).revisit = ['x']; }, /story\/ch_c\.json：revisit 必須是物件/],
    ['不認得的欄位', (b) => { rv(b).extra = 1; }, /story\/ch_c\.json revisit：不認得的欄位「extra」/],
    ['chapter 不是字串', (b) => { rv(b).chapter = 3; }, /revisit\.chapter 必須是章節 id（字串）/],
    ['chapter 不在 manifest', (b) => { rv(b).chapter = 'ch_x'; }, /revisit\.chapter「ch_x」不在 manifest\.chapters 裡/],
    ['chapter 是這一章', (b) => { rv(b).chapter = 'ch_c'; }, /revisit\.chapter「ch_c」必須在這一章之前/],
    ['guests 不是陣列', (b) => { rv(b).guests = 'g_one'; }, /revisit\.guests 必須是非空的陣列/],
    ['guests 空', (b) => { rv(b).guests = []; }, /revisit\.guests 必須是非空的陣列/],
    ['guests 元素不是字串', (b) => { rv(b).guests = ['g_one', 5]; }, /revisit\.guests\[1\] 必須是夢客 id（字串）/],
    ['guests 重複', (b) => { rv(b).guests = ['g_one', 'g_one']; }, /revisit\.guests 的「g_one」重複/],
    ['guests 超過 6 位', (b) => {
      const extra = ['g_c', 'g_d', 'g_e', 'g_f', 'g_g'];
      b.story[0].guests.push(...extra.map((id) => ({ id, name: id, scripted: SCRIPTED() })));
      rv(b).guests = ['g_one', 'g_two', ...extra];
    }, /revisit\.guests 最多 6 位（實際 7 位）/],
    ['guests 在該章找不到（之後的章節才定義的不算）', (b) => { rv(b).guests = ['g_one', 'g_three']; }, /revisit\.guests 的「g_three」在「ch_a」找不到/],
    ['guests 完全不存在', (b) => { rv(b).guests = ['g_nope']; }, /revisit\.guests 的「g_nope」在「ch_a」找不到/],
    ['omit_flags 不是陣列', (b) => { rv(b).omit_flags = 'pick_x'; }, /revisit\.omit_flags 必須是旗標名稱（字串）的陣列/],
    ['omit_flags 元素不是字串', (b) => { rv(b).omit_flags = [7]; }, /revisit\.omit_flags 必須是旗標名稱（字串）的陣列/],
    ['omit_flags 打錯字', (b) => { rv(b).omit_flags = ['pick_xx']; }, /revisit\.omit_flags 的「pick_xx」在資料裡從來沒有被設過/],
    ['label 缺', (b) => { delete rv(b).label; }, /revisit\.label 必須是非空字串/],
    ['label 空白', (b) => { rv(b).label = '  '; }, /revisit\.label 必須是非空字串/],
    ['label 不是字串', (b) => { rv(b).label = 1; }, /revisit\.label 必須是非空字串/],
  ])('%s', (_, patch, re) => {
    const b = fixture();
    patch(b);
    expectError(b, re);
  });

  it('只能放在有 endings 的章節', () => {
    const b = fixture();
    b.story[1].revisit = { chapter: 'ch_a', guests: ['g_one'], label: '重訪' };
    expectError(b, /story\/ch_b\.json：revisit 只能放在有 endings 的章節/);
  });

  it('omit_flags：鎖的旗標（解鎖時設）也算被設過', () => {
    const b = fixture();
    b.maps[0].objects.push({ id: 'door', x: 2, y: 0, solid: true, look: 'd_box', lock: { flag: 'door_open', solvable_by: ['nope'], locked: 'd_box' } });
    rv(b).omit_flags = ['door_open'];
    expect(validateBundle(b).filter((e) => /omit_flags/.test(e))).toEqual([]);
  });
});
