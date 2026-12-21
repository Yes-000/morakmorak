import { describe, expect, it } from 'vitest';
import { MAX_BOOT_ATTEMPTS, decideBoot, parseBootMarker } from './bootGuard';

describe('bootGuard', () => {
  it('마커 파싱과 깨진 마커 처리', () => {
    expect(parseBootMarker('{"version":"0.14.28","appliedAt":1,"attempts":2}'))
      .toEqual({ version: '0.14.28', appliedAt: 1, attempts: 2 });
    expect(parseBootMarker('not json')).toBeNull();
    expect(parseBootMarker(null)).toBeNull();
  });

  it('attempts 상한에 닿으면 복원, 그 전에는 지켜본다', () => {
    const marker = { version: '0.14.28', appliedAt: 1, attempts: 0 };
    expect(decideBoot(marker, '0.14.28')).toBe('watch');
    expect(decideBoot({ ...marker, attempts: MAX_BOOT_ATTEMPTS }, '0.14.28')).toBe('restore');
    expect(decideBoot(null, '0.14.28')).toBe('none');
    // 복원 후(버전이 다름)에는 다시 복원하지 않는다
    expect(decideBoot({ ...marker, attempts: 99 }, '0.14.27')).toBe('none');
  });
});
