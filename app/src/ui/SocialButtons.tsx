// 소셜 로그인 동그란 아이콘 버튼 (카카오 노란 원+말풍선, 구글 흰 원+G).
// 네모난 큰 버튼은 쓰지 않는다. 이메일은 작은 텍스트 링크로 둔다.
export function KakaoIcon() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <path
        fill="#191919"
        d="M12 3.5c5 0 9 3.1 9 7s-4 7-9 7c-.8 0-1.6-.1-2.3-.3L5.2 20c-.4.3-1 0-.9-.5l.6-3.1C3.2 15 3 12.8 3 10.5c0-3.9 4-7 9-7Z"
      />
    </svg>
  );
}

export function GoogleIcon() {
  return (
    <svg viewBox="0 0 48 48" width="22" height="22" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.7-.4-3.9Z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7Z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44Z" />
      <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.7-.4-3.9Z" />
    </svg>
  );
}

export function SocialLoginButtons(props: {
  onSocialLogin: (provider: 'kakao' | 'google') => void;
  /** 준비 안 된 제공자는 비활성화(계정 탭 providers 응답 기준). */
  kakaoReady?: boolean;
  googleReady?: boolean;
  onEmailLogin?: () => void;
}) {
  const kakaoReady = props.kakaoReady ?? true;
  const googleReady = props.googleReady ?? true;
  return (
    <div className="social-login">
      <div className="social-login-row">
        <span className="social-login-item">
          <button
            type="button"
            className="social-circle social-kakao"
            aria-label={kakaoReady ? '카카오로 로그인' : '카카오로 로그인 (준비 중)'}
            title={kakaoReady ? '카카오로 로그인' : '준비 중'}
            disabled={!kakaoReady}
            onClick={() => props.onSocialLogin('kakao')}
          >
            <KakaoIcon />
          </button>
          <span className="social-login-caption">카카오</span>
        </span>
        <span className="social-login-item">
          <button
            type="button"
            className="social-circle social-google"
            aria-label={googleReady ? '구글로 로그인' : '구글로 로그인 (준비 중)'}
            title={googleReady ? '구글로 로그인' : '준비 중'}
            disabled={!googleReady}
            onClick={() => props.onSocialLogin('google')}
          >
            <GoogleIcon />
          </button>
          <span className="social-login-caption">구글</span>
        </span>
      </div>
      {props.onEmailLogin && (
        <button type="button" className="social-email-link" onClick={props.onEmailLogin}>
          이메일로 로그인
        </button>
      )}
    </div>
  );
}
