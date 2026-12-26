// 첫 사용자 초대 문구. 받은 사람이 앱이 없을 수 있으므로
// 다운로드 주소를 반드시 포함한다(코드만 보내면 가입할 곳을 모른다).
// 그룹코드는 고정·만료 없음이라 문구에 만료를 적지 않는다.

export const DOWNLOAD_URL = 'https://morakmorak.pages.dev/download';

export function inviteShareText(groupName: string, code: string): string {
  return (
    `UnM에서 함께 앉아요! '${groupName}' 그룹코드: ${code}\n` +
    `앱 받기: ${DOWNLOAD_URL} (Android·Windows·Mac·웹)\n` +
    '로그인한 뒤 그룹 화면의 "그룹코드로 가입하기"에 이 코드를 입력해 주세요. ' +
    '가입하면 화면 가장자리에서 캐릭터로 채팅하고 응원할 수 있어요.'
  );
}
