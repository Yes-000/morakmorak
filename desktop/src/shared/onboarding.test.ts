import { describe, expect, it } from 'vitest';
import { ONBOARDING_COPY, nextOnboardingStep, shouldShowOnboarding } from './onboarding';

describe('온보딩 1단계(캐릭터 메신저 기본)', () => {
  it('캐릭터 → 완료 순서로 진행한다(모드 선택 단계 없음)', () => {
    expect(nextOnboardingStep('character')).toBe('done');
    expect(nextOnboardingStep('done')).toBe('done');
  });

  it('완료한 사용자에게는 다시 띄우지 않는다', () => {
    expect(shouldShowOnboarding(true, false)).toBe(false);
    expect(shouldShowOnboarding(false, false)).toBe(true);
    expect(shouldShowOnboarding(true, true)).toBe(true);
  });

  it('소개 문구는 메신저 중심이고 감연은 선택 기능으로만 안내한다', () => {
    expect(ONBOARDING_COPY.characterTitle).toContain('내 캐릭터');
    expect(
      ONBOARDING_COPY.characterBody.startsWith(
        'UnM은 화면 가장자리에 상주하는 캐릭터 메신저예요',
      ),
    ).toBe(true);
    expect(ONBOARDING_COPY.characterBody).not.toContain('+1');
    expect(ONBOARDING_COPY.campaignHint).toContain('기본으로 꺼져 있어요');
    expect(ONBOARDING_COPY.campaignHint).toContain('켰을 때만');
  });

  it('캠페인 안내용 19세 이상·의료 대체 아님 고지가 있다', () => {
    expect(ONBOARDING_COPY.notice).toContain('19세 이상');
    expect(ONBOARDING_COPY.notice).toContain('의료');
  });
});
