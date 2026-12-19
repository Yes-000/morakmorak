// 데스크톱 기록 첨부 탭 메뉴(카카오톡식): 사진 클릭=크게 보기+하단 메뉴바
// (다운로드·복사·공유), 영상 캡션 다운로드·공유, 파일 칩 클릭=메뉴 먼저.
// 공유는 Web Share API, 안 되면 클립보드 복사 폴백.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { ChatHistoryRows } from './ChatHistoryList';
import {
  AttachmentActionMenu,
  AttachmentLightbox,
  copyAttachmentBlob,
  shareAttachmentBlob,
  type AttachmentNavigator,
} from './AttachmentPreview';
import type { ChatEntry } from '../shared/chat';

const base = { fromId: 'me', fromName: '나', at: Date.now() };
const photoEntry: ChatEntry = {
  ...base,
  id: 'e-photo',
  kind: 'file',
  text: '',
  photo: 'data:image/jpeg;base64,AAAA',
  file: { name: '점심 사진.png', size: 1536 * 1024, mimeType: 'image/png', attachmentId: 'att-1' },
};
const videoEntry: ChatEntry = {
  ...base,
  id: 'e-video',
  kind: 'file',
  text: '',
  file: { name: '산책.mp4', size: 1024 * 1024, mimeType: 'video/mp4', attachmentId: 'att-2' },
};
const pdfEntry: ChatEntry = {
  ...base,
  id: 'e-pdf',
  kind: 'file',
  text: '',
  file: { name: '문서.pdf', size: 2048, mimeType: 'application/pdf', attachmentId: 'att-3' },
};

describe('데스크톱 첨부 미리보기', () => {
  it('사진은 썸네일 버튼만 보여주고 메뉴 버튼을 붙이지 않는다', () => {
    const html = renderToString(
      <ChatHistoryRows history={[photoEntry]} onDownloadFile={() => undefined} />,
    );
    expect(html).toContain('history-thumb');
    expect(html).toContain('점심 사진.png 크게 보기');
    expect(html).not.toContain('history-file');
    expect(html).not.toContain('다운로드');
    expect(html).not.toContain('공유');
  });

  it('사진 라이트박스는 하단 메뉴바에 다운로드·복사·공유 선 아이콘을 보여준다', () => {
    const html = renderToString(
      <AttachmentLightbox
        name="점심 사진.png"
        sizeLabel="1.5MB"
        url="blob:mock-photo"
        onClose={() => undefined}
        onDownload={() => undefined}
        onCopy={() => undefined}
        onShare={() => undefined}
      />,
    );
    expect(html).toContain('attach-lightbox');
    expect(html).toContain('src="blob:mock-photo"');
    expect(html).toContain('attach-lightbox-actions');
    expect(html).toContain('크게 보기 닫기');
    expect(html).toContain('다운로드');
    expect(html).toContain('복사');
    expect(html).toContain('공유');
    expect(html).toContain('data-icon="download"');
    expect(html).toContain('data-icon="copy"');
    expect(html).toContain('data-icon="share"');
  });

  it('영상은 인라인 플레이어와 캡션 다운로드·공유를 보여준다', () => {
    const html = renderToString(
      <ChatHistoryRows
        history={[videoEntry]}
        localFileUrls={{ 'e-video': 'blob:mock-video' }}
        onDownloadFile={() => undefined}
      />,
    );
    expect(html).toContain('<video');
    expect(html).toContain('controls=""');
    expect(html).toContain('src="blob:mock-video"');
    expect(html).toContain('산책.mp4');
    expect(html).toContain('산책.mp4 다운로드');
    expect(html).toContain('산책.mp4 공유');
    expect(html).toContain('data-icon="share"');
    expect(html).not.toContain('history-file-name');
  });

  it('본문이 없는 영상은 칩으로 폴백하고 클릭 전에는 메뉴가 닫혀 있다', () => {
    // 테스트 환경은 비로그인이라 blob을 받을 수 없어 칩으로 떨어진다.
    const html = renderToString(
      <ChatHistoryRows history={[videoEntry]} onDownloadFile={() => undefined} />,
    );
    expect(html).toContain('history-file-name');
    expect(html).toContain('산책.mp4');
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('history-file-menu');
    expect(html).not.toContain('role="menu"');
  });

  it('PDF 칩은 바로 받지 않고 다운로드·공유 메뉴를 먼저 연다', () => {
    const html = renderToString(
      <ChatHistoryRows history={[pdfEntry]} onDownloadFile={() => undefined} />,
    );
    expect(html).toContain('history-file-name');
    expect(html).toContain('문서.pdf');
    expect(html).toContain('문서.pdf 다운로드·공유 메뉴');
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).not.toContain('history-file-menu');
    expect(html).not.toContain('<video');
  });

  it('파일 메뉴는 다운로드·공유 항목을 선 아이콘과 함께 보여준다', () => {
    const html = renderToString(
      <AttachmentActionMenu
        name="문서.pdf"
        onDownload={() => undefined}
        onShare={() => undefined}
      />,
    );
    expect(html).toContain('history-file-menu');
    expect(html).toContain('role="menu"');
    expect(html).toContain('문서.pdf 다운로드');
    expect(html).toContain('문서.pdf 공유');
    expect(html).toContain('data-icon="download"');
    expect(html).toContain('data-icon="share"');
  });
});

describe('첨부 복사·공유', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubClipboardItem() {
    const items: { data: Record<string, Blob> }[] = [];
    class FakeClipboardItem {
      data: Record<string, Blob>;
      constructor(data: Record<string, Blob>) {
        this.data = data;
        items.push(this);
      }
    }
    vi.stubGlobal('ClipboardItem', FakeClipboardItem);
    return items;
  }

  it('이미지 복사는 클립보드에 이미지 blob을 쓴다', async () => {
    const items = stubClipboardItem();
    const write = vi.fn(async () => undefined);
    const nav: AttachmentNavigator = { clipboard: { write } };
    const blob = new Blob(['png-bytes'], { type: 'image/png' });
    await expect(copyAttachmentBlob(blob, nav)).resolves.toBe(true);
    expect(write).toHaveBeenCalledTimes(1);
    expect(Object.keys(items[0].data)).toEqual(['image/png']);
    expect(items[0].data['image/png']).toBe(blob);
  });

  it('Web Share 파일 공유가 되면 공유 시트로 넘긴다', async () => {
    const share = vi.fn(async (_data: ShareData) => undefined);
    const write = vi.fn(async () => undefined);
    const nav: AttachmentNavigator = {
      share,
      canShare: () => true,
      clipboard: { write },
    };
    const blob = new Blob(['png-bytes'], { type: 'image/png' });
    await expect(shareAttachmentBlob(blob, '점심 사진.png', nav)).resolves.toBe('shared');
    expect(share).toHaveBeenCalledTimes(1);
    const shared = share.mock.calls[0][0];
    expect(shared.files?.[0].name).toBe('점심 사진.png');
    expect(shared.files?.[0].type).toBe('image/png');
    expect(write).not.toHaveBeenCalled();
  });

  it('Web Share를 못 쓰면 클립보드 복사로 폴백한다', async () => {
    const items = stubClipboardItem();
    const write = vi.fn(async () => undefined);
    const nav: AttachmentNavigator = {
      share: vi.fn(async () => undefined),
      canShare: () => false,
      clipboard: { write },
    };
    const blob = new Blob(['png-bytes'], { type: 'image/png' });
    await expect(shareAttachmentBlob(blob, '점심 사진.png', nav)).resolves.toBe('copied');
    expect(nav.share).not.toHaveBeenCalled();
    expect(write).toHaveBeenCalledTimes(1);
    expect(Object.keys(items[0].data)).toEqual(['image/png']);
  });

  it('공유 시트를 취소하면 복사 폴백을 하지 않는다', async () => {
    const write = vi.fn(async () => undefined);
    const abort = new Error('cancelled');
    abort.name = 'AbortError';
    const nav: AttachmentNavigator = {
      share: vi.fn(async () => {
        throw abort;
      }),
      canShare: () => true,
      clipboard: { write },
    };
    const blob = new Blob(['png-bytes'], { type: 'image/png' });
    await expect(shareAttachmentBlob(blob, '점심 사진.png', nav)).resolves.toBe('cancelled');
    expect(write).not.toHaveBeenCalled();
  });
});
