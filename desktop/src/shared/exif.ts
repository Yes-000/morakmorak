// 업로드 전 이미지 메타데이터(EXIF 등) 제거.
//
// 사진에는 촬영 위치(GPS)·기기 정보가 EXIF로 들어 있을 수 있어, 서버로
// 보내기 전에 클라이언트에서 지운다. 재인코딩 없이 바이트 단위로
// 메타데이터 구간만 들어내므로 화질·애니메이션은 그대로다.
// - JPEG: APP1(Exif/XMP)·APP13(Photoshop IRB)·COM 구간 제거.
//   APP0(JFIF)·APP2(ICC 색상 프로파일)는 유지한다.
// - PNG: eXIf·tEXt·iTXt·zTXt 청크 제거.
// - WebP: EXIF·XMP 청크 제거 + VP8X 플래그 정리.
// - GIF: 주석(Comment)·평문(Plain Text) 확장 제거. 애니메이션 확장은 유지.
// - 그 외 형식(영상·PDF·txt 등)과 파싱 실패 시에는 원본을 그대로 돌려준다.
//   (업로드를 막지 않는 쪽을 택했다. 서버도 형식을 다시 검사한다.)

export type ImageMetaKind = 'jpeg' | 'png' | 'webp' | 'gif' | 'other';

export function detectImageKind(bytes: Uint8Array): ImageMetaKind {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
  ) return 'png';
  if (
    bytes.length >= 12 &&
    ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP'
  ) return 'webp';
  if (bytes.length >= 6 && (ascii(bytes, 0, 6) === 'GIF87a' || ascii(bytes, 0, 6) === 'GIF89a')) return 'gif';
  return 'other';
}

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  let s = '';
  for (let i = 0; i < length; i += 1) s += String.fromCharCode(bytes[offset + i] ?? 0);
  return s;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function stripJpeg(bytes: Uint8Array): Uint8Array | null {
  const parts: Uint8Array[] = [bytes.subarray(0, 2)]; // SOI
  let i = 2;
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xff) return null;
    // 패딩 0xFF 건너뛰기
    let markerAt = i;
    while (markerAt + 1 < bytes.length && bytes[markerAt + 1] === 0xff) markerAt += 1;
    const marker = bytes[markerAt + 1];
    if (marker === 0xda) {
      // SOS부터 끝까지는 압축 데이터라 그대로 복사한다.
      parts.push(bytes.subarray(i));
      return concat(parts);
    }
    if (marker === 0xd9) {
      parts.push(bytes.subarray(i, markerAt + 2));
      return concat(parts);
    }
    // 길이 없는 마커(RSTn, TEM)
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      parts.push(bytes.subarray(i, markerAt + 2));
      i = markerAt + 2;
      continue;
    }
    const length = (bytes[markerAt + 2] << 8) | bytes[markerAt + 3];
    if (length < 2 || markerAt + 2 + length > bytes.length) return null;
    const segment = bytes.subarray(i, markerAt + 2 + length);
    const drop = marker === 0xe1 || marker === 0xed || marker === 0xfe; // APP1, APP13, COM
    if (!drop) parts.push(segment);
    i = markerAt + 2 + length;
  }
  return null;
}

function stripPng(bytes: Uint8Array): Uint8Array | null {
  const dropTypes = new Set(['eXIf', 'tEXt', 'iTXt', 'zTXt']);
  const parts: Uint8Array[] = [bytes.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= bytes.length) {
    const length =
      (bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3];
    if (length < 0 || i + 12 + length > bytes.length) return null;
    const type = ascii(bytes, i + 4, 4);
    if (!dropTypes.has(type)) parts.push(bytes.subarray(i, i + 12 + length));
    i += 12 + length;
    if (type === 'IEND') return concat(parts);
  }
  return null;
}

function stripWebp(bytes: Uint8Array): Uint8Array | null {
  const parts: Uint8Array[] = [];
  let i = 12;
  let sawChunk = false;
  while (i + 8 <= bytes.length) {
    const type = ascii(bytes, i, 4);
    const size =
      bytes[i + 4] | (bytes[i + 5] << 8) | (bytes[i + 6] << 16) | (bytes[i + 7] << 24);
    const padded = size + (size % 2);
    if (size < 0 || i + 8 + padded > bytes.length) return null;
    const chunk = bytes.subarray(i, i + 8 + padded);
    if (type !== 'EXIF' && type !== 'XMP ') {
      if (type === 'VP8X' && size >= 1) {
        // EXIF(0x08)·XMP(0x04) 플래그를 끈다. 원본 배열은 건드리지 않는다.
        const copy = new Uint8Array(chunk);
        copy[8] &= ~(0x08 | 0x04);
        parts.push(copy);
      } else {
        parts.push(chunk);
      }
    }
    sawChunk = true;
    i += 8 + padded;
  }
  if (!sawChunk || i !== bytes.length) return null;
  const body = concat(parts);
  const header = new Uint8Array(12);
  header.set(bytes.subarray(0, 12));
  const riffSize = 4 + body.length;
  header[4] = riffSize & 0xff;
  header[5] = (riffSize >> 8) & 0xff;
  header[6] = (riffSize >> 16) & 0xff;
  header[7] = (riffSize >> 24) & 0xff;
  return concat([header, body]);
}

function stripGif(bytes: Uint8Array): Uint8Array | null {
  // 헤더(6) + 논리 화면 기술자(7) + 선택적 전역 색상표
  if (bytes.length < 13) return null;
  let i = 13;
  const packed = bytes[10];
  if (packed & 0x80) i += 3 * (2 << (packed & 0x07));
  if (i > bytes.length) return null;
  const parts: Uint8Array[] = [bytes.subarray(0, i)];

  const skipSubBlocks = (start: number): number => {
    let p = start;
    while (p < bytes.length) {
      const size = bytes[p];
      p += 1;
      if (size === 0) return p;
      p += size;
      if (p > bytes.length) return -1;
    }
    return -1;
  };

  while (i < bytes.length) {
    const introducer = bytes[i];
    if (introducer === 0x3b) {
      parts.push(bytes.subarray(i, i + 1));
      return concat(parts);
    }
    if (introducer === 0x21) {
      // 확장 블록: 라벨 1바이트 + 서브블록들. 주석/평문만 버린다.
      const label = bytes[i + 1];
      let end: number;
      if (label === 0xf9) {
        // 그래픽 제어 확장: 고정 크기
        end = i + 2 + 1 + bytes[i + 2] + 1;
        if (end > bytes.length) return null;
      } else if (label === 0x01) {
        // 평문 확장: 블록 크기 바이트 뒤 서브블록
        end = skipSubBlocks(i + 3 + bytes[i + 2]);
        if (end < 0) return null;
      } else {
        end = skipSubBlocks(i + 2);
        if (end < 0) return null;
      }
      if (label !== 0xfe && label !== 0x01) parts.push(bytes.subarray(i, end));
      i = end;
      continue;
    }
    if (introducer === 0x2c) {
      // 이미지 기술자(9) + 선택적 지역 색상표 + LZW 최소 코드 크기(1) + 서브블록
      if (i + 10 > bytes.length) return null;
      let p = i + 10;
      const imagePacked = bytes[i + 9];
      if (imagePacked & 0x80) p += 3 * (2 << (imagePacked & 0x07));
      if (p >= bytes.length) return null;
      const end = skipSubBlocks(p + 1);
      if (end < 0) return null;
      parts.push(bytes.subarray(i, end));
      i = end;
      continue;
    }
    return null;
  }
  return null;
}

/**
 * 이미지 바이트에서 메타데이터를 제거한다.
 * 제거할 게 없거나 형식을 모르거나 파싱에 실패하면 원본을 그대로 돌려준다.
 */
export function stripImageMetadata(bytes: Uint8Array): Uint8Array {
  try {
    const kind = detectImageKind(bytes);
    const stripped =
      kind === 'jpeg' ? stripJpeg(bytes)
        : kind === 'png' ? stripPng(bytes)
          : kind === 'webp' ? stripWebp(bytes)
            : kind === 'gif' ? stripGif(bytes)
              : null;
    return stripped ?? bytes;
  } catch {
    return bytes;
  }
}

/**
 * 업로드 직전 파일 정리. 이미지면 메타데이터를 지운 새 File을,
 * 아니면 원본 File을 돌려준다.
 */
export async function stripFileMetadata(file: File): Promise<File> {
  if (!file.type.startsWith('image/')) return file;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const stripped = stripImageMetadata(bytes);
    if (stripped === bytes) return file;
    return new File([stripped as BlobPart], file.name, {
      type: file.type,
      lastModified: file.lastModified,
    });
  } catch {
    return file;
  }
}
