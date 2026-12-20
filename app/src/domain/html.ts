// HTML 이스케이프. 화면은 React가 이스케이프하지만, 스냅샷·공유 텍스트
// 같은 비-React 경로에서도 같은 규칙을 쓰도록 도메인에 둔다.
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
