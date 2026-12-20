// 첫 실행 온보딩 1단계: 내 캐릭터 종류·색 고르기.
// UnM의 기본은 화면 가장자리 캐릭터 메신저다. 감연 캠페인은
// 설정에서 켜는 선택 기능(기본 OFF)이라 온보딩에서 고르게 하지 않는다.
// 기존 사용자는 온보딩을 다시 거치지 않고, 다시 보기를 눌러도
// 캠페인 상태와 기록은 그대로 유지된다.

export type OnboardingStep = 'character' | 'done';

export const ONBOARDING_STEPS: OnboardingStep[] = ['character', 'done'];

export function nextOnboardingStep(step: OnboardingStep): OnboardingStep {
  const idx = ONBOARDING_STEPS.indexOf(step);
  return ONBOARDING_STEPS[Math.min(idx + 1, ONBOARDING_STEPS.length - 1)];
}

/** 온보딩을 보여줄지: 완료한 적 없고, 강제 표시(스크린샷/개발용)가 아닐 때만 첫 실행으로 본다. */
export function shouldShowOnboarding(onboarded: boolean, force: boolean): boolean {
  return force || !onboarded;
}

export const ONBOARDING_COPY = {
  characterTitle: '내 캐릭터를 골라요',
  characterBody:
    'UnM은 화면 가장자리에 상주하는 캐릭터 메신저예요. 작은 픽셀 캐릭터가 옆자리에 앉아 친구·주민과 짧은 한마디를 주고받고, 그룹으로 함께 모일 수 있어요. 종류와 색을 고르면 바로 시작하고, 설정에서 언제든 바꿀 수 있어요. 시작한 뒤 그룹을 만들어 그룹코드를 보내면 친구가 옆자리에 앉아요.',
  campaignHint:
    '감연 캠페인은 기본으로 꺼져 있어요. 필요하면 설정의 기록에서 켤 수 있고, 켰을 때만 +1/-1 기록과 요즘의 나가 나타나요.',
  notice:
    '19세 이상 전용이에요. 이 앱은 의료 행위를 대신하지 않아요. 의존이 심하면 금연상담(1544-9030) 같은 전문 도움을 받아보세요.',
} as const;
