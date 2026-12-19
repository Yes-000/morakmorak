import { describe, expect, it } from 'vitest';
import { normalizeServerEvent, parseAttachmentMeta, type ServerEvent } from './api';

describe('첨부 메타 유연 파싱', () => {
  it('{attachment:{...}} 형태를 읽는다', () => {
    expect(
      parseAttachmentMeta({
        attachment: { id: 'a1', fileName: '사진.png', mimeType: 'image/png', size: 123 },
      }),
    ).toEqual({ id: 'a1', fileName: '사진.png', mimeType: 'image/png', size: 123 });
  });

  it('snake_case·평평한 형태·숫자 id도 읽는다', () => {
    expect(
      parseAttachmentMeta({ id: 7, file_name: '메모.txt', mime_type: 'text/plain', size: 3 }),
    ).toEqual({ id: '7', fileName: '메모.txt', mimeType: 'text/plain', size: 3 });
    expect(parseAttachmentMeta({ attachmentId: 'x9' })).toEqual({
      id: 'x9',
      fileName: '첨부 파일',
      mimeType: 'application/octet-stream',
      size: 0,
    });
  });

  it('id가 없으면 null', () => {
    expect(parseAttachmentMeta(null)).toBeNull();
    expect(parseAttachmentMeta({})).toBeNull();
    expect(parseAttachmentMeta({ attachment: { fileName: 'a.png' } })).toBeNull();
  });

  it('이벤트 정규화: attachment_id만 있어도 메타를 채운다', () => {
    const event: ServerEvent = {
      id: 1,
      from_id: 'u1',
      from_name: '친구',
      type: 'file',
      body: null,
      created_at: 0,
      attachment_id: 'att-1',
    };
    const normalized = normalizeServerEvent(event);
    expect(normalized.attachment?.id).toBe('att-1');
    expect(normalized.attachment_id).toBe('att-1');
  });
});
