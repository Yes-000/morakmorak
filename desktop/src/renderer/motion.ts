// 움직임 줄이기 판정: 기기 설정(prefers-reduced-motion) 또는 앱 설정
// (문서 data-motion="reduce") 중 하나면 줄인다.
export function prefersReducedMotion(): boolean {
  return (
    document.documentElement.dataset.motion === 'reduce' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}
