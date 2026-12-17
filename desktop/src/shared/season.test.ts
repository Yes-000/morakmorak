import { describe, expect, it } from 'vitest';
import { MAX_MARKS, seasonPattern, seasonStage, stitchMarks } from './season';
import { nextOnboardingStep, shouldShowOnboarding } from './onboarding';

describe('시즌 무늬 단계', () => {
  it('변화 지점 1·3·5·8·11·14땀에서 단계가 오른다', () => {
    expect(seasonStage(0)).toBe(0);
    expect(seasonStage(1)).toBe(1);
    expect(seasonStage(2)).toBe(1);
    expect(seasonStage(3)).toBe(2);
    expect(seasonStage(5)).toBe(3);
    expect(seasonStage(8)).toBe(4);
    expect(seasonStage(11)).toBe(5);
    expect(seasonStage(14)).toBe(6);
    expect(seasonStage(100)).toBe(6);
  });

  it('단계마다 테두리·실 색이 달라진다', () => {
    const colors = [0, 1, 3, 5, 8, 11, 14].map((n) => seasonPattern(n).borderColor);
    expect(new Set(colors).size).toBe(colors.length);
  });

  it('실 자국은 땀 수만큼 결정적으로 생기고 완성 후에는 유지된다', () => {
    expect(stitchMarks(0)).toHaveLength(0);
    expect(stitchMarks(5)).toHaveLength(5);
    expect(stitchMarks(5)).toEqual(stitchMarks(5));
    // 앞 자국은 뒤에 땀이 늘어도 같은 자리에 남는다
    expect(stitchMarks(6).slice(0, 5)).toEqual(stitchMarks(5));
    expect(stitchMarks(999)).toHaveLength(MAX_MARKS);
  });

  it('단계 라벨에 남은 수·마감 숫자가 없다', () => {
    for (const n of [0, 1, 3, 5, 8, 11, 14]) {
      expect(seasonPattern(n).label).not.toMatch(/\d/);
    }
  });
});

describe('온보딩 단계', () => {
  it('한 칸 제안 → 호버 리허설 → 공유 안내 → 완료 순서로 진행한다', () => {
    expect(nextOnboardingStep('cell')).toBe('hover');
    expect(nextOnboardingStep('hover')).toBe('sharing');
    expect(nextOnboardingStep('sharing')).toBe('done');
    expect(nextOnboardingStep('done')).toBe('done');
  });

  it('완료한 적 없을 때만 첫 실행으로 띄운다', () => {
    expect(shouldShowOnboarding(false, false)).toBe(true);
    expect(shouldShowOnboarding(true, false)).toBe(false);
    expect(shouldShowOnboarding(true, true)).toBe(true);
  });
});
