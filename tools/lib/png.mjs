// 讀 PNG 檔頭的寬高（不解碼像素）。不是 PNG 回 null。
const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function pngSize(buf) {
  if (!buf || buf.length < 24 || SIG.some((b, i) => buf[i] !== b) || buf.toString('ascii', 12, 16) !== 'IHDR') return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

/** PNG 的區塊類型清單（依序）；格式壞掉回 null。 */
export function pngChunks(buf) {
  if (!pngSize(buf)) return null;
  const types = [];
  let i = 8;
  while (i + 8 <= buf.length) {
    const len = buf.readUInt32BE(i);
    const type = buf.toString('ascii', i + 4, i + 8);
    types.push(type);
    i += 12 + len;
    if (type === 'IEND') return i <= buf.length ? types : null;
  }
  return null;
}

/** 頭像只接受純影像區塊：不能夾帶 tEXt／iTXt／zTXt／eXIf 等中繼資料（生成描述、路徑可能藏在裡面）。 */
export const PNG_IMAGE_CHUNKS = new Set(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND']);
