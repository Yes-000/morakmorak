import { describe, expect, it } from 'vitest';
import {
  decideUpdate,
  loadDismissedNoticeId,
  saveDismissedNoticeId,
  shouldShowNotice,
} from './appConfig';

describe('decideUpdate (최소 버전 강제 기준)', () => {
  it('minVersionCode 미만이면 forced, 같으면 아님', () => {
    const cfg = { minVersionCode: 58, latestVersionCode: 58, latestVersionKnown: true };
    expect(decideUpdate(57, cfg)).toBe('forced');
    expect(decideUpdate(58, cfg)).toBe('none');
  });
  it('최신보다 낮지만 최소 이상이면 recommended', () => {
    expect(
      decideUpdate(58, { minVersionCode: 50, latestVersionCode: 60, latestVersionKnown: true }),
    ).toBe('recommended');
  });
  it('latestVersionKnown=false면 권장 안내를 띄우지 않는다', () => {
    expect(
      decideUpdate(58, { minVersionCode: 0, latestVersionCode: 0, latestVersionKnown: false }),
    ).toBe('none');
  });
  it('웹(null)·알 수 없는 버전은 강제 대상이 아니다', () => {
    const cfg = { minVersionCode: 999, latestVersionCode: 999, latestVersionKnown: true };
    expect(decideUpdate(null, cfg)).toBe('none');
    expect(decideUpdate(0, cfg)).toBe('none');
  });
});

describe('공지 표시/닫기', () => {
  const notice = { id: 3, title: '점검', body: '오늘 밤' };
  it('닫은 공지는 다시 띄우지 않고, 새 공지는 띄운다', () => {
    expect(shouldShowNotice({ notice }, 3)).toBe(false);
    expect(shouldShowNotice({ notice }, 2)).toBe(true);
    expect(shouldShowNotice({ notice }, null)).toBe(true);
  });
  it('점검 모드에서는 닫았어도 다시 보이고, 공지 없어도 점검은 보인다', () => {
    expect(shouldShowNotice({ notice, maintenance: true }, 3)).toBe(true);
    expect(shouldShowNotice({ notice: null, maintenance: true }, null)).toBe(true);
    expect(shouldShowNotice({ notice: null }, null)).toBe(false);
  });
  it('닫은 공지 id 저장/복원, 깨진 값은 null', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    saveDismissedNoticeId(storage, 7);
    expect(loadDismissedNoticeId(storage)).toBe(7);
    store.set('unm:dismissed-notice-id', '깨짐');
    expect(loadDismissedNoticeId(storage)).toBeNull();
  });
});
