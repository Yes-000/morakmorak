// localStorage 저장 안전장치. 용량 초과(QuotaExceededError) 등으로
// setItem이 throw해도 화면이 죽지 않게 하고, 사진 같은 큰 항목을 뺀
// 축소본으로 재시도할 수 있게 한다(웹 saveChat과 같은 방식).

export interface StorageLike {
  setItem(key: string, value: string): void;
}

/**
 * values를 순서대로 저장 시도한다. 첫 성공에서 true, 전부 실패하면
 * false를 돌려주고 예외를 밖으로 던지지 않는다.
 */
export function saveWithFallbacks(
  storage: StorageLike,
  key: string,
  values: readonly string[],
): boolean {
  for (const value of values) {
    try {
      storage.setItem(key, value);
      return true;
    } catch {
      // 다음 축소본으로 재시도한다.
    }
  }
  return false;
}
