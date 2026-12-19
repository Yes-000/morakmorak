import { describe, expect, it } from 'vitest';
import {
  ATTACHMENT_FILE_ACCEPT,
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_PHOTO_ACCEPT,
  attachmentPreviewKind,
  checkAttachment,
  formatFileSize,
} from './attachment';

describe('첨부 accept 분리 (+ 메뉴 사진·영상/파일)', () => {
  it('사진·영상 입력은 image/*,video/*, 파일 입력은 PDF/txt만 받는다', () => {
    expect(ATTACHMENT_PHOTO_ACCEPT).toBe('image/*,video/*');
    expect(ATTACHMENT_FILE_ACCEPT).toBe('application/pdf,text/plain,.pdf,.txt');
    expect(ATTACHMENT_FILE_ACCEPT).not.toContain('image');
    expect(ATTACHMENT_FILE_ACCEPT).not.toContain('video');
    expect(ATTACHMENT_PHOTO_ACCEPT).not.toContain('pdf');
  });
});

describe('채팅 첨부 검증', () => {
  it('사진·PDF·txt는 허용한다', () => {
    expect(checkAttachment({ name: 'a.png', type: 'image/png', size: 10 })).toEqual({
      ok: true, kind: 'photo', mimeType: 'image/png',
    });
    expect(checkAttachment({ name: 'a.pdf', type: 'application/pdf', size: 10 })).toMatchObject({
      ok: true, kind: 'pdf',
    });
    expect(checkAttachment({ name: '메모.txt', type: '', size: 10 })).toEqual({
      ok: true, kind: 'text', mimeType: 'text/plain',
    });
  });

  it('2MB를 넘으면 거른다. 정확히 2MB는 허용한다', () => {
    expect(checkAttachment({ name: 'a.pdf', type: 'application/pdf', size: ATTACHMENT_MAX_BYTES }).ok).toBe(true);
    const over = checkAttachment({ name: 'a.pdf', type: 'application/pdf', size: ATTACHMENT_MAX_BYTES + 1 });
    expect(over).toEqual({ ok: false, message: '파일은 2MB까지만 첨부할 수 있어요.' });
  });

  it('영상(mp4/webm/mov)은 허용하고 mime이 비면 확장자로 보정한다', () => {
    expect(checkAttachment({ name: 'a.mp4', type: 'video/mp4', size: 10 })).toEqual({
      ok: true, kind: 'video', mimeType: 'video/mp4',
    });
    expect(checkAttachment({ name: 'a.webm', type: 'video/webm', size: 10 })).toMatchObject({
      ok: true, kind: 'video',
    });
    expect(checkAttachment({ name: '클립.MOV', type: '', size: 10 })).toEqual({
      ok: true, kind: 'video', mimeType: 'video/quicktime',
    });
    expect(
      checkAttachment({ name: 'a.mp4', type: 'video/mp4', size: ATTACHMENT_MAX_BYTES }).ok,
    ).toBe(true);
  });

  it('재생 불가 영상·영상 위장·2MB 초과 영상은 거른다', () => {
    expect(checkAttachment({ name: 'a.avi', type: 'video/x-msvideo', size: 10 }).ok).toBe(false);
    expect(checkAttachment({ name: 'a.mp4', type: 'application/zip', size: 10 }).ok).toBe(false);
    expect(
      checkAttachment({ name: 'a.mp4', type: 'video/mp4', size: ATTACHMENT_MAX_BYTES + 1 }).ok,
    ).toBe(false);
  });

  it('미리보기 종류 판정: 사진/영상/파일', () => {
    expect(attachmentPreviewKind('image/png')).toBe('image');
    expect(attachmentPreviewKind('video/mp4')).toBe('video');
    expect(attachmentPreviewKind('application/pdf')).toBe('file');
    expect(attachmentPreviewKind('text/plain')).toBe('file');
  });

  it('다른 형식과 빈 파일은 거른다', () => {
    expect(checkAttachment({ name: 'a.zip', type: 'application/zip', size: 10 }).ok).toBe(false);
    expect(checkAttachment({ name: 'a.txt', type: 'text/plain', size: 0 }).ok).toBe(false);
  });

  it('크기를 읽기 좋게 표기한다', () => {
    expect(formatFileSize(512)).toBe('512B');
    expect(formatFileSize(1536)).toBe('1.5KB');
    expect(formatFileSize(2 * 1024 * 1024)).toBe('2MB');
  });
});
