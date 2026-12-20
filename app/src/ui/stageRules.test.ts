import { describe, expect, it } from 'vitest';
import {
  ATTACHMENT_FILE_ACCEPT,
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_PHOTO_ACCEPT,
  attachmentPreviewKind,
  axisBoundsPct,
  ballFlight,
  ballPointAt,
  formatFileSize,
  laneBoundsPx,
  plateSide,
  snapClamp,
  tapDecision,
  validateAttachment,
  validateNickname,
} from './stageRules';

describe('탭 판정 (커지기는 내 캐릭터 더블탭만)', () => {
  it('내 캐릭터 첫 탭은 패널 판정 대기, 두 번째 탭은 커지기', () => {
    expect(tapDecision({ index: 0, pendingIndex: null })).toBe('arm-me');
    expect(tapDecision({ index: 0, pendingIndex: 0 })).toBe('grow-me');
    // 상대 탭이 대기 중이어도 내 첫 탭은 패널 대기다.
    expect(tapDecision({ index: 0, pendingIndex: 2 })).toBe('arm-me');
  });

  it('상대 첫 탭은 공 대기, 두 번째 탭은 무시(커지기·공 중복 없음)', () => {
    expect(tapDecision({ index: 2, pendingIndex: null })).toBe('arm-ball');
    expect(tapDecision({ index: 2, pendingIndex: 2 })).toBe('ignore');
    expect(tapDecision({ index: 3, pendingIndex: 2 })).toBe('arm-ball');
  });
});

describe('닉네임 검증', () => {
  it('1~20자를 허용하고 앞뒤 공백을 다듬는다', () => {
    expect(validateNickname('  은상  ')).toEqual({ ok: true, value: '은상' });
    expect(validateNickname('가'.repeat(20)).ok).toBe(true);
    expect(validateNickname('a').ok).toBe(true);
  });

  it('빈 값·21자·금칙어·제어문자를 막는다', () => {
    expect(validateNickname('   ').ok).toBe(false);
    expect(validateNickname('가'.repeat(21)).ok).toBe(false);
    expect(validateNickname('관리자').ok).toBe(false);
    expect(validateNickname('Admin01').ok).toBe(false);
    expect(validateNickname('<b>이름</b>').ok).toBe(false);
    expect(validateNickname('이름\n줄바꿈').ok).toBe(false);
  });
});

describe('첨부 accept 분리 (+ 메뉴 사진·영상/파일)', () => {
  it('사진·영상 입력은 image/*,video/*, 파일 입력은 PDF/txt만 받는다', () => {
    expect(ATTACHMENT_PHOTO_ACCEPT).toBe('image/*,video/*');
    expect(ATTACHMENT_FILE_ACCEPT).toBe('application/pdf,text/plain,.pdf,.txt');
    expect(ATTACHMENT_FILE_ACCEPT).not.toContain('image');
    expect(ATTACHMENT_FILE_ACCEPT).not.toContain('video');
    expect(ATTACHMENT_PHOTO_ACCEPT).not.toContain('pdf');
  });
});

describe('첨부 파일 사전 검증', () => {
  it('사진·PDF·txt 2MB 이하를 허용한다', () => {
    expect(validateAttachment({ name: 'a.png', type: 'image/png', size: 100 })).toEqual({
      ok: true,
      mimeType: 'image/png',
    });
    expect(
      validateAttachment({ name: '문서.pdf', type: 'application/pdf', size: ATTACHMENT_MAX_BYTES })
        .ok,
    ).toBe(true);
    expect(validateAttachment({ name: '메모.txt', type: 'text/plain', size: 10 }).ok).toBe(true);
    // mime이 비어 있으면 확장자로 보정한다.
    expect(validateAttachment({ name: '사진.JPG', type: '', size: 10 })).toEqual({
      ok: true,
      mimeType: 'image/jpeg',
    });
  });

  it('영상(mp4/webm/mov) 2MB 이하를 허용하고 확장자로 보정한다', () => {
    expect(validateAttachment({ name: 'a.mp4', type: 'video/mp4', size: 100 })).toEqual({
      ok: true,
      mimeType: 'video/mp4',
    });
    expect(validateAttachment({ name: 'a.webm', type: 'video/webm', size: 100 }).ok).toBe(true);
    expect(validateAttachment({ name: 'a.mov', type: 'video/quicktime', size: 100 })).toEqual({
      ok: true,
      mimeType: 'video/quicktime',
    });
    expect(validateAttachment({ name: '클립.MP4', type: '', size: 10 })).toEqual({
      ok: true,
      mimeType: 'video/mp4',
    });
    expect(
      validateAttachment({ name: 'a.mp4', type: 'video/mp4', size: ATTACHMENT_MAX_BYTES }).ok,
    ).toBe(true);
  });

  it('재생 불가 영상·영상 위장·2MB 초과 영상을 막는다', () => {
    expect(validateAttachment({ name: 'a.avi', type: 'video/x-msvideo', size: 10 }).ok).toBe(false);
    expect(validateAttachment({ name: 'a.mkv', type: 'video/x-matroska', size: 10 }).ok).toBe(false);
    expect(validateAttachment({ name: 'a.mp4', type: 'application/zip', size: 10 }).ok).toBe(false);
    expect(
      validateAttachment({ name: 'a.mp4', type: 'video/mp4', size: ATTACHMENT_MAX_BYTES + 1 }).ok,
    ).toBe(false);
  });

  it('미리보기 종류 판정: 사진/영상/파일', () => {
    expect(attachmentPreviewKind('image/png')).toBe('image');
    expect(attachmentPreviewKind('video/mp4')).toBe('video');
    expect(attachmentPreviewKind('video/webm')).toBe('video');
    expect(attachmentPreviewKind('application/pdf')).toBe('file');
    expect(attachmentPreviewKind('text/plain')).toBe('file');
  });

  it('2MB 초과·허용 외 형식·위장 확장자를 막는다', () => {
    expect(
      validateAttachment({ name: 'a.png', type: 'image/png', size: ATTACHMENT_MAX_BYTES + 1 }).ok,
    ).toBe(false);
    expect(validateAttachment({ name: 'a.zip', type: 'application/zip', size: 10 }).ok).toBe(false);
    expect(validateAttachment({ name: 'a.png', type: 'application/x-msdownload', size: 10 }).ok).toBe(
      false,
    );
    expect(validateAttachment({ name: 'a.png', type: 'image/png', size: 0 }).ok).toBe(false);
  });

  it('파일 크기 표기', () => {
    expect(formatFileSize(512)).toBe('512B');
    expect(formatFileSize(2048)).toBe('2KB');
    expect(formatFileSize(1536 * 1024)).toBe('1.5MB');
  });
});

describe('무대 배치 (가장자리 밀착·자유 이동)', () => {
  it('축 범위는 몸통이 끝에 딱 붙는 지점까지다(보이지 않는 벽 없음)', () => {
    // 폭 400px, 캐릭터 56px: 중심 28px(7%)~372px(93%)
    expect(axisBoundsPct(400, 56).min).toBeCloseTo(7);
    expect(axisBoundsPct(400, 56).max).toBeCloseTo(93);
    expect(axisBoundsPct(0, 56)).toEqual({ min: 0, max: 100 });
  });

  it('레인 범위는 양쪽 가장자리에 딱 붙는 지점까지 전부 허용한다', () => {
    expect(laneBoundsPx(640, 52)).toEqual({ min: 0, max: 588 });
    expect(laneBoundsPx(40, 52)).toEqual({ min: 0, max: 0 });
  });

  it('끝 근처에 놓으면 끝에 딱 붙고, 그 외에는 자유롭다', () => {
    expect(snapClamp(8.5, 7, 93, 2.5)).toBe(7);
    expect(snapClamp(91, 7, 93, 2.5)).toBe(93);
    expect(snapClamp(50, 7, 93, 2.5)).toBe(50);
    expect(snapClamp(-20, 7, 93, 2.5)).toBe(7);
    expect(snapClamp(120, 7, 93, 2.5)).toBe(93);
  });
});

describe('이름표·말풍선 방향 (기본 위, 위쪽 가장자리면 아래)', () => {
  it('위 공간이 충분하면 위, 모자라면 아래로 뒤집는다', () => {
    expect(plateSide(200, 110)).toBe('above');
    expect(plateSide(40, 110)).toBe('below');
    expect(plateSide(0, 34)).toBe('below');
  });

  it('경계에서는 히스테리시스로 깜빡이지 않는다', () => {
    expect(plateSide(115, 110, 'below')).toBe('below');
    expect(plateSide(125, 110, 'below')).toBe('above');
  });
});

describe('눈덩이 궤적 (거리 비례 높이·시간·회전)', () => {
  it('멀수록 높고 오래 날고 더 돈다', () => {
    const near = ballFlight(60, 0);
    const far = ballFlight(320, 0);
    expect(far.durationMs).toBeGreaterThan(near.durationMs);
    expect(far.apexPx).toBeGreaterThan(near.apexPx);
    expect(Math.abs(far.spinDeg)).toBeGreaterThan(Math.abs(near.spinDeg));
    expect(ballFlight(-200, 0).spinDeg).toBeLessThan(0);
  });

  it('포물선: 시작·끝은 양쪽 캐릭터, 중간이 정점이다', () => {
    expect(ballPointAt(200, 40, 80, 0)).toEqual({ x: 0, y: 0 });
    expect(ballPointAt(200, 40, 80, 1)).toEqual({ x: 200, y: 40 });
    const mid = ballPointAt(200, 40, 80, 0.5);
    expect(mid.x).toBe(100);
    expect(mid.y).toBe(20 - 80);
  });
});
