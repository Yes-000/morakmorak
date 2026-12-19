import { describe, expect, it } from 'vitest';
import {
  AMBIENT_CHAT_INTERVAL_MS,
  AMBIENT_FIRST_CHAT_MS,
  BALL_FETCH_CHANCE,
  PLUS_QUIET_MS,
  RESIDENT_LIFE_ATTEMPT_MS,
  SIGNATURE_CHANCE,
  SIGNATURE_COOLDOWN_MS,
  SIGNATURE_TICK_MS,
  SIT_BESIDE_CHANCE_SCALE,
  defaultSettingsTab,
  paceEaseStep,
  residentAmbientPaused,
  settingsTabs,
} from './mainFeel';

describe('설정 카테고리 Sidey 순서 (SIDEY_IA)', () => {
  it('캠페인 온/오프와 무관하게 내 프로필/그룹/기록/일반/표시/화면 배치/소리/계정/정보 순서다', () => {
    for (const _campaign of [true, false]) {
      const tabs = settingsTabs();
      expect(tabs.map((t) => t.id)).toEqual([
        'profile', 'group', 'record', 'general', 'display',
        'layout', 'sound', 'account', 'info',
      ]);
      expect(tabs.map((t) => t.label)).toEqual([
        '내 프로필', '그룹', '기록', '일반', '표시',
        '화면 배치', '소리', '계정', '정보',
      ]);
    }
  });

  it('기본 카테고리는 감연 캠페인이 켜져 있을 때만 기록, 기본 메신저는 내 프로필이다', () => {
    expect(defaultSettingsTab(true)).toBe('record');
    expect(defaultSettingsTab(false)).toBe('profile');
  });

  it('명시 지정과 예전 탭 id는 새 카테고리로 이어진다', () => {
    expect(defaultSettingsTab(false, 'record')).toBe('record');
    expect(defaultSettingsTab(true, 'character')).toBe('profile');
    expect(defaultSettingsTab(true, 'history')).toBe('record');
    expect(defaultSettingsTab(true, 'friends')).toBe('group');
    expect(defaultSettingsTab(true, 'bubble')).toBe('display');
    expect(defaultSettingsTab(true, 'stage')).toBe('layout');
  });
});

describe('주민 자율 행동 빈도 하향 (PLAN_MAIN_FEEL F)', () => {
  it('자율 말풍선·고유행동 빈도가 이전 값보다 낮다', () => {
    // 이전: 말풍선 24~42초, 첫 말풍선 12~20초, 시그니처 판정 9초·확률 0.6·
    // 쿨다운 45~80초, 주민 생활 시도 50초, 공 주워 오기 0.35.
    expect(AMBIENT_CHAT_INTERVAL_MS[0]).toBeGreaterThan(42_000);
    expect(AMBIENT_FIRST_CHAT_MS[0]).toBeGreaterThan(20_000);
    expect(SIGNATURE_TICK_MS).toBeGreaterThan(9_000);
    expect(SIGNATURE_CHANCE).toBeLessThan(0.6);
    expect(SIGNATURE_COOLDOWN_MS[0]).toBeGreaterThan(80_000);
    expect(RESIDENT_LIFE_ATTEMPT_MS).toBeGreaterThan(50_000);
    expect(BALL_FETCH_CHANCE).toBeLessThan(0.35);
    expect(SIT_BESIDE_CHANCE_SCALE).toBeLessThan(1);
  });
});

describe('+1 직후 장면 비우기 (PLAN_MAIN_FEEL G)', () => {
  it('+1 직후 몇 초간 주민 자율 말풍선이 멈춘다', () => {
    const pressedAt = 10_000;
    const until = pressedAt + PLUS_QUIET_MS;
    expect(PLUS_QUIET_MS).toBeGreaterThanOrEqual(3_000);
    expect(residentAmbientPaused(pressedAt, until)).toBe(true);
    expect(residentAmbientPaused(until - 1, until)).toBe(true);
    expect(residentAmbientPaused(until, until)).toBe(false);
    expect(residentAmbientPaused(pressedAt, 0)).toBe(false);
  });

  it('페이스메이커 거리 이동은 약 1초에 걸쳐 또렷하게 좁혀진다', () => {
    // +1 한 번 = 한 너비(약 56px) 좁혀짐. 60fps로 1초 시뮬레이션.
    let dist = 56;
    const firstStep = paceEaseStep(dist, 1 / 60);
    for (let frame = 0; frame < 30; frame++) {
      const step = paceEaseStep(dist, 1 / 60);
      expect(step).toBeGreaterThan(0);
      expect(step).toBeLessThanOrEqual(dist);
      dist -= step;
    }
    // 0.5초 시점에는 아직 걷는 중이고(순간이동 아님), 1초 안에 붙는다.
    expect(dist).toBeGreaterThan(56 * 0.05);
    expect(dist).toBeLessThan(56 * 0.5);
    for (let frame = 0; frame < 30; frame++) dist -= paceEaseStep(dist, 1 / 60);
    expect(dist).toBeLessThan(56 * 0.1);
    expect(firstStep).toBeLessThan(56 * 0.2);
    // 출발이 도착보다 빠르다(지수 이징).
    expect(paceEaseStep(56, 1 / 60)).toBeGreaterThan(paceEaseStep(6, 1 / 60));
  });

  it('큰 거리 이동도 속도 상한을 넘지 않고, 0 거리에서는 멈춘다', () => {
    expect(paceEaseStep(400, 1 / 60)).toBeLessThanOrEqual(260 / 60 + 1e-9);
    expect(paceEaseStep(0, 1 / 60)).toBe(0);
    expect(paceEaseStep(56, 0)).toBe(0);
  });
});
