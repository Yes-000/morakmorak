import { useState } from 'react';
import type { QuitMode } from '../domain/model';
import { Character, pixelColor } from './Character';
import { CHARACTER_COLORS, VARIANTS, type CharacterVariant } from './prefs';
import { SocialLoginButtons } from './SocialButtons';
import { RequiredConsent } from './RequiredConsent';
import { LineIcon } from './LineIcon';

// 첫 실행 온보딩 2단계. 기본은 친구·회사 동료·연인·가족 캐릭터
// 메신저다: 나 + 친구 캐릭터가 히어로 장면에서 주인공으로 서고,
// 감연 캠페인은 2단계에서 선택 기능으로만 소개한다(기본 꺼짐).
// 로그인은 강요하지 않되 첫 화면 하단에서 바로 닿게 둔다
// (카카오/구글은 OAuth로, 이메일은 계정 탭으로).
// 카드 1탭이 곧 완료다. 하루 개비·목표는 묻지 않는다.
export interface OnboardingResult {
  variant: CharacterVariant;
  cushionColor: string;
  mode: QuitMode;
}

export function Onboarding(props: {
  variant: CharacterVariant;
  cushionColor: string;
  swirl: boolean;
  /** 설정에서 다시 보는 경우: 닫기는 현재 설정을 유지하고 닫는다. */
  reviewing?: boolean;
  onComplete: (result: OnboardingResult) => void;
  onClose: () => void;
  /** 로그인 상태면 로그인/회원가입 진입점을 어디에도 남기지 않는다. */
  loggedIn?: boolean;
  onSocialLogin?: (provider: 'kakao' | 'google', consentAgreed: boolean) => void;
  onEmailLogin?: () => void;
}) {
  const [step, setStep] = useState(0);
  const [pendingMode, setPendingMode] = useState<QuitMode>('messenger');
  const [termsAgreed, setTermsAgreed] = useState(false);
  const [privacyAgreed, setPrivacyAgreed] = useState(false);
  const [consentHint, setConsentHint] = useState(false);
  const [variant, setVariant] = useState<CharacterVariant>(props.variant);
  const [color, setColor] = useState(props.cushionColor);

  return (
    <section className="screen onboarding">
      <header className="onboarding-brand">
        <span className="brand-mark" aria-hidden="true">
          <Character bare label="" size={30} bodyColor={color} variant={variant} swirl={false} />
        </span>
        <span className="brand-name">UnM</span>
        <span className="step-dots" aria-label={`${step + 1}단계 / 3단계`}>
          {[0, 1, 2].map((i) => (
            <span key={i} className={i === step ? 'dot active' : 'dot'} />
          ))}
        </span>
      </header>

      {/* 히어로 장면: 나와 친구 캐릭터가 옆자리에서 만나는 장면이 주인공. */}
      <div className="onboarding-hero" aria-hidden="true">
        <span className="hero-sun" />
        <span className="hero-cloud hero-cloud-a" />
        <span className="hero-cloud hero-cloud-b" />
        <span className="hero-bubble">옆자리에서 얘기해요!</span>
        <span className="hero-ground" />
        <span className="hero-actor hero-actor-me">
          <Character bare label="나" size={118} swirl={props.swirl} bodyColor={color} variant={variant} pose="walk" />
          <span className="nameplate stage-nameplate">나</span>
        </span>
        <span className="hero-actor hero-actor-pace">
          <Character
            bare
            label="친구"
            size={118}
            swirl={false}
            bodyColor="#afd0ee"
            variant={variant === 'sprout' ? 'cloud' : 'sprout'}
            pose="walk"
          />
          <span className="nameplate stage-nameplate">친구</span>
        </span>
      </div>

      {step === 0 && (
        <>
          <div className="onboarding-copy">
            <h1>혼자가 아니라,<br />옆자리에서 함께</h1>
            <p className="entrusted">친구·회사 동료·연인·가족 캐릭터가 화면 가장자리에서 채팅하고 응원해요.</p>
          </div>
          <span className="cell-label">내 캐릭터</span>
          <div className="variant-row" role="radiogroup" aria-label="캐릭터 종류">
            {VARIANTS.map((v) => (
              <button
                key={v.id}
                type="button"
                role="radio"
                aria-checked={variant === v.id}
                className={variant === v.id ? 'variant-chip picked' : 'variant-chip'}
                onClick={() => setVariant(v.id)}
              >
                <Character bare label={v.label} size={44} bodyColor={color} variant={v.id} swirl={false} />
                <span className="variant-label">{v.label}</span>
              </button>
            ))}
          </div>
          <div className="color-row" role="radiogroup" aria-label="캐릭터 색상">
            {CHARACTER_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={pixelColor(color) === c.color}
                aria-label={c.label}
                className={pixelColor(color) === c.color ? 'color-swatch picked' : 'color-swatch'}
                style={{ background: c.color }}
                onClick={() => setColor(c.color)}
              />
            ))}
          </div>
          <button className="primary onboarding-cta" onClick={() => setStep(1)}>
            이 모습으로 시작하기
          </button>
          {!props.reviewing && !props.loggedIn && props.onSocialLogin && (
            <div className="onboarding-login">
              <span className="login-divider"><i />이미 계정이 있어요<i /></span>
              <RequiredConsent
                termsAgreed={termsAgreed}
                privacyAgreed={privacyAgreed}
                onTermsChange={setTermsAgreed}
                onPrivacyChange={setPrivacyAgreed}
              />
              {consentHint && !(termsAgreed && privacyAgreed) && (
                <p className="hint" role="alert">
                  이용약관과 개인정보처리방침 필수 동의에 체크해 주세요.
                </p>
              )}
              <SocialLoginButtons
                onSocialLogin={(provider) => {
                  if (!(termsAgreed && privacyAgreed)) {
                    setConsentHint(true);
                    return;
                  }
                  props.onSocialLogin?.(provider, true);
                }}
                onEmailLogin={props.onEmailLogin}
              />
              <p className="hint">로그인 없이 바로 시작할 수 있어요.</p>
            </div>
          )}
        </>
      )}

      {step === 1 && (
        <>
          <div className="onboarding-copy">
            <h1>어떻게 쓸까요?</h1>
            <p className="entrusted">기본은 캐릭터 메신저예요. 설정에서 언제든 바꿀 수 있어요.</p>
          </div>
          <div className="mode-choices" role="radiogroup" aria-label="사용 방식">
            <button
              type="button"
              role="radio"
              aria-checked={false}
              className="mode-choice mode-choice-primary"
              onClick={() => { setPendingMode('messenger'); setStep(2); }}
            >
              <span className="mode-preview" aria-hidden="true">
                <Character bare label="나" size={52} bodyColor={color} variant={variant} swirl={false} pose="walk" />
                <span className="mode-preview-pace">
                  <Character
                    bare
                    label="친구"
                    size={52}
                    bodyColor="#afd0ee"
                    variant={variant === 'sprout' ? 'cloud' : 'sprout'}
                    swirl={false}
                    pose="walk"
                  />
                </span>
              </span>
              <span className="mode-text">
                <span className="mode-choice-label">
                  캐릭터 메신저로 시작하기
                  <em className="mode-badge">기본</em>
                </span>
                <span className="hint block">
                  친구·동료·연인·가족과 옆자리에서 채팅하고 응원해요.
                  시작한 뒤 그룹을 만들어 그룹코드를 보내면 친구가
                  옆자리에 앉아요.
                </span>
              </span>
              <span className="mode-chevron" aria-hidden="true"><LineIcon name="chevronRight" size={20} /></span>
            </button>
            {(['reduce', 'quit'] as QuitMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={false}
                className="mode-choice mode-choice-minor"
                onClick={() => { setPendingMode(mode); setStep(2); }}
              >
                <span className="mode-text">
                  <span className="mode-choice-label">
                    감연 캠페인도 켜기 · {mode === 'reduce' ? '줄이는 연습' : '끊는 중'}
                  </span>
                  <span className="hint block">
                    선택 기능이에요. 피웠을 때 +1만 누르면 요즘의 나도 옆에서 같이 걸어요.
                  </span>
                </span>
                <span className="mode-chevron" aria-hidden="true"><LineIcon name="chevronRight" size={20} /></span>
              </button>
            ))}
          </div>
          <button className="text-btn onboarding-back" onClick={() => setStep(0)}>
            <LineIcon name="arrowLeft" size={15} /> 캐릭터 다시 고르기
          </button>
        </>
      )}


      {step === 2 && (
        <>
          <div className="onboarding-copy">
            <h1>UnM 처음이세요?</h1>
            <p className="entrusted">혼자가 아니라, 옆자리에서 함께. 1분만 보면 바로 쓸 수 있어요.</p>
          </div>
          <ol className="guide-steps">
            {[
              ['캐릭터 띄우기', "홈에서 '캐릭터 띄우기'를 켜고 '다른 앱 위에 표시'를 허용해 주세요. 내 캐릭터가 화면 가장자리에 앉아요."],
              ['친구랑 그룹 만들기', '그룹 탭에서 새 그룹을 만들고 그룹코드를 복사해 친구에게 보내세요. 친구는 그 코드로 가입해요. (최대 5명)'],
              ['내 캐릭터 눌러 채팅하기', '내 캐릭터를 누르면 입력창이 열려요. 쓴 말은 말풍선으로 친구에게 바로 보여요.'],
              ['친구 캐릭터 눌러 공 던지기', '친구 캐릭터를 누르면 공을 던져요. 내 캐릭터를 두 번 누르면 커졌다 작아져요.'],
              ['지금 뭐 하는지 보기', '친구 캐릭터를 누르면 지금 쓰는 앱이 보여요. 보여주기 싫으면 설정에서 꺼요.'],
              ['크기 · 모양 바꾸기', '캐릭터 탭에서 모양과 크기를 바꾸고, 프로필에서 테마·알림을 설정할 수 있어요.'],
            ].map(([title, desc], i) => (
              <li key={title} className="guide-step">
                <span className="guide-num">{i + 1}</span>
                <span><strong>{title}</strong><span className="hint block">{desc}</span></span>
              </li>
            ))}
          </ol>
          <button className="primary onboarding-cta" onClick={() => props.onComplete({ variant, cushionColor: color, mode: pendingMode })}>
            시작하기
          </button>
          <p className="hint">나중에 프로필에서 다시 볼 수 있어요</p>
        </>
      )}

      {props.reviewing && (
        <button className="text-btn" onClick={props.onClose}>
          닫기
        </button>
      )}
      <p className="legal-note">
        감연 캠페인은 선택 기능이고 기본 꺼짐이에요 · 개수는 기본 비공개,
        기록은 이 기기에만 남아요 · 의료 서비스를 대신하지 않아요 ·
        금연상담 1544-9030
      </p>
    </section>
  );
}
