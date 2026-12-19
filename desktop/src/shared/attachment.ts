// 채팅 파일 첨부 검증 (전 플랫폼 공통 규칙).
// 사진(image/*)·영상(mp4/webm/mov)·PDF·txt만, 최대 2MB. 서버 업로드 전에도
// 같은 규칙으로 거른다. 데스크톱은 서버 채팅 수신이 없어 첨부는 로컬 표시가
// 기본이고, 서버 그룹이 선택돼 로그인한 경우에만 업로드+파일 이벤트를 보낸다.

export const ATTACHMENT_MAX_BYTES = 2 * 1024 * 1024;
// + 메뉴에서 사진·영상/파일을 나눠 고르므로 accept도 입력별로 분리한다.
export const ATTACHMENT_PHOTO_ACCEPT = 'image/*,video/*';
export const ATTACHMENT_FILE_ACCEPT = 'application/pdf,text/plain,.pdf,.txt';

/** 재생 가능한 영상 형식만 허용한다(avi/mkv 등은 브라우저 재생 불가). */
const VIDEO_MIME: Record<string, string> = {
  'video/mp4': 'video/mp4',
  'video/webm': 'video/webm',
  'video/quicktime': 'video/quicktime',
};
const VIDEO_EXTENSION_MIME: Record<string, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
};

export interface AttachmentCandidate {
  name: string;
  /** MIME 타입. 브라우저가 못 정하면 빈 문자열일 수 있다 */
  type: string;
  size: number;
}

export type AttachmentCheck =
  | { ok: true; kind: 'photo' | 'video' | 'pdf' | 'text'; mimeType: string }
  | { ok: false; message: string };

export function checkAttachment(file: AttachmentCandidate): AttachmentCheck {
  if (!file.name.trim()) return { ok: false, message: '파일 이름을 읽지 못했어요.' };
  if (file.size <= 0) return { ok: false, message: '빈 파일은 첨부할 수 없어요.' };
  if (file.size > ATTACHMENT_MAX_BYTES) {
    return { ok: false, message: '파일은 2MB까지만 첨부할 수 있어요.' };
  }
  const type = file.type.trim().toLowerCase().split(';')[0];
  const ext = file.name.includes('.')
    ? file.name.split('.').pop()!.trim().toLowerCase()
    : '';
  if (type.startsWith('image/')) return { ok: true, kind: 'photo', mimeType: type };
  // 영상: 선언 mime이 허용 목록에 있거나, mime이 비어 있고 확장자가 맞을 때만.
  // 다른 형식으로 선언된 파일이 영상 확장자만으로 통과하는 위장은 막는다.
  const videoMime = VIDEO_MIME[type] ?? (!type ? VIDEO_EXTENSION_MIME[ext] : undefined);
  if (videoMime) return { ok: true, kind: 'video', mimeType: videoMime };
  if (type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    return { ok: true, kind: 'pdf', mimeType: 'application/pdf' };
  }
  if (type === 'text/plain' || file.name.toLowerCase().endsWith('.txt')) {
    return { ok: true, kind: 'text', mimeType: 'text/plain' };
  }
  return { ok: false, message: '사진, 영상, PDF, txt 파일만 첨부할 수 있어요.' };
}

export function isImageMime(mimeType: string): boolean {
  return mimeType.startsWith('image/');
}

export function isVideoMime(mimeType: string): boolean {
  return mimeType.startsWith('video/');
}

/** 첨부 표시 방식: 사진 썸네일 / 영상 플레이어 / 파일 다운로드 칩. */
export type AttachmentPreviewKind = 'image' | 'video' | 'file';

export function attachmentPreviewKind(mimeType: string): AttachmentPreviewKind {
  if (isImageMime(mimeType)) return 'image';
  if (isVideoMime(mimeType)) return 'video';
  return 'file';
}

/** 기록·칩에 쓸 파일 크기 표기. */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${Math.round(bytes)}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(/\.0$/, '')}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')}MB`;
}
