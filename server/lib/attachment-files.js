// 첨부 파일 형식 검증(확장자/MIME/매직바이트/컨테이너 구조)과 메타데이터 shaping.
// worker.js에서 분리(동작 변경 없음). DB 접근은 worker.js에 남아 있다.
import { dec } from './crypto.js';

// ---------- 파일 첨부 ----------
// 허용 확장자 → MIME. svg/html/js/실행파일/zip 등은 목록에 없어 전부 차단된다.
const ATTACHMENT_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  pdf: 'application/pdf',
  txt: 'text/plain',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
};
export function sanitizeFileName(raw) {
  if (typeof raw !== 'string') return null;
  let name = raw;
  // 헤더에는 한글을 실을 수 없어 클라이언트는 encodeURIComponent로 보낸다.
  try { name = decodeURIComponent(name); } catch { /* 원문 그대로 사용 */ }
  name = name.split(/[\\/]/).pop() ?? '';
  name = name.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_').trim().replace(/^\.+/, '');
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) return null;
  // 이중 확장자 위장 방지: 본문 쪽 점은 밑줄로 바꾼다 (evil.exe.png → evil_exe.png)
  let stem = name.slice(0, dot).replace(/\./g, '_').trim();
  const ext = name.slice(dot + 1).toLowerCase();
  if (!stem || !ATTACHMENT_TYPES[ext]) return null;
  stem = [...stem].slice(0, 100).join('');
  return { fileName: stem + '.' + ext, ext, mimeType: ATTACHMENT_TYPES[ext] };
}
function startsWithBytes(bytes, sig, offset = 0) {
  if (bytes.length < offset + sig.length) return false;
  return sig.every((b, i) => bytes[offset + i] === b);
}
function asciiAt(bytes, offset, text) {
  if (bytes.length < offset + text.length) return false;
  for (let i = 0; i < text.length; i++) if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  return true;
}
// 파일 끝(endIndex) 뒤에 0 패딩 외의 바이트가 붙어 있으면 폴리글롯
// (이미지 뒤에 ZIP/스크립트를 숨긴 파일)으로 본다.
function trailingPaddingOnly(bytes, endIndex) {
  for (let i = endIndex; i < bytes.length; i++) if (bytes[i] !== 0) return false;
  return true;
}
// JPEG 세그먼트 구조를 따라가 EOI(FF D9) 위치를 반환한다. 구조가 깨지면 -1.
// SOS 뒤 엔트로피 데이터에서는 FF 00(이스케이프)과 재시작 마커를 건너뛴다.
function jpegEoiIndex(bytes) {
  let pos = 2; // SOI(FF D8) 다음
  while (pos + 1 < bytes.length) {
    if (bytes[pos] !== 0xff) return -1;
    let marker = bytes[pos + 1];
    while (marker === 0xff && pos + 2 < bytes.length) { pos++; marker = bytes[pos + 1]; }
    if (marker === 0xd9) return pos;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { pos += 2; continue; }
    if (pos + 3 >= bytes.length) return -1;
    const segLen = (bytes[pos + 2] << 8) | bytes[pos + 3];
    if (segLen < 2 || pos + 2 + segLen > bytes.length) return -1;
    pos += 2 + segLen;
    if (marker !== 0xda) continue; // SOS가 아니면 다음 세그먼트
    // 엔트로피 데이터 스캔: 다음 마커가 나올 때까지
    while (pos + 1 < bytes.length) {
      if (bytes[pos] !== 0xff) { pos++; continue; }
      const next = bytes[pos + 1];
      if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) { pos += 2; continue; }
      break; // 마커 시작 → 바깥 루프에서 처리
    }
  }
  return -1;
}
// MP4/MOV(ISO BMFF): 최상위 박스를 파일 끝까지 걸어 구조가 정확히 맞아야 한다.
// 첫 박스는 ftyp이고 major brand가 확장자와 맞아야 하며(mp4=일반 브랜드,
// mov=QuickTime 'qt  '), moov와 mdat가 있어야 한다. 뒤에 붙인 ZIP/스크립트는
// 박스 타입/크기가 맞지 않아 거부된다(폴리글롯 차단).
const MP4_BRANDS = new Set([
  'isom', 'iso2', 'iso3', 'iso4', 'iso5', 'iso6', 'iso8', 'avc1', 'mp41', 'mp42',
  'dash', 'M4V ', 'M4VH', 'M4VP', '3gp4', '3gp5', '3gp6', '3g2a', '3g2b',
]);
const BMFF_TOP_BOXES = new Set([
  'ftyp', 'moov', 'mdat', 'free', 'skip', 'wide', 'pnot', 'uuid', 'styp',
  'sidx', 'moof', 'mfra', 'udta', 'meta',
]);
function u32be(bytes, offset) {
  return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) |
    (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
}
function bmffOk(ext, bytes) {
  let pos = 0;
  let first = true;
  let brand = null;
  let hasMoov = false;
  let hasMdat = false;
  while (pos < bytes.length) {
    // 박스 뒤 0 패딩만 허용(박스 크기 첫 바이트도 0이라 전부 0인지로 판정)
    if (pos > 0 && trailingPaddingOnly(bytes, pos)) break;
    if (pos + 8 > bytes.length) return false;
    let size = u32be(bytes, pos);
    const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
    if (!BMFF_TOP_BOXES.has(type)) return false;
    let header = 8;
    if (size === 1) { // 64비트 largesize
      if (pos + 16 > bytes.length || u32be(bytes, pos + 8) !== 0) return false;
      size = u32be(bytes, pos + 12);
      header = 16;
    } else if (size === 0) {
      size = bytes.length - pos; // 파일 끝까지(마지막 박스만 가능)
    }
    if (size < header || pos + size > bytes.length) return false;
    if (first) {
      if (type !== 'ftyp' || size < 16) return false;
      brand = String.fromCharCode(bytes[pos + 8], bytes[pos + 9], bytes[pos + 10], bytes[pos + 11]);
    }
    if (type === 'moov') hasMoov = true;
    if (type === 'mdat') hasMdat = true;
    pos += size;
    first = false;
  }
  if (!hasMoov || !hasMdat || !trailingPaddingOnly(bytes, pos)) return false;
  return ext === 'mov' ? brand === 'qt  ' : MP4_BRANDS.has(brand);
}
// WebM(EBML): EBML 헤더의 DocType가 'webm'이어야 하고(matroska 거부),
// Segment 자식 요소(Info/Tracks/Cluster 등)를 끝까지 걸어 구조를 확인한다.
// MediaRecorder처럼 Segment/Cluster 크기가 unknown인 파일도 자식을 걸어
// 검증하므로, 뒤에 붙인 ZIP/스크립트는 알 수 없는 요소로 거부된다.
function ebmlHeader(bytes, pos, end) {
  if (pos >= end || bytes[pos] === 0) return null;
  let idLen = 1;
  while (idLen <= 4 && !(bytes[pos] >> (8 - idLen) & 1)) idLen++;
  if (idLen > 4 || pos + idLen > end) return null;
  let id = 0;
  for (let i = 0; i < idLen; i++) id = id * 256 + bytes[pos + i];
  const sizePos = pos + idLen;
  if (sizePos >= end || bytes[sizePos] === 0) return null;
  let sizeLen = 1;
  while (sizeLen <= 8 && !(bytes[sizePos] >> (8 - sizeLen) & 1)) sizeLen++;
  if (sizeLen > 8 || sizePos + sizeLen > end) return null;
  let size = bytes[sizePos] & (0xff >> sizeLen);
  let unknown = size === (0xff >> sizeLen);
  for (let i = 1; i < sizeLen; i++) {
    size = size * 256 + bytes[sizePos + i];
    if (bytes[sizePos + i] !== 0xff) unknown = false;
  }
  return { id, size: unknown ? -1 : size, dataPos: sizePos + sizeLen };
}
const EBML_SEGMENT_CHILDREN = new Set([
  0x114d9b74, // SeekHead
  0x1549a966, // Info
  0x1654ae6b, // Tracks
  0x1f43b675, // Cluster
  0x1c53bb6b, // Cues
  0x1941a469, // Attachments
  0x1043a770, // Chapters
  0x1254c367, // Tags
  0xec, // Void
  0xbf, // CRC-32
]);
const EBML_CLUSTER_CHILDREN = new Set([
  0xe7, // Timestamp
  0xa3, // SimpleBlock
  0xa0, // BlockGroup
  0xa7, // Position
  0xab, // PrevSize
  0xec, // Void
  0xbf, // CRC-32
]);
function webmOk(bytes) {
  const end = bytes.length;
  const head = ebmlHeader(bytes, 0, end);
  if (!head || head.id !== 0x1a45dfa3 || head.size < 0) return false;
  const headEnd = head.dataPos + head.size;
  if (headEnd > end) return false;
  let docType = null;
  let pos = head.dataPos;
  while (pos < headEnd) {
    const child = ebmlHeader(bytes, pos, headEnd);
    if (!child || child.size < 0 || child.dataPos + child.size > headEnd) return false;
    if (child.id === 0x4282) { // DocType
      docType = dec.decode(bytes.subarray(child.dataPos, child.dataPos + child.size));
    }
    pos = child.dataPos + child.size;
  }
  if (pos !== headEnd || docType !== 'webm') return false;
  const segment = ebmlHeader(bytes, headEnd, end);
  if (!segment || segment.id !== 0x18538067) return false;
  const segEnd = segment.size < 0 ? end : segment.dataPos + segment.size;
  if (segEnd > end) return false;
  let hasTracks = false;
  let hasCluster = false;
  pos = segment.dataPos;
  while (pos < segEnd) {
    const el = ebmlHeader(bytes, pos, segEnd);
    if (!el || !EBML_SEGMENT_CHILDREN.has(el.id)) return false;
    if (el.id === 0x1654ae6b) hasTracks = true;
    if (el.id === 0x1f43b675) {
      hasCluster = true;
      if (el.size >= 0) {
        if (el.dataPos + el.size > segEnd) return false;
        pos = el.dataPos + el.size;
        continue;
      }
      // unknown 크기 Cluster: 자식을 걷다가 Segment 수준 요소가 나오면 종료
      let cpos = el.dataPos;
      while (cpos < segEnd) {
        const child = ebmlHeader(bytes, cpos, segEnd);
        if (!child) return false;
        if (EBML_SEGMENT_CHILDREN.has(child.id) && !EBML_CLUSTER_CHILDREN.has(child.id)) break;
        if (!EBML_CLUSTER_CHILDREN.has(child.id) || child.size < 0 ||
            child.dataPos + child.size > segEnd) return false;
        cpos = child.dataPos + child.size;
      }
      pos = cpos;
      continue;
    }
    if (el.size < 0 || el.dataPos + el.size > segEnd) return false;
    pos = el.dataPos + el.size;
  }
  return pos === segEnd && hasTracks && hasCluster && trailingPaddingOnly(bytes, segEnd);
}
// 확장자/MIME과 실제 내용이 일치하는지 매직바이트로 검증한다.
// 머리말 시그니처만이 아니라 꼬리 구조(IEND/EOI/트레일러/RIFF 크기/%%EOF)까지
// 확인해, 정상 파일 뒤에 다른 형식을 붙인 폴리글롯 위장을 차단한다.
export function attachmentContentOk(ext, bytes) {
  // 실행파일/아카이브 시그니처는 어떤 확장자로 위장해도 차단
  if (startsWithBytes(bytes, [0x4d, 0x5a]) || // MZ (Windows 실행파일)
      startsWithBytes(bytes, [0x7f, 0x45, 0x4c, 0x46]) || // ELF
      startsWithBytes(bytes, [0x50, 0x4b, 0x03, 0x04]) || // ZIP 계열
      startsWithBytes(bytes, [0x1f, 0x8b]) || // gzip
      startsWithBytes(bytes, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]) || // 7z
      startsWithBytes(bytes, [0x52, 0x61, 0x72, 0x21])) return false; // Rar!
  switch (ext) {
    case 'png': {
      if (!startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return false;
      // 첫 청크는 반드시 IHDR(길이 13)여야 한다
      if (!startsWithBytes(bytes, [0x00, 0x00, 0x00, 0x0d], 8) || !asciiAt(bytes, 12, 'IHDR')) return false;
      // IEND 청크(길이 0 + 'IEND' + CRC)로 끝나야 하고 뒤에 붙은 바이트 금지
      const iend = [0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
      for (let i = bytes.length - iend.length; i >= 33; i--) {
        if (startsWithBytes(bytes, iend, i)) return trailingPaddingOnly(bytes, i + iend.length);
      }
      return false;
    }
    case 'jpg':
    case 'jpeg': {
      if (!startsWithBytes(bytes, [0xff, 0xd8, 0xff])) return false;
      // 세그먼트를 파싱해 진짜 EOI 위치를 찾는다(EXIF 썸네일 속 EOI와 구분).
      // 모션포토처럼 EOI 뒤에 영상이 붙은 파일은 허용하되, 뒤쪽이
      // ZIP/실행파일 시그니처로 시작하면 폴리글롯으로 차단한다.
      const eoi = jpegEoiIndex(bytes);
      if (eoi < 0) return false;
      const tail = bytes.subarray(eoi + 2);
      let j = 0;
      while (j < tail.length && tail[j] === 0) j++;
      if (j === tail.length) return true;
      const rest = tail.subarray(j);
      return !startsWithBytes(rest, [0x50, 0x4b, 0x03, 0x04]) &&
        !startsWithBytes(rest, [0x4d, 0x5a]) &&
        !startsWithBytes(rest, [0x7f, 0x45, 0x4c, 0x46]);
    }
    case 'gif': {
      if (!asciiAt(bytes, 0, 'GIF87a') && !asciiAt(bytes, 0, 'GIF89a')) return false;
      // 트레일러(0x3B)로 끝나야 한다. 뒤에 ZIP을 붙인 GIFAR 차단.
      let end = bytes.length;
      while (end > 0 && bytes[end - 1] === 0) end--;
      return end > 13 && bytes[end - 1] === 0x3b;
    }
    case 'webp': {
      if (!asciiAt(bytes, 0, 'RIFF') || !asciiAt(bytes, 8, 'WEBP')) return false;
      // RIFF 크기 필드(리틀엔디언)가 실제 길이와 맞아야 한다
      const riffSize = bytes[4] | (bytes[5] << 8) | (bytes[6] << 16) | (bytes[7] << 24);
      const riffEnd = 8 + riffSize;
      return riffEnd >= 12 && riffEnd <= bytes.length && trailingPaddingOnly(bytes, riffEnd);
    }
    case 'pdf': {
      if (!asciiAt(bytes, 0, '%PDF-')) return false;
      // %%EOF 마커가 파일 끝부분(마지막 1KB)에 있어야 한다
      const tail = dec.decode(bytes.subarray(Math.max(0, bytes.length - 1024)));
      return tail.includes('%%EOF');
    }
    case 'txt': {
      let text;
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return false; }
      // NUL/제어문자(탭·줄바꿈 제외)가 있으면 바이너리로 본다
      if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) return false;
      // HTML/SVG/XML/스크립트로 위장한 txt 차단 (다운로드는 attachment지만 이중 방어)
      const head = text.replace(/^\ufeff/, '').trimStart().slice(0, 512).toLowerCase();
      if (head.startsWith('<!doctype') || head.startsWith('<html') || head.startsWith('<svg') ||
          head.startsWith('<?xml') || head.startsWith('<script') || head.startsWith('#!')) return false;
      return true;
    }
    case 'mp4':
    case 'mov': return bmffOk(ext, bytes);
    case 'webm': return webmOk(bytes);
    default: return false;
  }
}
// 단일 Range만 지원한다(영상 재생/탐색용). 다중 Range·형식 오류는
// RFC 9110대로 헤더를 무시하고 전체 응답(null), 범위 밖은 'unsatisfiable'(416).
export function parseRangeHeader(header, total) {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (match[1] === '' && match[2] === '')) return null;
  if (total === 0) return 'unsatisfiable';
  if (match[1] === '') { // suffix: 마지막 N바이트
    const suffix = Number(match[2]);
    if (suffix === 0) return 'unsatisfiable';
    return { start: Math.max(0, total - suffix), end: total - 1 };
  }
  const start = Number(match[1]);
  if (start >= total) return 'unsatisfiable';
  const end = match[2] === '' ? total - 1 : Math.min(Number(match[2]), total - 1);
  if (end < start) return null;
  return { start, end };
}
export function attachmentMeta(row) {
  return {
    id: row.id, fileName: row.file_name, mimeType: row.mime_type, size: row.size,
    groupId: row.group_id ?? null, recipientId: row.recipient_id ?? null,
    createdAt: row.created_at, expiresAt: row.expires_at,
  };
}

// ---------- 이미지 메타데이터(EXIF 등) 서버측 제거 ----------
// 첨부 저장 전에 호출한다. 클라이언트가 지웠다고 믿지 않는다.
// - JPEG: APP1(EXIF/XMP)·APP13(IPTC)·COM 세그먼트 제거, EOI 뒤 꼬리
//   (모션포토 영상 등 메타데이터 포함 가능)는 잘라낸다.
// - PNG: ancillary 청크 제거(eXIf/tEXt/iTXt/zTXt/tIME 등). 단 투명도
//   tRNS와 색상 gAMA/cHRM/sRGB는 표시 품질에 필요해 유지한다.
// - WebP: EXIF/XMP 청크 제거 + VP8X 플래그 정리 + RIFF 크기 재계산.
// 구조를 끝까지 파싱할 수 없으면 null을 돌려 업로드를 거부하게 한다.
function concatBytes(parts) {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}
function stripJpegMetadata(bytes) {
  if (!startsWithBytes(bytes, [0xff, 0xd8])) return null;
  const parts = [bytes.subarray(0, 2)];
  let pos = 2;
  while (pos + 1 < bytes.length) {
    if (bytes[pos] !== 0xff) return null;
    let marker = bytes[pos + 1];
    let markerPos = pos;
    while (marker === 0xff && markerPos + 2 < bytes.length) { markerPos++; marker = bytes[markerPos + 1]; }
    if (marker === 0xd9) { // EOI: 여기서 끝내고 뒤 꼬리는 버린다
      parts.push(bytes.subarray(markerPos, markerPos + 2));
      return concatBytes(parts);
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      parts.push(bytes.subarray(pos, markerPos + 2));
      pos = markerPos + 2;
      continue;
    }
    if (markerPos + 3 >= bytes.length) return null;
    const segLen = (bytes[markerPos + 2] << 8) | bytes[markerPos + 3];
    if (segLen < 2 || markerPos + 2 + segLen > bytes.length) return null;
    const segEnd = markerPos + 2 + segLen;
    if (marker === 0xda) { // SOS: 엔트로피 데이터부터 EOI까지 그대로
      const eoi = jpegEoiIndex(bytes);
      if (eoi < 0) return null;
      parts.push(bytes.subarray(pos, eoi + 2));
      return concatBytes(parts);
    }
    // APP1(0xe1)=EXIF/XMP, APP13(0xed)=IPTC/Photoshop, COM(0xfe)=주석
    if (marker !== 0xe1 && marker !== 0xed && marker !== 0xfe) {
      parts.push(bytes.subarray(pos, segEnd));
    }
    pos = segEnd;
  }
  return null;
}
const PNG_KEEP_ANCILLARY = new Set(['tRNS', 'gAMA', 'cHRM', 'sRGB']);
function stripPngMetadata(bytes) {
  if (!startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return null;
  const parts = [bytes.subarray(0, 8)];
  let pos = 8;
  let sawIend = false;
  while (pos + 8 <= bytes.length) {
    const len = u32be(bytes, pos);
    const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
    const end = pos + 12 + len; // 길이+타입+데이터+CRC
    if (end > bytes.length) return null;
    const ancillary = (bytes[pos + 4] & 0x20) !== 0; // 타입 첫 글자 소문자
    if (!ancillary || PNG_KEEP_ANCILLARY.has(type)) parts.push(bytes.subarray(pos, end));
    pos = end;
    if (type === 'IEND') { sawIend = true; break; }
  }
  if (!sawIend) return null;
  return concatBytes(parts);
}
function stripWebpMetadata(bytes) {
  if (!asciiAt(bytes, 0, 'RIFF') || !asciiAt(bytes, 8, 'WEBP')) return null;
  const riffSize = (bytes[4] | (bytes[5] << 8) | (bytes[6] << 16) | (bytes[7] << 24)) >>> 0;
  const riffEnd = 8 + riffSize;
  if (riffEnd < 12 || riffEnd > bytes.length) return null;
  const chunks = [];
  let pos = 12;
  while (pos + 8 <= riffEnd) {
    const type = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
    const size = (bytes[pos + 4] | (bytes[pos + 5] << 8) |
      (bytes[pos + 6] << 16) | (bytes[pos + 7] << 24)) >>> 0;
    const padded = size + (size % 2);
    if (pos + 8 + padded > riffEnd) return null;
    if (type !== 'EXIF' && type !== 'XMP ') {
      const chunk = new Uint8Array(bytes.subarray(pos, pos + 8 + padded));
      if (type === 'VP8X' && size >= 1) {
        // VP8X 플래그: ICC 0x20, Alpha 0x10, EXIF 0x08, XMP 0x04, Animation 0x02
        chunk[8] &= ~(0x08 | 0x04);
      }
      chunks.push(chunk);
    }
    pos += 8 + padded;
  }
  if (pos !== riffEnd) return null;
  const body = concatBytes(chunks);
  const out = new Uint8Array(12 + body.length);
  out.set(bytes.subarray(0, 12));
  const newRiffSize = 4 + body.length;
  out[4] = newRiffSize & 0xff;
  out[5] = (newRiffSize >> 8) & 0xff;
  out[6] = (newRiffSize >> 16) & 0xff;
  out[7] = (newRiffSize >> 24) & 0xff;
  out.set(body, 12);
  return out;
}
export function stripImageMetadata(ext, bytes) {
  switch (ext) {
    case 'jpg':
    case 'jpeg': return stripJpegMetadata(bytes);
    case 'png': return stripPngMetadata(bytes);
    case 'webp': return stripWebpMetadata(bytes);
    default: return bytes; // gif/pdf/txt/영상은 이번 범위 밖(원본 유지)
  }
}
