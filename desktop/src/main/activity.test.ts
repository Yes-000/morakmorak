import { describe, expect, it } from 'vitest';
import { ActivityConfirmer, activityLabel, classifyProcess } from './activity';

describe('classifyProcess', () => {
  it('허용 목록 앱은 카테고리와 라벨을 준다', () => {
    expect(classifyProcess('chrome.exe')).toEqual({
      kind: 'known',
      category: '브라우징 중',
      label: 'Chrome 하는 중',
    });
    expect(classifyProcess('Code')).toMatchObject({ kind: 'known', category: '코딩 중' });
  });

  it('민감 앱은 표시 없음으로 강등한다', () => {
    expect(classifyProcess('KakaoTalk')).toEqual({ kind: 'sensitive' });
    expect(classifyProcess('1Password')).toEqual({ kind: 'sensitive' });
  });

  it('미등록 앱과 감지 실패는 표시를 만들지 않는다', () => {
    expect(classifyProcess('some-random-app')).toEqual({ kind: 'unknown' });
    expect(classifyProcess(null)).toEqual({ kind: 'unknown' });
  });
});

describe('ActivityConfirmer', () => {
  const chrome = classifyProcess('chrome');
  const code = classifyProcess('code');
  const sensitive = classifyProcess('kakaotalk');

  it('60초 이상 지속돼야 확정된다', () => {
    const c = new ActivityConfirmer();
    expect(c.observe(chrome, 0)).toBeNull();
    expect(c.observe(chrome, 59_000)).toBeNull();
    expect(c.observe(chrome, 60_000)).toEqual(chrome);
  });

  it('잠깐 스친 앱은 보이지 않는다', () => {
    const c = new ActivityConfirmer();
    c.observe(chrome, 0);
    expect(c.observe(code, 10_000)).toBeNull();
    expect(c.observe(code, 69_000)).toBeNull();
    expect(c.observe(code, 70_000)).toEqual(code);
  });

  it('확정된 표시는 최소 5분 유지된다', () => {
    const c = new ActivityConfirmer();
    c.observe(chrome, 0);
    c.observe(chrome, 60_000);
    // 2분 뒤 다른 앱으로 바꿔도 기존 표시 유지
    expect(c.observe(code, 120_000)).toEqual(chrome);
    expect(c.observe(code, 300_000)).toEqual(chrome);
    // 유지 시간(확정 후 5분)이 지나고 후보도 60초를 넘기면 교체
    expect(c.observe(code, 360_000)).toEqual(code);
  });

  it('민감 카테고리 전이는 즉시 제거한다', () => {
    const c = new ActivityConfirmer();
    c.observe(chrome, 0);
    c.observe(chrome, 60_000);
    expect(c.observe(sensitive, 61_000)).toBeNull();
  });
});

describe('activityLabel', () => {
  const chrome = classifyProcess('chrome');

  it('공유 OFF면 아무것도 표시하지 않는다', () => {
    expect(
      activityLabel(chrome, { sharing: false, allowAppName: true, manualStatus: '쉬는 중' }),
    ).toBeNull();
  });

  it('기본은 카테고리, 앱 이름은 허용 시에만', () => {
    expect(
      activityLabel(chrome, { sharing: true, allowAppName: false, manualStatus: null }),
    ).toBe('브라우징 중');
    expect(
      activityLabel(chrome, { sharing: true, allowAppName: true, manualStatus: null }),
    ).toBe('Chrome 하는 중');
  });

  it('감지 결과가 없으면 수동 상태로 폴백한다', () => {
    expect(
      activityLabel(null, { sharing: true, allowAppName: false, manualStatus: '음악 듣는 중' }),
    ).toBe('음악 듣는 중');
  });
});
