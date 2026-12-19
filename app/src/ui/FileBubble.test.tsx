// 첨부 말풍선 카카오톡식 메뉴: 사진 라이트박스 하단 바(다운로드·복사·공유),
// 영상 아래 버튼, 파일 칩/무대 칩은 바로 받지 않고 시트 메뉴를 연다.
// 액션 실행(클립보드·공유·다운로드)은 의존성 주입으로 검증한다.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  AttachmentActionButtons,
  AttachmentActionMenu,
  AttachmentLightbox,
  AttachmentVideoPlayer,
  FileBubble,
  StageFileBubble,
  attachmentActions,
  performAttachmentAction,
} from './FileBubble';
import type { ChatAttachment } from './prefs';

const photo: ChatAttachment = {
  id: 'att-photo',
  fileName: '점심 사진.png',
  mimeType: 'image/png',
  size: 1536 * 1024,
};
const jpeg: ChatAttachment = {
  id: 'att-jpeg',
  fileName: '바다.jpg',
  mimeType: 'image/jpeg',
  size: 2048,
};
const video: ChatAttachment = {
  id: 'att-video',
  fileName: '산책.mp4',
  mimeType: 'video/mp4',
  size: 1024 * 1024,
};
const pdf: ChatAttachment = {
  id: 'att-pdf',
  fileName: '문서.pdf',
  mimeType: 'application/pdf',
  size: 2048,
};
const txt: ChatAttachment = {
  id: 'att-txt',
  fileName: '메모.txt',
  mimeType: 'text/plain',
  size: 12,
};

describe('FileBubble 미리보기', () => {
  it('사진은 blob을 받기 전 플레이스홀더만 두고 다운로드 버튼을 붙이지 않는다', () => {
    const html = renderToStaticMarkup(<FileBubble attachment={photo} />);
    expect(html).toContain('file-preview-loading');
    expect(html).not.toContain('file-chip');
    expect(html).not.toContain('다운로드');
  });

  it('영상도 파일 칩 대신 플레이어 자리(플레이스홀더)를 둔다', () => {
    const html = renderToStaticMarkup(<FileBubble attachment={video} />);
    expect(html).toContain('file-preview-loading');
    expect(html).not.toContain('file-chip');
  });

  it('PDF·txt 칩은 바로 받지 않고 메뉴를 여는 버튼이다', () => {
    for (const attachment of [pdf, txt]) {
      const html = renderToStaticMarkup(<FileBubble attachment={attachment} />);
      expect(html).toContain('file-chip');
      expect(html).toContain(attachment.fileName);
      expect(html).toContain(`${attachment.fileName} 파일 메뉴 열기`);
      expect(html).toContain('aria-haspopup="dialog"');
      expect(html).toContain('열기');
      expect(html).not.toContain('다운로드');
    }
  });

  it('영상 플레이어는 controls와 blob URL로 렌더링된다', () => {
    const html = renderToStaticMarkup(
      <AttachmentVideoPlayer attachment={video} url="blob:mock-video" />,
    );
    expect(html).toContain('<video');
    expect(html).toContain('controls=""');
    expect(html).toContain('src="blob:mock-video"');
    expect(html).toContain('playsInline=""');
  });

  it('영상 아래 액션은 다운로드·공유만 둔다(복사 없음)', () => {
    const html = renderToStaticMarkup(
      <AttachmentActionButtons attachment={video} variant="inline" />,
    );
    expect(html).toContain('산책.mp4 다운로드');
    expect(html).toContain('산책.mp4 공유');
    expect(html).not.toContain('복사');
  });

  it('라이트박스는 큰 사진·닫기와 하단 메뉴바(다운로드·복사·공유)를 보여준다', () => {
    const html = renderToStaticMarkup(
      <AttachmentLightbox attachment={photo} url="blob:mock-photo" onClose={() => undefined} />,
    );
    expect(html).toContain('attach-lightbox');
    expect(html).toContain('src="blob:mock-photo"');
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('크게 보기 닫기');
    expect(html).toContain('점심 사진.png');
    expect(html).toContain('1.5MB');
    expect(html).toContain('file-action-row-bar');
    expect(html).toContain('점심 사진.png 다운로드');
    expect(html).toContain('점심 사진.png 복사');
    expect(html).toContain('점심 사진.png 공유');
  });
});

describe('파일 시트 메뉴', () => {
  it('PDF 메뉴는 다운로드·공유·취소만 있고 복사는 없다', () => {
    const html = renderToStaticMarkup(
      <AttachmentActionMenu attachment={pdf} onClose={() => undefined} />,
    );
    expect(html).toContain('file-menu-backdrop');
    expect(html).toContain('file-menu-sheet');
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('문서.pdf 메뉴');
    expect(html).toContain('PDF 파일');
    expect(html).toContain('문서.pdf 다운로드');
    expect(html).toContain('문서.pdf 공유');
    expect(html).not.toContain('문서.pdf 복사');
    expect(html).toContain('취소');
  });

  it('txt 메뉴는 내용 복사까지 보여준다', () => {
    const html = renderToStaticMarkup(
      <AttachmentActionMenu attachment={txt} onClose={() => undefined} />,
    );
    expect(html).toContain('텍스트 파일');
    expect(html).toContain('메모.txt 다운로드');
    expect(html).toContain('메모.txt 복사');
    expect(html).toContain('메모.txt 공유');
  });

  it('무대 파일 칩도 바로 받지 않고 메뉴를 여는 버튼 역할이다', () => {
    for (const attachment of [pdf, video]) {
      const html = renderToStaticMarkup(<StageFileBubble attachment={attachment} />);
      expect(html).toContain('role="button"');
      expect(html).toContain('tabindex="0"');
      expect(html).toContain(`${attachment.fileName} 파일 메뉴 열기`);
      expect(html).toContain('aria-haspopup="dialog"');
      expect(html).not.toContain('받기');
    }
  });
});

describe('attachmentActions', () => {
  it('종류별 액션을 정한다', () => {
    expect(attachmentActions(photo)).toEqual(['download', 'copy', 'share']);
    expect(attachmentActions(video)).toEqual(['download', 'share']);
    expect(attachmentActions(txt)).toEqual(['download', 'copy', 'share']);
    expect(attachmentActions(pdf)).toEqual(['download', 'share']);
  });
});

describe('performAttachmentAction', () => {
  it('다운로드는 인증 fetch로 받아 파일명으로 저장한다', async () => {
    const blob = new Blob(['pdf'], { type: 'application/pdf' });
    const fetchBlob = vi.fn(async () => blob);
    const saveBlob = vi.fn();
    const result = await performAttachmentAction('download', pdf, { fetchBlob, saveBlob });
    expect(result.ok).toBe(true);
    expect(fetchBlob).toHaveBeenCalledWith('att-pdf');
    expect(saveBlob).toHaveBeenCalledWith(blob, '문서.pdf');
  });

  it('미리 받아 둔 blob이 있으면 다시 받지 않는다', async () => {
    const blob = new Blob(['png'], { type: 'image/png' });
    const fetchBlob = vi.fn(async () => new Blob([]));
    const saveBlob = vi.fn();
    const result = await performAttachmentAction('download', photo, {
      blob,
      fetchBlob,
      saveBlob,
    });
    expect(result.ok).toBe(true);
    expect(fetchBlob).not.toHaveBeenCalled();
    expect(saveBlob).toHaveBeenCalledWith(blob, '점심 사진.png');
  });

  it('다운로드 fetch 실패는 안내 문구로 돌려준다', async () => {
    const result = await performAttachmentAction('download', pdf, {
      fetchBlob: async () => {
        throw new Error('boom');
      },
      saveBlob: vi.fn(),
    });
    expect(result.ok).toBe(false);
    expect(result.notice).toContain('네트워크');
  });

  it('PNG 사진 복사는 image/png ClipboardItem 데이터로 쓴다', async () => {
    const blob = new Blob(['png'], { type: 'image/png' });
    let written: Record<string, Blob | string | Promise<Blob | string>> | null = null;
    const result = await performAttachmentAction('copy', photo, {
      blob,
      writeClipboardData: async (data) => {
        written = data;
      },
    });
    expect(result).toEqual({ ok: true, notice: '사진을 복사했어요.' });
    const value = await written!['image/png'];
    expect(value).toBeInstanceOf(Blob);
    expect((value as Blob).type).toBe('image/png');
  });

  it('PNG가 아닌 사진은 PNG로 바꿔 복사한다', async () => {
    const blob = new Blob(['jpg'], { type: 'image/jpeg' });
    const png = new Blob(['png'], { type: 'image/png' });
    const convertImageToPng = vi.fn(async () => png);
    let written: Record<string, Blob | string | Promise<Blob | string>> | null = null;
    const result = await performAttachmentAction('copy', jpeg, {
      blob,
      convertImageToPng,
      writeClipboardData: async (data) => {
        written = data;
      },
    });
    expect(result.ok).toBe(true);
    expect(convertImageToPng).toHaveBeenCalledWith(blob);
    expect(await written!['image/png']).toBe(png);
  });

  it('복사 미지원 브라우저는 다운로드 폴백을 안내한다', async () => {
    const result = await performAttachmentAction('copy', photo, {
      blob: new Blob(['png'], { type: 'image/png' }),
      writeClipboardData: null,
    });
    expect(result.ok).toBe(false);
    expect(result.unsupported).toBe(true);
    expect(result.notice).toContain('다운로드');
  });

  it('클립보드 쓰기가 계속 실패하면 다운로드 안내를 준다', async () => {
    const writeClipboardData = vi.fn(async () => {
      throw new Error('denied');
    });
    const result = await performAttachmentAction('copy', photo, {
      blob: new Blob(['png'], { type: 'image/png' }),
      writeClipboardData,
    });
    expect(result.ok).toBe(false);
    expect(result.notice).toContain('다운로드');
    // Promise 값 → 완성된 blob으로 한 번 더 시도한다.
    expect(writeClipboardData).toHaveBeenCalledTimes(2);
  });

  it('txt 복사는 파일 내용을 텍스트로 쓴다', async () => {
    let written: Record<string, Blob | string | Promise<Blob | string>> | null = null;
    const result = await performAttachmentAction('copy', txt, {
      blob: new Blob(['안녕 메모'], { type: 'text/plain' }),
      writeClipboardData: async (data) => {
        written = data;
      },
    });
    expect(result).toEqual({ ok: true, notice: '파일 내용을 복사했어요.' });
    expect(written!['text/plain']).toBe('안녕 메모');
  });

  it('PDF는 복사를 시도하지 않는다', async () => {
    const writeClipboardData = vi.fn(async () => undefined);
    const result = await performAttachmentAction('copy', pdf, {
      blob: new Blob(['pdf'], { type: 'application/pdf' }),
      writeClipboardData,
    });
    expect(result.ok).toBe(false);
    expect(result.unsupported).toBe(true);
    expect(writeClipboardData).not.toHaveBeenCalled();
  });

  it('공유는 파일명·형식을 유지한 File로 넘긴다', async () => {
    let shared: File[] = [];
    const result = await performAttachmentAction('share', photo, {
      blob: new Blob(['png'], { type: 'image/png' }),
      shareFiles: async (files) => {
        shared = files;
        return 'shared';
      },
    });
    expect(result.ok).toBe(true);
    expect(shared).toHaveLength(1);
    expect(shared[0].name).toBe('점심 사진.png');
    expect(shared[0].type).toBe('image/png');
  });

  it('공유 미지원이면 복사/다운로드 폴백을 안내한다', async () => {
    const photoResult = await performAttachmentAction('share', photo, {
      blob: new Blob(['png'], { type: 'image/png' }),
      shareFiles: null,
    });
    expect(photoResult.unsupported).toBe(true);
    expect(photoResult.notice).toContain('복사하거나 다운로드');

    const pdfResult = await performAttachmentAction('share', pdf, {
      blob: new Blob(['pdf'], { type: 'application/pdf' }),
      shareFiles: async () => 'unsupported',
    });
    expect(pdfResult.unsupported).toBe(true);
    expect(pdfResult.notice).toContain('다운로드해 주세요');
    expect(pdfResult.notice).not.toContain('복사');
  });

  it('공유 취소는 안내 없이 cancelled로 끝난다', async () => {
    const result = await performAttachmentAction('share', video, {
      blob: new Blob(['mp4'], { type: 'video/mp4' }),
      shareFiles: async () => 'cancelled',
    });
    expect(result).toEqual({ ok: false, cancelled: true });
  });

  it('공유 실패는 폴백 안내를 준다', async () => {
    const result = await performAttachmentAction('share', video, {
      blob: new Blob(['mp4'], { type: 'video/mp4' }),
      shareFiles: async () => {
        throw new Error('share failed');
      },
    });
    expect(result.ok).toBe(false);
    expect(result.notice).toContain('공유가 안 됐어요');
    expect(result.notice).toContain('다운로드');
  });
});
