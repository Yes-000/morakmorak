// 자체 캐릭터 도트 그리드를 PNG data URL로 렌더링(AI 사전 심사 입력용).
// worker.js에서 분리(동작 변경 없음).
import { CUSTOM_PIXEL_ALPHABET } from './config.js';
import { enc } from './crypto.js';

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(enc.encode(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
// 픽셀 데이터를 흰 배경 PNG(224px, 최근접 확대)로 렌더링해 비전 모델에 넘긴다.
export async function renderCharacterPngDataUrl({ size, palette, pixels }) {
  const scale = Math.max(1, Math.floor(224 / size));
  const dim = size * scale;
  const rgb = palette.map((hex) => [
    parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16),
  ]);
  const raw = new Uint8Array(dim * (1 + dim * 3));
  let pos = 0;
  for (let y = 0; y < dim; y++) {
    raw[pos++] = 0; // 필터 없음
    const srcY = Math.floor(y / scale);
    for (let x = 0; x < dim; x++) {
      const ch = pixels[srcY * size + Math.floor(x / scale)];
      const [r, g, b] = ch === '.' ? [255, 255, 255] : rgb[CUSTOM_PIXEL_ALPHABET.indexOf(ch)];
      raw[pos++] = r; raw[pos++] = g; raw[pos++] = b;
    }
  }
  const compressed = new Uint8Array(await new Response(
    new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, dim); ihdrView.setUint32(4, dim);
  ihdr[8] = 8; ihdr[9] = 2; // 8비트 RGB
  const png = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...pngChunk('IHDR', ihdr), ...pngChunk('IDAT', compressed), ...pngChunk('IEND', new Uint8Array(0)),
  ]);
  let bin = '';
  for (let i = 0; i < png.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, png.subarray(i, i + 0x8000));
  }
  return 'data:image/png;base64,' + btoa(bin);
}
