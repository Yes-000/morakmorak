// 픽셀 아트 캐릭터 + 머리 위 김 한 줄. 배경 없이 투명 오버레이 위에
// 캐릭터·이름표·말풍선만 떠 있다(Sidey식 상주 방식 참고, 자산은 자체 제작).
// 이름표는 알약(상태 점 + 닉네임, 내 캐릭터는 '· 나')이고, 활동은 호버할
// 때만 이름표 위에 활동 알약으로 뜬다(항상 표시 금지, 공유 기본 꺼짐).
// 김은 전원 동일하고 개수·상태와 무관하다. 담배 그림 없음.
// 페이스메이커(요즘의 나)는 채도 낮춘 색 + 점선 이름표로 구분하고
// 김·상태 점이 없으며, 몸통은 클릭을 통과시키고 이름표만 받는다.
import { useEffect, useMemo, useState } from 'react';
import { prefersReducedMotion } from './motion';
import type { CharacterKind } from '../shared/desktopSettings';
import { PRESENCE_LABEL, type PresenceState } from '../shared/presence';
import type { WalkerMode } from './walkers';
import type { ResidentPose } from '../shared/residents';
import { EyeState, buildSprite } from './pixelArt';
import { pixelRuns, type PixelCharacter } from '../shared/customCharacter';

/** 도트 캐릭터 그림만 그린다(목록·미리보기·무대 공통). 투명 칸은 비운다. */
export function CustomPixelArt({
  character,
  pixelSize,
  desaturate,
}: {
  character: PixelCharacter;
  /** 도트 한 칸의 화면 크기(px) */
  pixelSize: number;
  /** 요즘의 나처럼 채도를 낮춰 구분할 때 */
  desaturate?: boolean;
}) {
  const runs = useMemo(() => pixelRuns(character), [character]);
  const px = character.size * pixelSize;
  return (
    <svg
      className="pixel-sprite custom-pixel-art"
      viewBox={`0 0 ${character.size} ${character.size}`}
      width={px}
      height={px}
      shapeRendering="crispEdges"
      style={desaturate ? { filter: 'saturate(0.3)' } : undefined}
      aria-hidden="true"
    >
      {runs.map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill={r.color} />
      ))}
    </svg>
  );
}

export type Presence = PresenceState;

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
  /** 이름표 옆 작은 태그(주민 등). 제품 UI에 가짜 친구 표시는 없다 */
  tag?: string;
  /** 내 캐릭터면 이름표에 '· 나'를 붙인다 */
  isMe?: boolean;
  /**
   * 활동 알약 문구. 부모가 호버 중에만 넘긴다 — 비호버 시 활동 문자열은
   * DOM에 없다. 말풍선(채팅)과 별개로 이름표 위에 알약으로 뜬다.
   */
  activityPill?: string | null;
  /** 머리 위 김 표시(설정 표시 카테고리). 기본 켜짐 */
  showSteam?: boolean;
  /** 고유행동·앉기 자세 */
  pose?: ResidentPose | null;
  kind?: CharacterKind;
  /** 도트 캐릭터가 있으면 프리셋 그림 대신 이걸 그린다 */
  custom?: PixelCharacter | null;
  /** 이름표 옆 상태 이모지 */
  statusEmoji?: string;
  showNameplate?: boolean;
  /** 크기 배율. 픽셀 정수 배율로 양자화한다(기본 2배=56px, 크게 3배=84px, 아주 크게 4배=112px) */
  size?: number;
  /** 설정 미리보기 전용: mini 표시를 이 배율만큼 키워 크기 설정이 바로 보이게 한다 */
  displayScale?: number;
  opacity?: number;
  /** 커졌다 작아지기 중(크기 변화만, 인사 문구 없음) */
  growing?: boolean;
  /** 자리 고정 중(내 화면 로컬 고정). 표시는 작은 점 하나, 문구 없음 */
  pinned?: boolean;
  /** 말랑공 맞은 직후(흔들) */
  hit?: boolean;
  /** 목록·미리보기용 작은 표시(말풍선·이름표 없음) */
  mini?: boolean;
  mode?: WalkerMode;
  facing?: 1 | -1;
  bubbleAlign?: 'left' | 'center' | 'right';
  /** +1 직후 끄덕임 + 김 흔들림(실망 연출 없음) */
  nod?: boolean;
  /** 이름표 아래 개수 칩. 공유를 켰을 때만 부모가 넘긴다(기본 비공개) */
  countChip?: string | null;
  /** 요즘의 나: 점선 이름표, 상태 점·김 없음, 몸통 클릭 통과·이름표만 상호작용 */
  pacemaker?: boolean;
  onHoverChange: (hovering: boolean) => void;
  onClick: () => void;
  onDoubleClick?: () => void;
  onPointerDown?: (e: React.PointerEvent) => void;
}

export function Character({
  name,
  bodyColor,
  presence,
  bubble,
  tag,
  isMe,
  activityPill,
  showSteam = true,
  pose,
  kind = 'cushion',
  custom,
  statusEmoji,
  showNameplate = true,
  size = 1,
  displayScale = 1,
  opacity = 1,
  growing,
  pinned,
  hit,
  mini,
  mode = 'pause',
  facing = 1,
  bubbleAlign = 'center',
  nod,
  countChip,
  pacemaker,
  onHoverChange,
  onClick,
  onDoubleClick,
  onPointerDown,
}: Props) {
  const scale = mini ? 2 * displayScale : size >= 1.45 ? 4 : size >= 1.15 ? 3 : 2;

  // 걷기 2프레임: 발 교대 + 몸통 바운스를 같은 박자로 맞춘다.
  const [walkFrame, setWalkFrame] = useState<0 | 1>(0);
  useEffect(() => {
    if (mode !== 'walk' || mini) return;
    if (prefersReducedMotion()) return;
    const t = window.setInterval(() => setWalkFrame((f) => (f === 0 ? 1 : 0)), 190);
    return () => window.clearInterval(t);
  }, [mode, mini]);

  // 가끔 눈 깜빡임(활동중일 때만). 졸기/잠자기는 눈 상태가 따로 있다.
  const [blinking, setBlinking] = useState(false);
  useEffect(() => {
    if (mini || presence !== 'online' || growing) return;
    if (prefersReducedMotion()) return;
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
  }, [mini, presence, growing]);

  const eyes: EyeState = growing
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
        steam: !pacemaker && showSteam,
      }),
    [kind, bodyColor, eyes, mode, mini, walkFrame, pacemaker, showSteam],
  );

  return (
    <div
      role="button"
      tabIndex={mini || pacemaker ? -1 : 0}
      className={`character mode-${mode} presence-${presence}${growing ? ' growing' : ''}${hit ? ' hit' : ''}${nod ? ' nod' : ''}${mini ? ' mini' : ''}${pacemaker ? ' pacemaker' : ''}${pose ? ` pose-${pose}` : ''}`}
      data-interactive={mini ? undefined : 'true'}
      aria-label={
        pacemaker
          ? bubble?.text
            ? `${name}, ${bubble.text}`
            : name
          : bubble?.text
            ? `${name}, ${bubble.text}`
            : `${name}, ${PRESENCE_LABEL[presence]}${pinned ? ', 자리 고정됨' : ''}`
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
      {!mini && activityPill && (
        <span className={`activity-pill activity-pill-${bubbleAlign}`} role="status">
          {activityPill}
        </span>
      )}
      {!mini && showNameplate && (
        <span
          className={`nameplate${pacemaker ? ' nameplate-pacemaker' : ''}`}
          {...(pacemaker
            ? { role: 'button' as const, tabIndex: 0, 'aria-label': `${name} 페이스 보기` }
            : {})}
        >
          {!pacemaker && <span className={`dot dot-${presence}`} aria-hidden="true" />}
          {!pacemaker && statusEmoji ? <span className="name-emoji">{statusEmoji}</span> : null}
          {name}
          {isMe && !pacemaker && <span className="nameplate-me">· 나</span>}
          {tag && <span className="role-tag">{tag}</span>}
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
          {custom ? (
            <CustomPixelArt
              character={custom}
              pixelSize={(28 * scale) / custom.size}
              desaturate={pacemaker}
            />
          ) : (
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
          )}
        </span>
        {pinned && !mini && <span className="pin-dot" aria-hidden="true" />}
      </span>
      {mode === 'sleep' && !mini && (
        <span className="zzz" aria-hidden="true">
          Zzz
        </span>
      )}
      {hit && !mini && (
        <span className="hit-burst" aria-hidden="true"><i>✦</i><i>✦</i><i>✦</i><i>✦</i></span>
      )}
      {!mini && countChip && <span className="count-chip">{countChip}</span>}
    </div>
  );
}
