// 첫 실행 온보딩 단계 (MASTER_PLAN §3.7, §5.2 발견 3단계).
// 1) 첫 한 칸 제안 2) 캐릭터 호버 리허설 3) 활동 공유 기본 OFF 안내.
// 모든 단계는 건너뛸 수 있고, 완료 상태는 로컬에 저장해 다시 띄우지 않는다.

export type OnboardingStep = 'cell' | 'hover' | 'sharing' | 'done';

export const ONBOARDING_STEPS: OnboardingStep[] = ['cell', 'hover', 'sharing', 'done'];

export function nextOnboardingStep(step: OnboardingStep): OnboardingStep {
  const idx = ONBOARDING_STEPS.indexOf(step);
  return ONBOARDING_STEPS[Math.min(idx + 1, ONBOARDING_STEPS.length - 1)];
}

/** 온보딩을 보여줄지: 완료한 적 없고, 강제 표시(스크린샷/개발용)가 아닐 때만 첫 실행으로 본다. */
export function shouldShowOnboarding(onboarded: boolean, force: boolean): boolean {
  return force || !onboarded;
}

export const ONBOARDING_COPY = {
  cellTitle: '오늘 지킬 건 한 칸이면 돼요',
  cellBody: '전부 끊는 게 아니라, 한 칸만 미뤄보는 연습이에요. 마음에 드는 한 칸을 골라주세요. 나중에 언제든 바꿀 수 있어요.',
  hoverTitle: '캐릭터에 마우스를 올려보세요',
  hoverBody:
    '허락한 친구의 활동은 캐릭터에 마우스를 올렸을 때만 잠깐 보여요. 평소에는 아무것도 떠 있지 않아요. 아래 샘플 캐릭터로 한 번 해보세요.',
  hoverSample: '음악 듣는 중 (샘플)',
  sharingTitle: '내 활동은 기본으로 꺼져 있어요',
  sharingBody:
    '활동 공유는 기본 OFF예요. 켜기 전에는 아무것도 감지하지 않고, 켜도 프로세스 이름만 읽어 카테고리로 바꿉니다. 창 제목은 읽지 않고, 활동 기록은 저장하지 않아요. 개수도 기본 비공개예요.',
} as const;
