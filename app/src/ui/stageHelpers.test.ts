// Stage에서 분리한 순수 헬퍼 회귀 테스트(분리 전 동작 그대로인지 확인).
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  axisCharPx,
  charHeightPx,
  charWidthPx,
  estimatePlateHalfWidth,
  impactStyle,
  laneCharPx,
  loadPanelPos,
  loadPins,
  savePanelPos,
  savePins,
  stagePointPx,
} from './stageHelpers';
import type { ActorDef } from './stageModel';

afterEach(() => {
  vi.unstubAllGlobals();
});

function fakeStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
  };
}

describe('캐릭터 치수', () => {
  it('정수 배율로 폭/높이를 구하고 최소 배율을 지킨다', () => {
    expect(charWidthPx(1)).toBe(56);
    expect(charHeightPx(1)).toBe(52);
    expect(charWidthPx(0.1)).toBe(28);
    expect(charHeightPx(0)).toBe(26);
  });

  it('좌/우 가장자리에서는 축·레인 치수가 바뀐다', () => {
    expect(axisCharPx(1, 'bottom')).toBe(56);
    expect(laneCharPx(1, 'bottom')).toBe(52);
    expect(axisCharPx(1, 'left')).toBe(52);
    expect(laneCharPx(1, 'right')).toBe(56);
  });
});

describe('이름표 절반 너비 추정', () => {
  const def = { name: '은상', statusEmoji: '' } as ActorDef;

  it('짧은 이름도 최소 44px, 긴 이름은 120px을 넘지 않는다', () => {
    expect(estimatePlateHalfWidth(def, false)).toBe(44);
    const long = { name: '가'.repeat(20), statusEmoji: '🌿' } as ActorDef;
    expect(estimatePlateHalfWidth(long, true)).toBe(120);
  });
});

describe('무대 좌표 변환', () => {
  it('가장자리마다 중심점 px가 다르다', () => {
    const pos = { x: 50, lane: 10 };
    expect(stagePointPx(pos, 'bottom', 400, 800, 1)).toEqual({
      x: 200,
      y: 800 - 10 - 52 * 0.55,
    });
    expect(stagePointPx(pos, 'top', 400, 800, 1)).toEqual({
      x: 200,
      y: 10 + 52 * 0.55,
    });
    expect(stagePointPx(pos, 'left', 400, 800, 1)).toEqual({
      x: 10 + 28,
      y: 400,
    });
    expect(stagePointPx(pos, 'right', 400, 800, 1)).toEqual({
      x: 400 - 10 - 28,
      y: 400,
    });
  });

  it('임팩트 위치는 가장자리 기준 속성으로 표현한다', () => {
    expect(impactStyle({ x: 30, lane: 5 }, 'bottom', 1)).toEqual({
      left: '30%',
      bottom: 5 + 52 * 0.45,
    });
    expect(impactStyle({ x: 30, lane: 5 }, 'right', 1)).toEqual({
      right: 5 + 28,
      top: '30%',
    });
  });
});

describe('로컬 저장', () => {
  it('고정 위치와 미니 패널 위치를 저장하고 다시 읽는다', () => {
    vi.stubGlobal('localStorage', fakeStorage());
    savePins({ me: { x: 42, lane: 3 } });
    expect(loadPins()).toEqual({ me: { x: 42, lane: 3 } });
    savePanelPos({ x: 12, y: 34 });
    expect(loadPanelPos()).toEqual({ x: 12, y: 34 });
  });

  it('저장값이 없거나 깨졌으면 기본값으로 돌아간다', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => '{broken',
      setItem: () => undefined,
    });
    expect(loadPins()).toEqual({});
    expect(loadPanelPos()).toBeNull();
  });
});
