// 방석 캐릭터 + 머리 위 김 한 줄. 모바일 앱과 같은 SVG 명세(MASTER_PLAN §6.2~6.3).
// 소용돌이는 전원 동일, 개수·상태와 무관하다. 담배 그림 없음. 픽셀 동물 복제 아님.
// 내 캐릭터에는 누적 한 땀 기준 시즌 무늬(실 자국·테두리 색)가 수놓아진다(§3.4).
// 종류 4종(방석/떡/새싹/구름)은 몸통 모양만 다르고 얼굴·김·자세 규칙은 같다.
import { useId } from 'react';
import { seasonPattern } from '../shared/season';
import type { CharacterKind } from '../shared/desktopSettings';
import type { WalkerMode } from './walkers';

export type Presence = 'online' | 'away' | 'offline';

export interface BubbleContent {
  kind: 'text' | 'typing' | 'sticker' | 'photo';
  text?: string;
  photo?: string;
}

interface Props {
  name: string;
  bodyColor: string;
  presence: Presence;
  /** 호버/채팅 중일 때만 부모가 넘긴다. 비호버 시 활동 문자열은 DOM에 없다(§5.1) */
  bubble: BubbleContent | null;
  demo?: boolean;
  kind?: CharacterKind;
  /** 이름표 옆 상태 이모지 */
  statusEmoji?: string;
  showNameplate?: boolean;
  /** 크기 배율 */
  size?: number;
  opacity?: number;
  /** 크게 인사 중(점프+팔 번쩍) */
  greeting?: boolean;
  /** 말랑공 맞은 직후(흔들) */
  hit?: boolean;
  /** 목록·미리보기용 작은 표시(말풍선·이름표 없음) */
  mini?: boolean;
  mode?: WalkerMode;
  facing?: 1 | -1;
  bubbleAlign?: 'left' | 'center' | 'right';
  stitches?: number;
  onHoverChange: (hovering: boolean) => void;
  onClick: () => void;
  onDoubleClick?: () => void;
  onPointerDown?: (e: React.PointerEvent) => void;
  /** 친구 호버 액션. 넘기면 호버 시 작은 버튼이 뜬다 */
  actions?: { label: string; title: string; onAction: () => void }[];
}

const PRESENCE_LABEL: Record<Presence, string> = {
  online: '활동 중',
  away: '쉬는 중',
  offline: '자리 비움',
};

/** #RRGGBB 색을 amount(-1~1)만큼 밝게/어둡게. 그라데이션용. */
export function shade(hex: string, amount: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const next = amount >= 0 ? c + (255 - c) * amount : c * (1 + amount);
    return Math.round(Math.min(255, Math.max(0, next)));
  });
  return `#${ch.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

const BODY_PATH: Record<CharacterKind, string> = {
  cushion: 'M22,84 C15,61 23,33 48,30 C73,33 81,61 74,84 Q48,90 22,84 Z',
  tteok: 'M25,84 C19,54 28,34 48,33 C68,34 77,54 71,84 Q48,89 25,84 Z',
  sprout: 'M24,84 C17,58 27,36 48,35 C69,36 79,58 72,84 Q48,90 24,84 Z',
  cloud:
    'M30,84 C18,84 14,69 24,63 C19,49 33,40 42,46 C46,33 63,31 69,42 C81,41 86,55 77,64 C85,72 79,84 66,84 Z',
};

export function Character({
  name,
  bodyColor,
  presence,
  bubble,
  demo,
  kind = 'cushion',
  statusEmoji,
  showNameplate = true,
  size = 1,
  opacity = 1,
  greeting,
  hit,
  mini,
  mode = 'pause',
  facing = 1,
  bubbleAlign = 'center',
  stitches,
  onHoverChange,
  onClick,
  onDoubleClick,
  onPointerDown,
  actions,
}: Props) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const gradId = `body-${uid}`;
  const eyesClosed = presence !== 'online' && !greeting;
  const pattern = stitches === undefined ? null : seasonPattern(stitches);
  const ink = '#2F2A26';
  const px = Math.round((mini ? 52 : 86) * size);

  return (
    <div
      role="button"
      tabIndex={mini ? -1 : 0}
      className={`character mode-${mode} presence-${presence}${greeting ? ' greeting' : ''}${hit ? ' hit' : ''}${mini ? ' mini' : ''}`}
      data-interactive={mini ? undefined : 'true'}
      aria-label={
        bubble?.text ? `${name}, ${bubble.text}` : `${name}, ${PRESENCE_LABEL[presence]}`
      }
      onPointerEnter={() => onHoverChange(true)}
      onPointerLeave={() => onHoverChange(false)}
      onPointerDown={onPointerDown}
      onFocus={() => onHoverChange(true)}
      onBlur={() => onHoverChange(false)}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
    >
      {!mini && (
        <span className={`bubble-slot bubble-align-${bubbleAlign}`}>
          {bubble?.kind === 'typing' ? (
            <span className="bubble bubble-typing" aria-label="입력 중">
              <i />
              <i />
              <i />
            </span>
          ) : bubble?.kind === 'photo' && bubble.photo ? (
            <span className="bubble bubble-photo">
              <img src={bubble.photo} alt={bubble.text || '사진'} />
              {bubble.text ? <em>{bubble.text}</em> : null}
            </span>
          ) : bubble?.kind === 'sticker' ? (
            <span className="bubble bubble-sticker">{bubble.text}</span>
          ) : bubble?.text ? (
            <span className="bubble">{bubble.text}</span>
          ) : null}
        </span>
      )}
      {actions && actions.length > 0 && (
        <span className="hover-actions">
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              title={a.title}
              aria-label={`${name} ${a.title}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                a.onAction();
              }}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              {a.label}
            </button>
          ))}
        </span>
      )}
      <span
        className="char-body"
        style={{
          transform: facing === 1 ? undefined : 'scaleX(-1)',
          opacity,
        }}
      >
        <svg viewBox="0 0 96 96" width={px} height={px} aria-hidden="true">
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0.35" y2="1">
              <stop offset="0%" stopColor={shade(bodyColor, 0.38)} />
              <stop offset="45%" stopColor={bodyColor} />
              <stop offset="100%" stopColor={shade(bodyColor, -0.16)} />
            </linearGradient>
          </defs>
          <ellipse cx="48" cy="89.5" rx="24" ry="3.8" fill="#3a2f24" opacity="0.18" />
          <ellipse cx="48" cy="89" rx="15" ry="2.4" fill="#3a2f24" opacity="0.14" />
          <path
            className="swirl"
            d="M47.5 21.5 C40.5 19.0 55.5 17.5 52.5 12.8 C50.8 10.2 43.5 11.0 45.2 7.0"
            fill="none"
            stroke="#8A8178"
            strokeWidth="2"
            strokeLinecap="round"
            opacity="0.75"
          />
          <g className="body-bob">
            {kind === 'sprout' && (
              <g aria-hidden="true">
                <path d="M48 36 C48 30 47 27 45 24" fill="none" stroke="#4d7c5f" strokeWidth="2.4" strokeLinecap="round" />
                <path d="M45 25 C38 25 34 20 34 15 C40 15 45 19 45 25 Z" fill="#7fae8b" stroke={ink} strokeWidth="1.4" />
                <path d="M47 24 C47 17 51 13 57 12 C57 19 53 24 47 24 Z" fill="#93bf9f" stroke={ink} strokeWidth="1.4" />
              </g>
            )}
            <path
              d={BODY_PATH[kind]}
              fill={`url(#${gradId})`}
              stroke={pattern ? pattern.borderColor : ink}
              strokeWidth="2.1"
              strokeLinejoin="round"
            />
            {kind === 'cushion' && (
              <>
                <path
                  d="M28,79 C23,60 29,40 48,37 C67,40 73,60 68,79"
                  fill="none"
                  stroke={shade(bodyColor, -0.28)}
                  strokeWidth="1.5"
                  strokeDasharray="3.5 3"
                  strokeLinecap="round"
                  opacity="0.65"
                />
                <circle cx="48" cy="73" r="2.4" fill={shade(bodyColor, -0.3)} opacity="0.8" />
              </>
            )}
            {kind === 'tteok' && (
              <g fill="#ffffff" opacity="0.75">
                <circle cx="34" cy="46" r="1.7" />
                <circle cx="62" cy="42" r="1.4" />
                <circle cx="66" cy="66" r="1.8" />
                <circle cx="31" cy="68" r="1.3" />
                <circle cx="52" cy="38" r="1.2" />
              </g>
            )}
            <ellipse cx="37" cy="44" rx="11" ry="7" fill="#ffffff" opacity="0.32" transform="rotate(-18 37 44)" />
            {pattern &&
              pattern.marks.map((m, i) => (
                <line
                  key={i}
                  x1={m.x1}
                  y1={m.y1}
                  x2={m.x2}
                  y2={m.y2}
                  stroke={pattern.threadColor}
                  strokeWidth="1.9"
                  strokeLinecap="round"
                />
              ))}
            <ellipse className="arm arm-l" cx="20" cy="68" rx="5.5" ry="8" fill={shade(bodyColor, -0.08)} stroke={ink} strokeWidth="1.6" transform="rotate(18 20 68)" />
            <ellipse className="arm arm-r" cx="76" cy="68" rx="5.5" ry="8" fill={shade(bodyColor, -0.08)} stroke={ink} strokeWidth="1.6" transform="rotate(-18 76 68)" />
            <ellipse cx="33" cy="63" rx="4.6" ry="2.9" fill="#e8a09a" opacity="0.55" />
            <ellipse cx="63" cy="63" rx="4.6" ry="2.9" fill="#e8a09a" opacity="0.55" />
            {eyesClosed ? (
              <>
                <path d="M36 56 q4.5 3.4 9 0" fill="none" stroke={ink} strokeWidth="2" strokeLinecap="round" />
                <path d="M51 55 q4.5 3.4 9 0" fill="none" stroke={ink} strokeWidth="2" strokeLinecap="round" />
              </>
            ) : (
              <>
                <circle cx="40.5" cy="55.5" r="2.7" fill={ink} />
                <circle cx="55.5" cy="54.5" r="2.7" fill={ink} />
                <circle cx="41.4" cy="54.6" r="0.95" fill="#fff" />
                <circle cx="56.4" cy="53.6" r="0.95" fill="#fff" />
              </>
            )}
            {greeting ? (
              <path d="M43 62 Q48 70 53 62 Q48 65.5 43 62 Z" fill={ink} />
            ) : mode === 'sleep' ? (
              <ellipse cx="48" cy="64" rx="2.2" ry="2.8" fill="none" stroke={ink} strokeWidth="1.7" />
            ) : (
              <path d="M43.5 63.5 C46 66 50 66 52.5 63.5" fill="none" stroke={ink} strokeWidth="1.9" strokeLinecap="round" />
            )}
            <ellipse className="foot foot-l" cx="38" cy="87" rx="6.5" ry="3.2" fill={ink} opacity="0.78" />
            <ellipse className="foot foot-r" cx="58" cy="87" rx="6.5" ry="3.2" fill={ink} opacity="0.78" />
          </g>
        </svg>
      </span>
      {mode === 'sleep' && !mini && (
        <span className="zzz" aria-hidden="true">
          Zzz
        </span>
      )}
      {!mini && showNameplate && (
        <span className="nameplate">
          <span className={`dot dot-${presence}`} aria-hidden="true" />
          {statusEmoji ? <span className="name-emoji">{statusEmoji}</span> : null}
          {name}
          <span className="presence-label">{PRESENCE_LABEL[presence]}</span>
          {demo && <span className="demo-tag">데모</span>}
        </span>
      )}
    </div>
  );
}
