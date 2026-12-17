// 픽셀 아트 캐릭터 + 머리 위 김 한 줄. 배경 없이 투명 오버레이 위에
// 캐릭터·이름표·말풍선만 떠 있다(Sidey식 상주 방식 참고, 자산은 자체 제작).
// 김은 전원 동일하고 개수·상태와 무관하다. 담배 그림 없음.
// 내 캐릭터에는 누적 한 땀 기준 시즌 무늬(실 자국·테두리 색)가 수놓아진다(§3.4).
import { useEffect, useMemo, useState } from 'react';
import type { CharacterKind } from '../shared/desktopSettings';
import type { WalkerMode } from './walkers';
import { EyeState, buildSprite } from './pixelArt';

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
  /** 크기 배율. 픽셀 정수 배율로 양자화한다(기본 2배=56px, 크게 3배=84px) */
  size?: number;
  opacity?: number;
  /** 크게 인사 중(점프) */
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
  const scale = !mini && size >= 1.2 ? 3 : 2;

  // 걷기 2프레임: 발 교대 + 몸통 바운스를 같은 박자로 맞춘다.
  const [walkFrame, setWalkFrame] = useState<0 | 1>(0);
  useEffect(() => {
    if (mode !== 'walk' || mini) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = window.setInterval(() => setWalkFrame((f) => (f === 0 ? 1 : 0)), 190);
    return () => window.clearInterval(t);
  }, [mode, mini]);

  // 가끔 눈 깜빡임(활동 중일 때만). 졸기/잠자기는 눈 상태가 따로 있다.
  const [blinking, setBlinking] = useState(false);
  useEffect(() => {
    if (mini || presence !== 'online' || greeting) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let alive = true;
    let timer = 0;
    const schedule = () => {
      timer = window.setTimeout(
        () => {
          if (!alive) return;
          setBlinking(true);
          timer = window.setTimeout(() => {
            if (!alive) return;
            setBlinking(false);
            schedule();
          }, 130);
        },
        2400 + Math.random() * 2800,
      );
    };
    schedule();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [mini, presence, greeting]);

  const eyes: EyeState = greeting
    ? 'open'
    : mode === 'sleep' || presence === 'offline'
      ? 'sleep'
      : mode === 'doze' || presence === 'away' || blinking
        ? 'doze'
        : 'open';

  const sprite = useMemo(
    () =>
      buildSprite(kind, {
        bodyColor,
        eyes,
        walkFrame: mode === 'walk' && !mini ? walkFrame : null,
        stitches,
      }),
    [kind, bodyColor, eyes, mode, mini, walkFrame, stitches],
  );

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
        <span
          className="sprite-wrap"
          style={
            mode === 'walk' && !mini
              ? { transform: `translateY(${walkFrame === 1 ? -2 : 0}px)` }
              : undefined
          }
        >
          <svg
            className="pixel-sprite"
            viewBox={`0 0 ${sprite.width} ${sprite.height}`}
            width={sprite.width * scale}
            height={sprite.height * scale}
            shapeRendering="crispEdges"
            aria-hidden="true"
          >
            {sprite.runs
              .filter((r) => r.part === 'body')
              .map((r, i) => (
                <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill={r.color} />
              ))}
            <g className="steam-pixels">
              {sprite.runs
                .filter((r) => r.part === 'steam')
                .map((r, i) => (
                  <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill={r.color} />
                ))}
            </g>
          </svg>
        </span>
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
          {demo && <span className="demo-tag">데모</span>}
        </span>
      )}
    </div>
  );
}
