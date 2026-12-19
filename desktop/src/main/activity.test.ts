import { describe, expect, it } from 'vitest';
import {
  ActivityConfirmer,
  activityLabel,
  classifyProcess,
  displayNameForProcess,
} from './activity';

describe('classifyProcess', () => {
  it('카카오톡 등 알려진 앱은 정식 이름으로 보여준다', () => {
    expect(classifyProcess('KakaoTalk')).toEqual({
      kind: 'app',
      appName: '카카오톡',
      label: '카카오톡 하는 중',
    });
    expect(classifyProcess('chrome.exe')).toEqual({
      kind: 'app',
      appName: 'Chrome',
      label: 'Chrome 하는 중',
    });
    expect(classifyProcess('Code')).toMatchObject({ label: 'VS Code 하는 중' });
    expect(classifyProcess('Discord')).toMatchObject({ label: 'Discord 하는 중' });
    expect(classifyProcess('hwp')).toMatchObject({ label: '한글 하는 중' });
  });

  it('예전 민감 목록 앱도 공유를 켜면 그대로 보여준다', () => {
    expect(classifyProcess('Telegram')).toMatchObject({ label: 'Telegram 하는 중' });
    expect(classifyProcess('1Password')).toMatchObject({ label: '1Password 하는 중' });
    expect(classifyProcess('Outlook')).toMatchObject({ label: 'Outlook 하는 중' });
  });

  it('모르는 앱은 프로세스 이름을 정리해서 그대로 보여준다', () => {
    expect(classifyProcess('SomeRandomApp')).toMatchObject({
      label: 'Some Random App 하는 중',
    });
    expect(classifyProcess('my_cool_tool64.exe')).toMatchObject({
      label: 'my cool tool 하는 중',
    });
    expect(classifyProcess('FooBar-x64')).toMatchObject({ label: 'Foo Bar 하는 중' });
    expect(classifyProcess('그림일기')).toMatchObject({ label: '그림일기 하는 중' });
  });

  it('UnM 자신(구 이름 포함)·탐색기·시스템 셸은 제외한다', () => {
    for (const name of ['UnM', 'unm', '모락모락', 'morakmorak', 'electron', 'explorer', 'LockApp', 'dwm']) {
      expect(classifyProcess(name)).toEqual({ kind: 'none' });
    }
    expect(classifyProcess(null)).toEqual({ kind: 'none' });
    expect(classifyProcess('')).toEqual({ kind: 'none' });
    expect(classifyProcess('12345')).toEqual({ kind: 'none' });
  });

  it('긴 이름은 서버 상한(40자) 안에 들어오게 줄인다', () => {
    const c = classifyProcess('A'.repeat(80));
    expect(c.kind).toBe('app');
    if (c.kind === 'app') expect([...c.label].length).toBeLessThanOrEqual(40);
  });

  it('서버가 거부하는 문자는 빼서 동기화가 실패하지 않는다', () => {
    expect(displayNameForProcess('<script>App')).not.toContain('<');
  });
});

describe('ActivityConfirmer', () => {
  const chrome = classifyProcess('chrome');
  const kakao = classifyProcess('kakaotalk');
  const none = classifyProcess('explorer');

  it('첫 감지에서 바로 확정된다(60초 지연 없음)', () => {
    const c = new ActivityConfirmer();
    expect(c.observe(chrome, 0)).toEqual(chrome);
  });

  it('앱을 바꾸면 다음 감지에서 바로 바뀐다(5분 유지 없음)', () => {
    const c = new ActivityConfirmer();
    expect(c.observe(chrome, 0)).toEqual(chrome);
    expect(c.observe(kakao, 5_000)).toEqual(kakao);
  });

  it('제외 창에서는 잠깐 유지하다가 유예 뒤 지운다', () => {
    const c = new ActivityConfirmer();
    c.observe(chrome, 0);
    expect(c.observe(none, 5_000)).toEqual(chrome);
    expect(c.observe(none, 19_000)).toEqual(chrome);
    expect(c.observe(none, 20_000)).toBeNull();
  });

  it('유예 안에 앱으로 돌아오면 표시가 그대로 이어진다', () => {
    const c = new ActivityConfirmer();
    c.observe(chrome, 0);
    c.observe(none, 5_000);
    expect(c.observe(chrome, 10_000)).toEqual(chrome);
    // 다시 제외 창에 가도 유예는 처음부터 다시 센다
    expect(c.observe(none, 15_000)).toEqual(chrome);
    expect(c.observe(none, 29_000)).toEqual(chrome);
    expect(c.observe(none, 30_000)).toBeNull();
  });

  it('reset하면 표시가 사라진다(공유 끔)', () => {
    const c = new ActivityConfirmer();
    c.observe(kakao, 0);
    c.reset();
    expect(c.observe(none, 1_000)).toBeNull();
  });
});

describe('activityLabel', () => {
  const kakao = classifyProcess('kakaotalk');

  it('공유 OFF면 아무것도 표시하지 않는다', () => {
    expect(
      activityLabel(kakao, { sharing: false, manualStatus: '쉬는 중' }),
    ).toBeNull();
  });

  it('공유를 켜면 별도 허용 없이 앱 이름 그대로 보여준다', () => {
    expect(activityLabel(kakao, { sharing: true, manualStatus: null })).toBe(
      '카카오톡 하는 중',
    );
  });

  it('감지 결과가 없으면 수동 상태로 폴백한다', () => {
    expect(
      activityLabel(null, { sharing: true, manualStatus: '음악 듣는 중' }),
    ).toBe('음악 듣는 중');
  });
});
