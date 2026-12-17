// 링크 기반 비동기 전달 도우미. 서버가 없어 초대·봉인 카드는
// URL 해시 페이로드로 전달한다. 해시는 서버로 전송되지 않는다.

export function buildLink(hash: string): string {
  return `${window.location.origin}${window.location.pathname}#${hash}`;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
