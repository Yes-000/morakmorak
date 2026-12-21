import { describe, expect, it } from 'vitest';
import { detectImageKind, stripImageMetadata } from './exif';

const u8 = (...values: number[]) => new Uint8Array(values);
const asciiBytes = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));
const contains = (haystack: Uint8Array, needle: string) =>
  new TextDecoder('latin1').decode(haystack).includes(needle);

function jpegSegment(marker: number, payload: string): Uint8Array {
  const body = asciiBytes(payload);
  const length = body.length + 2;
  return new Uint8Array([0xff, marker, length >> 8, length & 0xff, ...body]);
}

describe('stripImageMetadata', () => {
  it('JPEG APP1(Exif)·COM을 지우고 APP0·SOS 데이터는 남긴다', () => {
    const jpeg = new Uint8Array([
      0xff, 0xd8,
      ...jpegSegment(0xe0, 'JFIF\0'),
      ...jpegSegment(0xe1, 'Exif\0\0GPS-SECRET'),
      ...jpegSegment(0xfe, 'comment-secret'),
      ...jpegSegment(0xdb, 'quant'),
      0xff, 0xda, 0x00, 0x08, 1, 2, 3, 0xff, 0xd9,
    ]);
    const out = stripImageMetadata(jpeg);
    expect(contains(out, 'GPS-SECRET')).toBe(false);
    expect(contains(out, 'comment-secret')).toBe(false);
    expect(contains(out, 'JFIF')).toBe(true);
    expect(contains(out, 'quant')).toBe(true);
    expect(out[out.length - 1]).toBe(0xd9);
  });

  it('PNG eXIf·tEXt 청크를 지운다', () => {
    const chunk = (type: string, payload: string) => {
      const body = asciiBytes(payload);
      return new Uint8Array([
        0, 0, 0, body.length, ...asciiBytes(type), ...body, 0, 0, 0, 0,
      ]);
    };
    const png = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      ...chunk('IHDR', 'ihdrdata12345'),
      ...chunk('eXIf', 'GPS-SECRET'),
      ...chunk('tEXt', 'Author\0secret'),
      ...chunk('IDAT', 'imagedata'),
      ...chunk('IEND', ''),
    ]);
    const out = stripImageMetadata(png);
    expect(contains(out, 'GPS-SECRET')).toBe(false);
    expect(contains(out, 'secret')).toBe(false);
    expect(contains(out, 'imagedata')).toBe(true);
  });

  it('WebP EXIF·XMP 청크를 지우고 VP8X 플래그와 RIFF 크기를 맞춘다', () => {
    const chunk = (type: string, payload: number[]) => {
      const padded = payload.length % 2 ? [...payload, 0] : payload;
      return new Uint8Array([
        ...asciiBytes(type),
        payload.length & 0xff, 0, 0, 0,
        ...padded,
      ]);
    };
    const body = new Uint8Array([
      ...chunk('VP8X', [0x0c, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
      ...chunk('EXIF', [...asciiBytes('GPS-SECRET')]),
      ...chunk('VP8 ', [1, 2, 3, 4]),
    ]);
    const riffSize = 4 + body.length;
    const webp = new Uint8Array([
      ...asciiBytes('RIFF'), riffSize & 0xff, 0, 0, 0, ...asciiBytes('WEBP'), ...body,
    ]);
    const out = stripImageMetadata(webp);
    expect(contains(out, 'GPS-SECRET')).toBe(false);
    // VP8X 플래그 바이트(헤더 12 + 청크 헤더 8) 에서 EXIF/XMP 비트가 꺼져 있다
    expect(out[20] & 0x0c).toBe(0);
    const outRiff = out[4] | (out[5] << 8);
    expect(outRiff).toBe(out.length - 8);
  });

  it('GIF 주석 확장을 지우고 애니메이션 확장은 남긴다', () => {
    const subBlocks = (payload: string) => {
      const body = asciiBytes(payload);
      return new Uint8Array([body.length, ...body, 0]);
    };
    const gif = new Uint8Array([
      ...asciiBytes('GIF89a'),
      1, 0, 1, 0, 0x00, 0, 0, // 논리 화면 기술자(전역 색상표 없음)
      0x21, 0xfe, ...subBlocks('comment-secret'),
      0x21, 0xff, ...subBlocks('NETSCAPE2.0'),
      0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0x00, 2, 2, 0x44, 0x01, 0,
      0x3b,
    ]);
    const out = stripImageMetadata(gif);
    expect(contains(out, 'comment-secret')).toBe(false);
    expect(contains(out, 'NETSCAPE2.0')).toBe(true);
    expect(out[out.length - 1]).toBe(0x3b);
  });

  it('모르는 형식·깨진 파일은 원본 그대로 돌려준다', () => {
    const other = asciiBytes('%PDF-1.7 hello');
    expect(detectImageKind(other)).toBe('other');
    expect(stripImageMetadata(other)).toBe(other);
    const broken = u8(0xff, 0xd8, 0xff, 0xe1, 0x00);
    expect(stripImageMetadata(broken)).toBe(broken);
  });
});
