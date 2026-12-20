// 소셜 로그인 공식 버튼 형태: 카카오 노란(#FEE500) 버튼+검은 심볼/문구
// '카카오 로그인', 구글 흰 버튼+테두리(#747775)+G 로고/'Google 계정으로
// 로그인'. 이모지는 쓰지 않고 브랜드 로고 SVG만 쓴다.
import type { AuthProvider } from '../application/api';
import { LineIcon } from './LineIcon';

export function KakaoIcon({ size = 24 }: { size?: number } = {}) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path
        fill="#191919"
        d="M12 3.5c5 0 9 3.1 9 7s-4 7-9 7c-.8 0-1.6-.1-2.3-.3L5.2 20c-.4.3-1 0-.9-.5l.6-3.1C3.2 15 3 12.8 3 10.5c0-3.9 4-7 9-7Z"
      />
    </svg>
  );
}

export function GoogleIcon({ size = 22 }: { size?: number } = {}) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden="true">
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
      <button
        type="button"
        className="social-brand-btn social-brand-kakao"
        aria-label={kakaoReady ? '카카오 로그인' : '카카오 로그인 (준비 중)'}
        disabled={!kakaoReady}
        onClick={() => props.onSocialLogin('kakao')}
      >
        <KakaoIcon size={20} />
        <span>카카오 로그인</span>
      </button>
      <button
        type="button"
        className="social-brand-btn social-brand-google"
        aria-label={googleReady ? 'Google 계정으로 로그인' : 'Google 계정으로 로그인 (준비 중)'}
        disabled={!googleReady}
        onClick={() => props.onSocialLogin('google')}
      >
        <GoogleIcon size={20} />
        <span>Google 계정으로 로그인</span>
      </button>
      {props.onEmailLogin && (
        <button type="button" className="social-email-link" onClick={props.onEmailLogin}>
          이메일로 로그인
        </button>
      )}
    </div>
  );
}

export const AUTH_PROVIDER_LABEL: Record<AuthProvider, string> = {
  kakao: '카카오로 로그인',
  google: 'Google로 로그인',
  email: '이메일로 로그인',
};

/** 로그인 상태 표시: 브랜드 원형 아이콘 + '○○로 로그인'. 미상이면 null. */
export function AuthProviderBadge(props: {
  provider: AuthProvider | null | undefined;
}) {
  const provider = props.provider;
  if (!provider || !(provider in AUTH_PROVIDER_LABEL)) return null;
  return (
    <span className="auth-provider-badge">
      <span
        className={`auth-provider-circle auth-provider-${provider}`}
        aria-hidden="true"
      >
        {provider === 'kakao' ? (
          <KakaoIcon size={13} />
        ) : provider === 'google' ? (
          <GoogleIcon size={13} />
        ) : (
          <LineIcon name="mail" size={13} />
        )}
      </span>
      {AUTH_PROVIDER_LABEL[provider]}
    </span>
  );
}
