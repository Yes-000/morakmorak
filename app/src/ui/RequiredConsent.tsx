// 가입 필수 동의 체크(이용약관·개인정보처리방침). 선택 동의(통계/공유)와
// 분리해, 두 항목을 모두 체크해야 신규 가입(이메일/소셜)을 진행할 수 있다.
// 기존 계정 로그인에는 동의 기록을 새로 만들지 않는다.
export function RequiredConsent(props: {
  termsAgreed: boolean;
  privacyAgreed: boolean;
  onTermsChange: (agreed: boolean) => void;
  onPrivacyChange: (agreed: boolean) => void;
}) {
  return (
    <div className="required-consent">
      <p className="hint block">
        신규 가입 시 필수 동의예요. 이미 계정이 있으면 로그인에 동의 기록을
        새로 만들지 않아요.
      </p>
      <label className="share-toggle">
        <input
          type="checkbox"
          checked={props.termsAgreed}
          onChange={(e) => props.onTermsChange(e.target.checked)}
        />
        <span>
          (필수) <a href="/terms.html" target="_blank" rel="noreferrer">이용약관</a>에
          동의합니다
        </span>
      </label>
      <label className="share-toggle">
        <input
          type="checkbox"
          checked={props.privacyAgreed}
          onChange={(e) => props.onPrivacyChange(e.target.checked)}
        />
        <span>
          (필수){' '}
          <a href="/privacy.html" target="_blank" rel="noreferrer">개인정보처리방침</a>에
          동의합니다
        </span>
      </label>
    </div>
  );
}
