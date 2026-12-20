// 첫 화면 무대 — Sidey 실물 기준: 배경 없음, 단색 바탕, 캐릭터만 하단 가장자리.
// 나 + 현재 주민 모임의 상주 주민 + 표시 켠 실제 친구 그룹 멤버들이
// 아래 가장자리를 걸어 다닌다. 주민은 원래 무대에 사는 캐릭터로 실제
// 사람이 아니고, 실제 멤버는 서버 이벤트로만 상호작용한다(가짜 반응 없음).
// 채팅은 이 기기 안에서만 오간다(서버 없음): 내 말풍선 → 입력 중 표시 →
// 주민의 짧은 반응. 기록은 최근 3일만 로컬에 남는다.
// 말풍선 겹침 방지: 자동 일상 말풍선은 무대가 비어 있을 때만 최대 1개 뜨고,
// 내 채팅·답장·입력 중이 뜨면 떠 있던 자동 말풍선은 숨기고 차례를 미룬다.
// 입력 중·답장은 한 번에 하나씩만, 가까우면 위로 비켜준다(domain/chat.ts).
// 상호작용(제스처만, 공/커지기 버튼·메뉴 없음): 상대 탭=말랑공 던지기
// (260ms 판정 창 뒤에 한 번만), 상대 더블탭=무시(커지지도, 공이 중복
// 전송되지도 않는다). 내 캐릭터 단일 탭=미니 패널(260ms 판정), 내
// 캐릭터 더블탭=내가 커지고 grow 이벤트를 표시 그룹/친구에게 보낸다.
// 공이 맞았을 때는 애니메이션·소리만 있고 채팅/말풍선/토스트 문구는 없다.
// 길게 누르기(약 600ms)는 내 캐릭터·상대 캐릭터 모두 내 화면에서만
// 고정/해제(핀 표시)다. 버튼·메뉴 고정은 없다.
// 드래그=위치 이동(놓으면 그 근처를 맴돌거나 바닥으로 복귀).
// 캐릭터 위치는 내 화면에서만 정해진다: 드래그·고정 위치는 이 기기의
// 로컬 저장값일 뿐, 상대 화면의 위치와 연동·동기화되지 않는다.
// 활동 보기는 호버(마우스)나 이름표 탭(모바일)에서만 한다. 이름표 등에
// 활동을 상시 노출하지 않고, 그룹 멤버 활동은 공유를 켠 경우에만 보인다.
// 캐릭터끼리 겹치지 않는다(collision.ts): 걷다 마주치면 방향을 바꾸거나
// 멈춰 비켜가고, 고정·자는 캐릭터는 장애물로 피해 가며, 드래그로 다른
// 캐릭터 위에 놓으면 겹치지 않는 가장 가까운 자리로 부드럽게 밀려난다.
// 우클릭 메뉴는 없다(공/커지기/고정/활동은 제스처로만 한다).
// 던지기·인사는 domain/interaction.ts 이벤트로 로컬 outbox에만 쌓인다.
// 서버가 없어 상대에게 실제로 전송되지는 않는다.
// 감연 층(QUIT_PLAN): 내 캐릭터 탭 = 미니 패널(오늘 개수·페이스 한 줄·
// 간격 발자국·[-1][+1]·채팅 입력, 바깥 탭 닫힘). 메신저 전용/가림이면
// 개수 행 없이 채팅만. "요즘의 나" 페이스메이커는 내 캐릭터에 결합된
// 그림자다: 같은 가장자리·같은 방향, 내 위치에서 개수 차×너비만큼 앞
// (상한 4너비, 동률/앞섬이면 나란히). 독립 보행이 아니며 충돌 회피에서
// 나와는 예외, 친구보다 아래 레이어, 몸통은 터치 통과·이름표만 탭/호버.
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent,
} from 'react';
import {
  bubbleDurationMs,
  bubbleLifts,
  canShowAmbientBubble,
  residentReply,
  type BubbleOrigin,
} from '../domain/chat';
import {
  SEASON_DECOR,
  SIGNATURE_BY_VARIANT,
  dailySpotOffset,
  isFamiliar,
  recordAffinity,
  residentFetchesBall,
  residentLine,
  routinePose,
  seasonOf,
  sitBesideChance,
  type Affinity,
  type SignatureAction,
} from '../domain/stageLife';
import {
  buildActivityDetail,
  buildActivityText,
  composeActivityText,
  detailLinkFor,
} from './activitySync';
import type { IncomingStageEvent, RealStageMember } from './groupLogic';
import { recordInteraction, type InteractionOrigin } from '../domain/interaction';
import {
  AMBIENT_CHAT_INTERVAL_MS,
  AMBIENT_FIRST_CHAT_MS,
  BALL_FETCH_CHANCE,
  PLUS_QUIET_MS,
  RESIDENT_LIFE_ATTEMPT_MS,
  RESIDENT_LIFE_FIRST_MS,
  SIGNATURE_CHANCE,
  SIGNATURE_COOLDOWN_MS,
  SIGNATURE_TICK_MS,
  SIT_BESIDE_CHANCE_SCALE,
  paceEaseStep,
  residentAmbientPaused,
} from './mainFeel';
import { saveSnapshot } from './snapshot';
import { Character, desaturate, type CharacterPose } from './Character';
import type {
  AppliedCustomCharacter,
  CustomCharacterData,
} from '../domain/customCharacter';
import { CounterButtons, Footprints } from './Counter';
import { formatSince, todayKey, type Pace } from '../domain/model';
import {
  findNearestFreeSpot,
  isOverlapping,
  requiredDx,
  separationStep,
  steer,
  type CollisionBody,
  type CollisionBounds,
} from './collision';
import {
  LONG_PRESS_MS,
  TAP_WINDOW_MS,
  ATTACHMENT_FILE_ACCEPT,
  ATTACHMENT_PHOTO_ACCEPT,
  axisBoundsPct,
  ballFlight,
  ballPointAt,
  laneBoundsPx,
  plateSide,
  snapClamp,
  tapDecision,
  validateAttachment,
  type PlateSide,
} from './stageRules';
import { FileBubble, StageFileBubble } from './FileBubble';
import { LineIcon } from './LineIcon';
import {
  PRESENCE_LABEL,
  STICKERS,
  clearChat,
  consumeStageGather,
  dropDecision,
  gatherSlots,
  longPressDecision,
  formatChatTime,
  loadAffinity,
  loadChat,
  playPop,
  saveAffinity,
  saveChat,
  type ChatAttachment,
  type ChatEntry,
  type Prefs,
  type Presence,
  type StagePosition,
  type Resident,
} from './prefs';

type Mode = 'walk' | 'idle' | 'doze' | 'sleep';
type BubbleKind = 'chat' | 'activity' | 'sticker' | 'photo' | 'typing' | 'file';

interface Bubble {
  kind: BubbleKind;
  /** ambient(자동 일상)만 다른 말풍선과 겹치지 않게 양보한다. */
  origin: BubbleOrigin;
  text: string;
  /** 활동 말풍선의 세부 링크. 누르면 그 링크로 이동한다. */
  link?: string | null;
  image?: string;
  /** kind='file'이면 첨부 메타. 본문은 인증 다운로드로 받는다. */
  attachment?: ChatAttachment;
}

interface ActorDef {
  id: string;
  name: string;
  /** 상주 주민인지. */
  resident: boolean;
  /** 표시 켠 실제 친구 그룹 멤버인지. 주민과 달리 가짜 반응을 하지 않는다. */
  real?: boolean;
  /** 실제 멤버의 서버 사용자 id와 대표 그룹(상호작용 전송 대상). */
  userId?: string;
  groupId?: string;
  groupName?: string;
  color: string;
  variant: Prefs['variant'];
  /** 자체 도트 캐릭터. 있으면 프리셋 대신 그린다(나·실제 멤버). */
  custom?: CustomCharacterData | null;
  baseSize: number;
  presence: Presence;
  activityText: string;
  /** 세부 이름 클릭 시 열 링크. 세부가 숨겨져 있으면 null. */
  activityLink?: string | null;
  chats: string[];
  statusEmoji: string;
  startX: number;
  startDir: 1 | -1;
  startMode: Mode;
  speed: number;
  lane: number;
  /** 이름표 아래 개수 칩(공유 ON일 때만). 없으면 표시 안 함. */
  countChip?: string;
}

interface ActorRuntime {
  x: number;
  dir: 1 | -1;
  mode: Mode;
  modeUntil: number;
  bubble: Bubble | null;
  bubbleUntil: number;
  nextChatAt: number;
  hop: number;
  squashUntil: number;
  growUntil: number;
  laneOffset: number;
  dragging: boolean;
  /** 길게 눌러 그 자리에 고정됨. 움직이지 않고 앉아 있다. */
  pinned: boolean;
  /** 드래그로 바닥에서 떨어진 곳에 놓여 그 근처를 맴도는 중. */
  free: boolean;
  anchorX: number;
  anchorLane: number;
  freeTargetX: number;
  freePauseUntil: number;
  /** 방향 전환 쿨다운 종료 시각. 쿨다운 중에는 돌지 않고 멈춘다(진동 방지). */
  turnCooldownUntil: number;
  /** 시그니처 행동 종료 시각과 종류. */
  signatureUntil: number;
  signature: SignatureAction | null;
  signatureCooldownUntil: number;
  /** 겹치지 않는 자리로 부드럽게 이동 중일 때의 목표. after는 도착 후 처리. */
  slide: { x: number; lane: number; after?: 'pin' | 'walk'; walk?: boolean } | null;
  /** 몸통 겹침이 시작된 시각(0이면 겹침 없음). 오래 지속되면 빈 자리로 재배치. */
  overlapSince: number;
  relocateCooldownUntil: number;
}

interface ActorView {
  mode: Mode;
  dir: 1 | -1;
  bubble: Bubble | null;
  hop: number;
  squash: boolean;
  grow: boolean;
  presence: Presence;
  pinned: boolean;
  /** +1 직후 끄덕임(내 캐릭터만). */
  nod: boolean;
  signature: SignatureAction | null;
}

// 고정 위치는 이 기기 로컬 전용이다. 상대 화면과 동기화되지 않는다.
const PIN_KEY = 'morakmorak:pins';
function loadPins(): Record<string, { x: number; lane: number }> {
  try {
    return JSON.parse(localStorage.getItem(PIN_KEY) ?? '{}');
  } catch {
    return {};
  }
}
function savePins(pins: Record<string, { x: number; lane: number }>) {
  try {
    localStorage.setItem(PIN_KEY, JSON.stringify(pins));
  } catch {
    /* 저장 실패는 무시 */
  }
}

const PANEL_POS_KEY = 'morakmorak:mini-panel-pos';
type PanelPos = { x: number; y: number };
function loadPanelPos(): PanelPos | null {
  try {
    const raw = JSON.parse(localStorage.getItem(PANEL_POS_KEY) ?? 'null') as PanelPos | null;
    return raw && Number.isFinite(raw.x) && Number.isFinite(raw.y) ? raw : null;
  } catch {
    return null;
  }
}
function savePanelPos(pos: PanelPos) {
  try {
    localStorage.setItem(PANEL_POS_KEY, JSON.stringify(pos));
  } catch {
    /* 저장 실패는 무시 */
  }
}

// 설정 화면을 다녀와도 캐릭터가 있던 자리에서 이어서 움직이도록
// 마지막 위치를 모듈에 보관한다(위치 버튼으로 모일 때 걷는 모습이 보인다).
const lastPosCache = new Map<string, { x: number; lane: number }>();

// 이동 범위: 보이지 않는 벽 없이 몸통이 화면 끝에 딱 붙는 지점까지
// (axisBoundsPct/laneBoundsPx). 이름표·말풍선 잘림은 shift와
// 위/아래 방향 전환(plateSide)이 막으므로 범위를 더 좁히지 않는다.

/** 실제 렌더링되는 캐릭터 폭(px). Character의 정수 배율과 맞춘다. */
function charWidthPx(scale: number): number {
  return 28 * Math.max(1, Math.round(2 * scale));
}
/** 실제 렌더링되는 캐릭터 높이(px, 26행 픽셀맵). */
function charHeightPx(scale: number): number {
  return 26 * Math.max(1, Math.round(2 * scale));
}
/** 가장자리를 따라가는 축 방향의 캐릭터 치수(좌/우 가장자리면 높이). */
function axisCharPx(scale: number, edge: StagePosition): number {
  return edge === 'left' || edge === 'right' ? charHeightPx(scale) : charWidthPx(scale);
}
/** 가장자리와 수직인 축 방향의 캐릭터 치수(좌/우 가장자리면 너비). */
function laneCharPx(scale: number, edge: StagePosition): number {
  return edge === 'left' || edge === 'right' ? charWidthPx(scale) : charHeightPx(scale);
}
const STICKER_REPLIES = ['🫶', '🌿 옆자리 지킬게요', '☕ 한 모금 어때요?'];

function rand(min: number, max: number) {
  return min + Math.random() * (max - min);
}
function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

/**
 * 이름표 절반 너비 추정(px). 긴 닉네임(최대 20자) 이름표가 무대
 * 가장자리에서 잘리지 않게 plate-shift 클램프에 쓴다. 매 프레임
 * offsetWidth를 읽으면 레이아웃이 강제되므로 글자 수로 넉넉히
 * 추정한다(한글·이모지 11px, 그 외 6.5px, 패딩·점·배지 포함).
 * CSS max-width(240px)의 절반인 120px을 넘지 않는다.
 */
function estimatePlateHalfWidth(def: ActorDef, isMe: boolean): number {
  let width = 16 + 12; // 좌우 패딩 + 상태 점·간격
  if (def.statusEmoji) width += 18;
  for (const ch of def.name) width += (ch.codePointAt(0) ?? 0) > 0x1100 ? 11 : 6.5;
  if (isMe) width += 30; // '· 나'
  return Math.min(120, Math.max(44, width / 2));
}

export interface QuitStageProps {
  /** 감연 캠페인 온/오프. 꺼져 있으면 카운터·개수 칩·페이스 줄이 없다. */
  quitCampaign: boolean;
  hide: boolean;
  shareCount: boolean;
  todayCount: number | null;
  pace: Pace;
  paceLineText: string;
  pacemakerBubbleText: string;
  times: number[];
  sinceLastMs: number | null;
  nowMs: number;
  /** 요즘의 나를 무대에 올릴지(캠페인·토글·기록일·가림 판정은 App이 한다). */
  pacemakerVisible: boolean;
  pacemakerNameplate: boolean;
  demo: boolean;
  /** 그림자 발자국 시각(미니 패널 간격 줄 전용). 없으면 null. */
  shadowAtMs: number | null;
  onPlus: () => void;
  onMinus: () => void;
}

/** 심사 동선 가이드가 무대에 보내는 신호. */
export interface GuideSignal {
  action: 'pace' | 'plus';
  nonce: number;
}

export interface StageProps {
  prefs: Prefs;
  /** 내 상태 유효값(자동 판정 또는 수동 고정). 주민 상태는 일과대로다. */
  effectivePresence: Presence;
  swirl: boolean;
  activityShare: boolean;
  /** 세부 보이기 눈 토글. 감겨 있으면 내 미리보기에도 세부가 없다. */
  activityDetailShare: boolean;
  /**
   * 서버에 저장된 내 활동(다른 기기 자동 감지일 수 있다). 있으면
   * 내 캐릭터 미리보기도 상대 시점 그대로 이 문구를 보여준다.
   */
  serverActivity?: string | null;
  serverActivityDetail?: string | null;
  serverActivityDetailUrl?: string | null;
  myLabel: string;
  myColor: string;
  /** 내가 적용 중인 자체 도트 캐릭터. 페이스메이커도 같은 그림을 쓴다. */
  myCustom?: AppliedCustomCharacter | null;
  members: Resident[];
  /** 표시 켠 실제 친구 그룹 멤버(본인 제외·중복 제거됨). */
  realMembers?: RealStageMember[];
  /** 실제 멤버 탭=공을 서버로 보낸다. (커지기는 내 캐릭터 더블탭 전용) */
  onRealInteract?: (member: RealStageMember, type: 'ball') => void;
  /** 내 캐릭터 더블탭: 내가 커졌음을 표시 그룹/친구에게 알린다. */
  onMyGrow?: () => void;
  /** 파일 첨부 전송(업로드+이벤트). 성공하면 첨부 메타를 돌려준다. */
  onSendFile?: (file: File, mimeType: string) => Promise<ChatAttachment>;
  /** 파일 전송 대상. null이면 대상 없음 안내를 띄운다. */
  fileTarget?: 'group' | 'friend' | null;
  /** 로그인 여부. 비로그인이면 파일 첨부 안내를 띄운다. */
  loggedIn?: boolean;
  /** 토스트 안내(파일 검증·전송 실패 등). */
  onNotice?: (msg: string) => void;
  /** 표시 그룹이 하나라도 켜져 있으면 채팅을 그 그룹들에 보낸다. */
  groupChatEnabled?: boolean;
  onGroupChat?: (text: string) => void;
  /** 기록 탭에서 보낸 말풍선. 무대가 뜨면 내 캐릭터 위에 보여준다. */
  pendingBubble?: { text: string; at: number } | null;
  onPendingBubbleConsumed?: () => void;
  /** 수신 이벤트 큐. 해당 멤버 말풍선/공/커지기로 재생하고 소비를 알린다. */
  incomingEvents?: IncomingStageEvent[];
  onIncomingEventConsumed?: (id: number) => void;
  groupName: string;
  quit: QuitStageProps;
  /** 심사 가이드 진행 중: 보행 감속 + 히트 영역 확대. */
  guideMode?: boolean;
  guideSignal?: GuideSignal | null;
}

export function Stage(props: StageProps) {
  const { prefs } = props;

  // 전원 같은 바닥선에 선다 (Sidey처럼 하단 가장자리 한 줄).
  const tableau: { x: number; dir: 1 | -1; mode: Mode; speed: number; lane: number }[] = [
    { x: 54, dir: 1, mode: 'walk', speed: 1.8, lane: 0 },
    { x: 72, dir: 1, mode: 'doze', speed: 1.62, lane: 0 },
    { x: 86, dir: -1, mode: 'sleep', speed: 1.5, lane: 0 },
    { x: 55, dir: 1, mode: 'idle', speed: 1.74, lane: 0 },
  ];

  // 내 미리보기 = 상대 시점 그대로. 서버에 저장된 문구(다른 기기
  // 자동 감지 포함)가 있으면 그걸, 없으면 웹에서 만든 문구를 쓴다.
  // 상위는 기본 표시, 세부는 눈을 뜬 경우에만 붙는다.
  const myDetail = props.activityDetailShare
    ? (props.serverActivity
        ? (props.serverActivityDetail ?? null)
        : buildActivityDetail(prefs))
    : null;
  const myActivityLink = props.activityShare
    ? detailLinkFor(
        myDetail,
        props.serverActivity ? props.serverActivityDetailUrl : prefs.musicUrl,
      )
    : null;
  const myActivity = (() => {
    const lines: string[] = [];
    lines.push(
      props.activityShare
        ? (composeActivityText(
            props.serverActivity ?? buildActivityText(prefs),
            myDetail,
          ) ?? '활동 비공개')
        : '활동 비공개',
    );
    if (props.effectivePresence !== 'online') lines.push(PRESENCE_LABEL[props.effectivePresence]);
    return lines.join('\n');
  })();

  const showCountChip =
    props.quit.shareCount && props.quit.quitCampaign && !props.quit.hide;
  const todayDateKey = todayKey(new Date(props.quit.nowMs));
  const defs: ActorDef[] = [
    {
      id: 'me',
      name: props.myLabel,
      resident: false,
      color: props.myColor,
      variant: prefs.variant,
      custom: props.myCustom ?? null,
      baseSize: 56,
      presence: props.effectivePresence,
      activityText: myActivity,
      activityLink: myActivityLink,
      chats: ['옆자리 지키는 중', '결정은 미루고, 옆자리는 지킨다'],
      countChip: showCountChip
        ? props.quit.todayCount === null
          ? '—'
          : `${props.quit.todayCount}개비`
        : undefined,
      statusEmoji: prefs.statusEmoji,
      startX: 12,
      startDir: 1,
      startMode:
        props.effectivePresence === 'offline'
          ? 'sleep'
          : props.effectivePresence === 'away'
            ? 'doze'
            : 'walk',
      speed: 2.04,
      lane: 0,
    },
    // 표시 켠 그룹의 실제 멤버가 보이면 테스트용 상주 주민은 숨긴다.
    ...((props.realMembers?.length ?? 0) > 0 ? [] : props.members).map((f, i): ActorDef => {
      const t = tableau[i] ?? tableau[0];
      // 주민 일과: 아침 스트레칭/점심 졸기/밤 잠자기가 자세에 반영된다.
      const routine = routinePose(new Date(props.quit.nowMs).getHours(), i);
      const lines = [
        `${f.statusEmoji} ${f.statusMessage}`,
        f.personality,
        `일과: ${f.routine}`,
      ];
      if (f.music) lines.push(`♪ ${f.music}`);
      return {
        id: `resident-${f.name}`,
        name: f.name,
        resident: true,
        color: f.color,
        variant: f.variant,
        baseSize: 56,
        presence: f.presence,
        activityText: lines.join('\n'),
        chats: f.chats,
        statusEmoji: f.statusEmoji,
        // 날짜 seed 배치: 그날의 자리가 조금씩 다르다(수집 요소 아님).
        startX: Math.min(96, Math.max(4, t.x + dailySpotOffset(todayDateKey, f.name))),
        startDir: t.dir,
        startMode:
          f.presence === 'offline' || routine === 'sleep'
            ? 'sleep'
            : f.presence === 'away' || routine === 'doze'
              ? 'doze'
              : routine === 'walk'
                ? 'walk'
                : 'idle',
        speed: t.speed,
        lane: t.lane,
      };
    }),
    ...(props.realMembers ?? []).map((m, i): ActorDef => ({
      id: `real-${m.id}`,
      name: m.name,
      resident: false,
      real: true,
      userId: m.id,
      groupId: m.groupId,
      groupName: m.groupName,
      color: m.color,
      variant: m.variant,
      custom: m.customCharacter ?? null,
      baseSize: 56,
      presence: m.presence,
      // 활동은 공유를 켠 멤버만, hover/이름표 탭 때만 보인다. 상위
      // 문구(예: "카카오톡 하는 중")에, 상대가 눈을 뜬 경우에만
      // 세부가 붙어 온다(groupLogic.memberActivity).
      activityText: m.activity ?? '',
      activityLink: m.activityLink,
      // 실제 멤버는 자동 말풍선을 만들지 않는다.
      chats: [],
      statusEmoji: '',
      startX: [30, 46, 62, 78, 38, 54, 70, 84][i % 8],
      startDir: i % 2 === 0 ? 1 : -1,
      startMode:
        m.presence === 'offline'
          ? 'sleep'
          : m.presence === 'away'
            ? 'doze'
            : i % 2 === 0
              ? 'walk'
              : 'idle',
      speed: 1.68,
      lane: 0,
    })),
  ];

  const stageRef = useRef<HTMLDivElement>(null);
  const nodeRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const runtimeRef = useRef<ActorRuntime[] | null>(null);
  if (runtimeRef.current === null) {
    const now = performance.now();
    const pins = loadPins();
    runtimeRef.current = defs.map((d, i) => ({
      x: pins[d.id]?.x ?? lastPosCache.get(d.id)?.x ?? d.startX,
      dir: d.startDir,
      mode: d.startMode,
      modeUntil: now + rand(7, 12) * 1000,
      // 시작하자마자 주민 말풍선을 띄우지 않는다(F). 첫 자율 말풍선도 늦춘다.
      bubble: null,
      bubbleUntil: 0,
      nextChatAt:
        now + rand(AMBIENT_FIRST_CHAT_MS[0], AMBIENT_FIRST_CHAT_MS[1]) + i * 8000,
      hop: 0,
      squashUntil: 0,
      growUntil: 0,
      laneOffset: pins[d.id]?.lane ?? lastPosCache.get(d.id)?.lane ?? 0,
      dragging: false,
      pinned: Boolean(pins[d.id]),
      free: false,
      anchorX: pins[d.id]?.x ?? d.startX,
      anchorLane: pins[d.id]?.lane ?? 0,
      freeTargetX: pins[d.id]?.x ?? d.startX,
      freePauseUntil: 0,
      turnCooldownUntil: 0,
      slide: null,
      overlapSince: 0,
      relocateCooldownUntil: 0,
      signatureUntil: 0,
      signature: null,
      signatureCooldownUntil:
        now + rand(SIGNATURE_COOLDOWN_MS[0], SIGNATURE_COOLDOWN_MS[1]) + i * 10000,
    }));
    // 저장된 고정 위치끼리 겹쳐 있거나 시작 위치가 겹치면, 순서대로
    // 겹치지 않는 가장 가까운 자리로 옮겨 시작한다(무대 폭은 추정값,
    // 이후 프레임의 분리 과정이 실제 폭으로 마저 맞춘다).
    const estWidth = Math.min(window.innerWidth, 480) - 32;
    const placed: CollisionBody[] = [];
    let pinsChanged = false;
    runtimeRef.current.forEach((actor, i) => {
      const halfWidth = axisCharPx(prefs.characterScale, prefs.stagePosition) / 2;
      const halfHeight = axisCharPx(prefs.characterScale, prefs.stagePosition) * 0.375;
      const spot = findNearestFreeSpot(
        { x: (actor.x / 100) * estWidth, y: actor.laneOffset, halfWidth, halfHeight },
        placed,
        { minX: halfWidth, maxX: estWidth - halfWidth, minY: 0, maxY: 400 },
      );
      actor.x = (spot.x / estWidth) * 100;
      actor.laneOffset = spot.y;
      actor.anchorX = actor.x;
      actor.anchorLane = spot.y;
      actor.freeTargetX = actor.x;
      if (actor.pinned) {
        pins[defs[i].id] = { x: actor.x, lane: actor.laneOffset };
        pinsChanged = true;
      }
      placed.push({
        x: spot.x,
        y: spot.y,
        halfWidth,
        halfHeight,
        mobility: 0,
        fixed: actor.pinned,
      });
    });
    if (pinsChanged) savePins(pins);
  }

  const [views, setViews] = useState<ActorView[]>(() =>
    runtimeRef.current!.map((a, i) => ({
      mode: a.mode,
      dir: a.dir,
      bubble: a.bubble,
      hop: a.hop,
      squash: false,
      grow: false,
      presence: defs[i].presence,
      pinned: a.pinned,
      nod: false,
      signature: null,
    })),
  );
  const viewKeyRef = useRef('');
  const [draft, setDraft] = useState('');
  const [sendingFile, setSendingFile] = useState(false);
  const [showStickers, setShowStickers] = useState(false);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [history, setHistory] = useState<ChatEntry[]>(() => loadChat());
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelPos, setPanelPos] = useState<PanelPos | null>(() => loadPanelPos());
  const panelRef = useRef<HTMLDivElement | null>(null);
  const panelDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  function clampPanelPos(pos: PanelPos): PanelPos {
    const rect = panelRef.current?.getBoundingClientRect();
    const width = rect?.width ?? Math.min(430, window.innerWidth - 16);
    const height = rect?.height ?? 240;
    return {
      x: Math.min(Math.max(8, pos.x), Math.max(8, window.innerWidth - width - 8)),
      y: Math.min(Math.max(8, pos.y), Math.max(8, window.innerHeight - height - 8)),
    };
  }
  function startPanelDrag(e: PointerEvent<HTMLDivElement>) {
    const rect = panelRef.current?.getBoundingClientRect();
    if (!rect) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    panelDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
    };
    setPanelPos(clampPanelPos({ x: rect.left, y: rect.top }));
  }
  function movePanelDrag(e: PointerEvent<HTMLDivElement>) {
    const drag = panelDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    setPanelPos(clampPanelPos({
      x: drag.originX + e.clientX - drag.startX,
      y: drag.originY + e.clientY - drag.startY,
    }));
  }
  function endPanelDrag(e: PointerEvent<HTMLDivElement>) {
    const drag = panelDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const next = clampPanelPos({
      x: drag.originX + e.clientX - drag.startX,
      y: drag.originY + e.clientY - drag.startY,
    });
    panelDragRef.current = null;
    setPanelPos(next);
    savePanelPos(next);
  }
  const [paceBubbleOpen, setPaceBubbleOpen] = useState(false);
  const [snapshotOpen, setSnapshotOpen] = useState(false);
  const [snapshotIncludePace, setSnapshotIncludePace] = useState(false);
  const [snapshotIncludeCount, setSnapshotIncludeCount] = useState(false);
  const [affinity, setAffinity] = useState<Affinity>(() => loadAffinity(todayKey()));
  const affinityRef = useRef(affinity);
  affinityRef.current = affinity;
  function bumpAffinity(kind: 'ball') {
    const next = recordAffinity(affinityRef.current, kind);
    affinityRef.current = next;
    setAffinity(next);
    saveAffinity(next);
  }
  const nodUntilRef = useRef(0);
  // +1 직후 주민 자율 말풍선·고유행동을 멈추는 구간 종료 시각(G).
  const plusQuietUntilRef = useRef(0);
  // 페이스메이커 런타임: 내 캐릭터에 결합된 그림자라 ActorRuntime을 쓰지 않는다.
  const paceRuntimeRef = useRef<{
    x: number;
    lane: number;
    dir: 1 | -1;
    mode: Mode | 'sit';
    initialized: boolean;
  }>({ x: 16, lane: 0, dir: 1, mode: 'idle', initialized: false });
  const paceNodeRef = useRef<HTMLDivElement | null>(null);
  const [paceView, setPaceView] = useState<{ mode: Mode | 'sit'; dir: 1 | -1 }>({
    mode: 'idle',
    dir: 1,
  });
  const paceViewKeyRef = useRef('');
  const [ball, setBall] = useState<{
    from: number;
    to: number;
    key: number;
    /** 주민이 받아 되던지는 공인지(되던진 공은 다시 되던지지 않는다). */
    returning?: boolean;
  } | null>(null);
  /** 눈덩이가 맞은 자리의 별 임팩트. 잠깐 떴다 사라진다. */
  const [impact, setImpact] = useState<{
    key: number;
    x: number;
    lane: number;
  } | null>(null);
  // 수신 이벤트는 한 번에 하나씩 순서대로 재생한다.
  const incomingQueueRef = useRef<IncomingStageEvent[]>([]);
  const incomingSeenRef = useRef<Set<number>>(new Set());
  const incomingBusyRef = useRef(false);
  const timersRef = useRef<number[]>([]);
  // 주민 반응은 한 번에 하나씩만: 입력 중 표시와 반응이 겹쳐 뜨지 않게 줄 세운다.
  const replyQueueRef = useRef<
    { replyText: () => string; kind: ChatEntry['kind'] }[]
  >([]);
  const replyBusyRef = useRef(false);
  const pressRef = useRef<{
    index: number;
    startedAt: number;
    startX: number;
    startY: number;
    moved: boolean;
    longFired: boolean;
    pinOnDrop: boolean;
    startLane: number;
    stillX: number;
    stillY: number;
    timer: number;
  } | null>(null);
  // 단일/더블 탭 판정 창(260ms): 내 캐릭터는 패널/커지기, 상대는 공/무시.
  const pendingTapRef = useRef<{ index: number; timer: number } | null>(null);
  const suppressClickRef = useRef(false);
  const photoFileRef = useRef<HTMLInputElement>(null);
  const documentFileRef = useRef<HTMLInputElement>(null);
  const attachButtonRef = useRef<HTMLButtonElement>(null);
  const attachMenuRef = useRef<HTMLDivElement>(null);
  const historyScrollRef = useRef<HTMLDivElement>(null);

  // raf 루프가 최신 props를 읽도록 ref에 보관한다.
  const liveRef = useRef({
    defs,
    prefs,
    quit: props.quit,
    myColor: props.myColor,
    guideMode: Boolean(props.guideMode),
    realMembers: props.realMembers ?? [],
    onRealInteract: props.onRealInteract,
    groupChatEnabled: Boolean(props.groupChatEnabled),
    onGroupChat: props.onGroupChat,
    onIncomingEventConsumed: props.onIncomingEventConsumed,
    onMyGrow: props.onMyGrow,
    onSendFile: props.onSendFile,
    fileTarget: props.fileTarget ?? null,
    loggedIn: Boolean(props.loggedIn),
    onNotice: props.onNotice,
  });
  liveRef.current = {
    defs,
    prefs,
    quit: props.quit,
    myColor: props.myColor,
    guideMode: Boolean(props.guideMode),
    realMembers: props.realMembers ?? [],
    onRealInteract: props.onRealInteract,
    groupChatEnabled: Boolean(props.groupChatEnabled),
    onGroupChat: props.onGroupChat,
    onIncomingEventConsumed: props.onIncomingEventConsumed,
    onMyGrow: props.onMyGrow,
    onSendFile: props.onSendFile,
    fileTarget: props.fileTarget ?? null,
    loggedIn: Boolean(props.loggedIn),
    onNotice: props.onNotice,
  };

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      if (pendingTapRef.current) window.clearTimeout(pendingTapRef.current.timer);
    };
  }, []);

  useEffect(() => {
    if (showHistory && historyScrollRef.current) {
      historyScrollRef.current.scrollTop = historyScrollRef.current.scrollHeight;
    }
  }, [showHistory, history.length]);

  function later(fn: () => void, ms: number) {
    const t = window.setTimeout(() => {
      // 완료된 타이머는 배열에서 제거해 무한히 쌓이지 않게 한다.
      timersRef.current = timersRef.current.filter((x) => x !== t);
      fn();
    }, ms);
    timersRef.current.push(t);
  }

  function sound(kind: 'send' | 'receive' | 'land' | 'ball') {
    const p = liveRef.current.prefs;
    if (!p.bubbleSound || p.quietMode) return;
    // 던지기·맞기 소리는 따로 끌 수 있다(기본 켜짐, 기존 소리 설정이 상위).
    if ((kind === 'ball' || kind === 'land') && !p.throwSound) return;
    playPop(p.soundVolume, kind);
  }

  /** 말풍선을 띄우고 실제 표시 시간(ms, 배율 적용)을 돌려준다. */
  function showBubble(i: number, bubble: Bubble, durationMs: number): number {
    const now = performance.now();
    if (bubble.origin !== 'ambient') {
      // 내 채팅·답장·입력 중·상호작용이 뜨면 떠 있던 자동 일상 말풍선은
      // 숨기고, 대화가 끝난 직후 바로 다시 뜨지 않게 다음 차례를 미룬다.
      runtimeRef.current!.forEach((other, j) => {
        if (j !== i && other.bubble?.origin === 'ambient') {
          other.bubble = null;
          other.nextChatAt = Math.max(other.nextChatAt, now + rand(8, 14) * 1000);
        }
      });
    }
    const actor = runtimeRef.current![i];
    const appliedMs = durationMs * liveRef.current.prefs.bubbleDurationScale;
    actor.bubble = bubble;
    actor.bubbleUntil = now + appliedMs;
    viewKeyRef.current = '';
    return appliedMs;
  }

  function addHistory(entry: Omit<ChatEntry, 'id' | 'at'>) {
    const full: ChatEntry = {
      ...entry,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      at: Date.now(),
    };
    setHistory((prev) => saveChat([...prev, full]));
  }

  /**
   * 주민의 짧은 반응: 입력 중 표시(…) 후 한 줄. 오프라인이면 반응 없음.
   * 빠르게 여러 번 보내도 입력 중 표시와 답장은 한 번에 하나씩만 뜬다.
   * 앞 답장 말풍선이 사라진 뒤에야 다음 입력 중 표시가 시작된다.
   */
  function scheduleReply(replyText: () => string, kind: ChatEntry['kind'] = 'text') {
    if (liveRef.current.defs[0].presence === 'offline') return;
    replyQueueRef.current.push({ replyText, kind });
    runNextReply();
  }

  function runNextReply() {
    if (replyBusyRef.current) return;
    const next = replyQueueRef.current.shift();
    if (!next) return;
    const { defs: liveDefs } = liveRef.current;
    const candidates =
      liveDefs[0].presence === 'offline'
        ? []
        : liveDefs
            .map((d, i) => ({ d, i }))
            .filter(({ d }) => d.resident && d.presence === 'online');
    if (candidates.length === 0) {
      replyQueueRef.current = [];
      return;
    }
    replyBusyRef.current = true;
    const { d: friend, i: friendIndex } = pick(candidates);
    later(() => {
      showBubble(friendIndex, { kind: 'typing', origin: 'typing', text: '…' }, 2600);
    }, 650);
    later(
      () => {
        const text = next.replyText();
        const isSticker = STICKERS.includes(text);
        const shownMs = showBubble(
          friendIndex,
          { kind: isSticker ? 'sticker' : 'chat', origin: 'reply', text },
          bubbleDurationMs(text),
        );
        runtimeRef.current![friendIndex].hop += 1;
        sound('receive');
        addHistory({
          from: friend.name,
          mine: false,
          kind: isSticker ? 'sticker' : next.kind === 'photo' ? 'text' : 'text',
          text,
        });
        later(() => {
          replyBusyRef.current = false;
          runNextReply();
        }, shownMs);
      },
      rand(1700, 2600),
    );
  }

  /** actor 인덱스가 실제 멤버면 전송 대상 정보를 돌려준다. */
  function realMemberAt(i: number): RealStageMember | null {
    const def = liveRef.current.defs[i];
    if (!def?.real || !def.userId) return null;
    return (
      liveRef.current.realMembers.find((m) => m.id === def.userId) ?? {
        id: def.userId,
        name: def.name,
        variant: def.variant,
        color: def.color,
        customCharacter: null,
        presence: def.presence,
        groupId: def.groupId ?? '',
        groupName: def.groupName ?? '',
        activity: null,
        activityLink: null,
      }
    );
  }

  function sendText(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    showBubble(0, { kind: 'chat', origin: 'mine', text }, bubbleDurationMs(text));
    runtimeRef.current![0].hop += 1;
    sound('send');
    addHistory({ from: '나', mine: true, kind: 'text', text });
    // 표시 그룹이 켜져 있으면 실제 그룹 채팅으로 보내고 주민 가짜 답장은 없다.
    if (liveRef.current.groupChatEnabled) liveRef.current.onGroupChat?.(text);
    else scheduleReply(() => residentReply(text));
  }

  // 기록 탭에서 보낸 말풍선: 무대로 돌아오면 내 캐릭터 위에 띄운다.
  // 기록 저장은 이미 끝났으니 여기서는 말풍선과 주민 반응만 맡는다.
  const pendingBubble = props.pendingBubble;
  const onPendingBubbleConsumed = props.onPendingBubbleConsumed;
  useEffect(() => {
    if (!pendingBubble) return;
    onPendingBubbleConsumed?.();
    if (Date.now() - pendingBubble.at > 30000) return;
    showBubble(0, { kind: 'chat', origin: 'mine', text: pendingBubble.text }, bubbleDurationMs(pendingBubble.text));
    if (runtimeRef.current?.[0]) runtimeRef.current[0].hop += 1;
    if (!liveRef.current.groupChatEnabled) scheduleReply(() => residentReply(pendingBubble.text));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingBubble]);

  function sendSticker(sticker: string) {
    setShowStickers(false);
    showBubble(0, { kind: 'sticker', origin: 'mine', text: sticker }, 3200);
    runtimeRef.current![0].hop += 1;
    sound('send');
    addHistory({ from: '나', mine: true, kind: 'sticker', text: sticker });
    if (liveRef.current.groupChatEnabled) liveRef.current.onGroupChat?.(sticker);
    else scheduleReply(() => pick(STICKER_REPLIES));
  }

  /**
   * + 버튼: 사진/파일 선택 메뉴를 연다. 비로그인/대상 없음 안내는
   * 메뉴를 열기 전에 기존 문구 그대로 먼저 띄우고 메뉴는 열지 않는다.
   * 열린 상태에서 다시 누르면 닫힌다.
   */
  function toggleAttachMenu() {
    if (attachMenuOpen) {
      setAttachMenuOpen(false);
      return;
    }
    if (!liveRef.current.loggedIn) {
      liveRef.current.onNotice?.(
        '파일을 보내려면 먼저 로그인해 주세요. 설정의 계정 탭에서 로그인할 수 있어요.',
      );
      return;
    }
    if (!liveRef.current.fileTarget) {
      liveRef.current.onNotice?.(
        '파일을 보낼 대상이 없어요. 그룹 표시를 켜거나 친구를 먼저 연결해 주세요.',
      );
      return;
    }
    setShowStickers(false);
    setAttachMenuOpen(true);
  }

  /** 메뉴에서 종류를 고르면 메뉴를 닫고 해당 입력의 선택창을 연다. */
  function pickAttachment(kind: 'photo' | 'file') {
    setAttachMenuOpen(false);
    (kind === 'photo' ? photoFileRef : documentFileRef).current?.click();
  }

  /**
   * 파일 첨부: 사진·영상/PDF/txt, 2MB 사전 검증 후 표시 그룹/친구에게 보낸다.
   * 비로그인/대상 없음이면 보내지 않고 안내만 띄운다(로컬 가짜 전송 없음).
   */
  async function sendAttachment(file: File) {
    const notice = (msg: string) => liveRef.current.onNotice?.(msg);
    const checked = validateAttachment({ name: file.name, type: file.type, size: file.size });
    if (!checked.ok) {
      notice(checked.reason);
      return;
    }
    if (!liveRef.current.loggedIn) {
      notice('파일을 보내려면 먼저 로그인해 주세요. 설정의 계정 탭에서 로그인할 수 있어요.');
      return;
    }
    if (!liveRef.current.fileTarget || !liveRef.current.onSendFile) {
      notice('파일을 보낼 대상이 없어요. 그룹 표시를 켜거나 친구를 먼저 연결해 주세요.');
      return;
    }
    setSendingFile(true);
    try {
      const attachment = await liveRef.current.onSendFile(file, checked.mimeType);
      showBubble(
        0,
        { kind: 'file', origin: 'mine', text: attachment.fileName, attachment },
        6500,
      );
      runtimeRef.current![0].hop += 1;
      sound('send');
      addHistory({
        from: '나',
        mine: true,
        kind: 'file',
        text: attachment.fileName,
        attachment,
      });
    } catch (e) {
      notice(e instanceof Error ? e.message : '파일을 보내지 못했어요. 연결을 확인해 주세요.');
    } finally {
      setSendingFile(false);
    }
  }

  /* ── 상호작용 ─────────────────────────────────────────────────── */


  /**
   * 내 캐릭터 더블탭 커지기: 내가 커지고, 로그인+표시 그룹/친구에게
   * grow 이벤트를 보내 상대 화면에서도 내가 커지게 한다.
   * 상대 캐릭터 더블탭은 커지기가 아니다(tapDecision에서 무시).
   */
  function growMe() {
    const actor = runtimeRef.current![0];
    actor.growUntil = performance.now() + 600;
    actor.hop += 1;
    viewKeyRef.current = '';
    liveRef.current.onMyGrow?.();
  }

  function throwBall(to: number) {
    const real = realMemberAt(to);
    if (real) {
      // 실제 멤버 탭: 공 애니메이션과 함께 서버 그룹 이벤트로 보낸다.
      liveRef.current.onRealInteract?.(real, 'ball');
    } else if (to !== 0) {
      // 주민에게 던진 공만 로컬 이벤트로 남긴다(문구 기록은 없음).
      recordInteraction({ type: 'ball', to: defs[to].id, origin: 'gesture' });
    }
    const from = to === 0 ? 1 : 0;
    if (!runtimeRef.current![from]) return;
    setBall({ from, to, key: Date.now() });
    sound('ball');
  }

  /**
   * 공이 맞았을 때: 애니메이션(움찔·깡총)과 소리만. 채팅/말풍선/기록
   * 문구는 만들지 않는다. 주민은 문구 없이 가끔 공을 되던진다.
   */
  function ballLanded(to: number, returning = false) {
    setBall(null);
    const hit = runtimeRef.current![to];
    if (hit) {
      const key = Date.now();
      setImpact({ key, x: hit.x, lane: hit.laneOffset });
      later(() => {
        setImpact((cur) => (cur?.key === key ? null : cur));
      }, 560);
    }
    if (to !== 0 && defs[to]?.resident) bumpAffinity('ball');
    const actor = runtimeRef.current![to];
    if (!actor) return;
    actor.squashUntil = performance.now() + 600;
    actor.hop += 1;
    if (actor.mode === 'sleep' || actor.mode === 'doze') {
      actor.mode = 'idle';
      actor.modeUntil = performance.now() + 3500;
    }
    sound('land');
    if (
      to !== 0 &&
      !returning &&
      defs[to]?.resident &&
      !liveRef.current.prefs.quietMode &&
      Math.random() < 0.72
    ) {
      later(() => {
        setBall({ from: to, to: 0, key: Date.now(), returning: true });
        sound('ball');
      }, 750);
    }
  }

  /** 활동 말풍선. hover(마우스)나 이름표 탭(모바일)에서만 본다. */
  function showActivity(i: number) {
    const text = defs[i].activityText;
    if (!text) return; // 활동 비공개/미공유면 아무것도 띄우지 않는다.
    const actor = runtimeRef.current![i];
    showBubble(
      i,
      { kind: 'activity', origin: 'interaction', text, link: defs[i].activityLink },
      3400,
    );
    actor.hop += 1;
    if (actor.mode === 'sleep' || actor.mode === 'doze') {
      actor.mode = 'idle';
      actor.modeUntil = performance.now() + 3000;
    }
  }

  function cancelPendingTap() {
    if (pendingTapRef.current) {
      window.clearTimeout(pendingTapRef.current.timer);
      pendingTapRef.current = null;
    }
  }

  /**
   * 판정 창 타이머. 두 번째 탭의 손가락이 아직 닿아 있으면 짧게 떼는지
   * (더블탭) 길게 누르는지(고정) 알 수 없어 판정을 미루고, 길게 누른
   * 것으로 확정되면 단일 탭 동작을 취소한다.
   */
  function armPendingTap(i: number, action: () => void, ms = TAP_WINDOW_MS): number {
    return window.setTimeout(() => {
      const press = pressRef.current;
      if (press && press.index === i && !press.moved) {
        if (performance.now() - press.startedAt >= LONG_PRESS_MS) {
          if (pendingTapRef.current?.index === i) pendingTapRef.current = null;
          return;
        }
        if (pendingTapRef.current?.index === i) {
          pendingTapRef.current.timer = armPendingTap(i, action, 80);
        }
        return;
      }
      if (pendingTapRef.current?.index === i) pendingTapRef.current = null;
      action();
    }, ms);
  }

  function tapActor(
    i: number,
    e?: { clientY: number; currentTarget: HTMLElement; target?: EventTarget | null },
  ) {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    // 이름표(캐릭터 위, 위쪽 가장자리에서는 아래) 탭은 활동 보기다.
    // 모바일에서 hover 대신 쓴다. 공 던지기/패널 열기와 겹치지 않게
    // 이름표 요소 자체를 눌렀을 때만 따로 판정한다.
    if (i !== 0 && e && prefs.showNameplate) {
      const target = e.target as HTMLElement | null | undefined;
      if (target?.closest?.('.actor-plates')) {
        cancelPendingTap();
        showActivity(i);
        return;
      }
    }
    const decision = tapDecision({
      index: i,
      pendingIndex: pendingTapRef.current?.index ?? null,
    });
    if (decision === 'ignore') {
      // 상대 더블탭: 커지기도, 공 중복 전송도 없이 무시한다.
      // 대기 중인 공은 그대로 한 번만 날아간다.
      return;
    }
    if (decision === 'grow-me') {
      cancelPendingTap();
      growMe();
      return;
    }
    if (decision === 'arm-me') {
      // 다른 상대에게 대기 중인 공이 있으면 먼저 던진다.
      if (pendingTapRef.current) {
        const prev = pendingTapRef.current.index;
        cancelPendingTap();
        throwBall(prev);
      }
      const actor = runtimeRef.current![0];
      if (actor.mode === 'sleep' || actor.mode === 'doze') {
        actor.mode = 'idle';
        actor.modeUntil = performance.now() + 3000;
      }
      // 단일 탭이면 판정 창 뒤에 기록/채팅 패널을 토글한다.
      pendingTapRef.current = {
        index: 0,
        timer: armPendingTap(0, () => setPanelOpen((v) => !v)),
      };
      return;
    }
    // arm-ball
    setPanelOpen(false);
    if (pendingTapRef.current && pendingTapRef.current.index !== 0) {
      // 다른 친구를 탭하면 앞 친구에게 던지던 공은 바로 던진다.
      const prev = pendingTapRef.current.index;
      cancelPendingTap();
      throwBall(prev);
    } else {
      // 내 캐릭터 단일 탭 대기는 취소한다(패널을 열지 않는다).
      cancelPendingTap();
    }
    pendingTapRef.current = {
      index: i,
      timer: armPendingTap(i, () => throwBall(i)),
    };
  }

  /**
   * +1: 개수 기록 + 끄덕임/김 흔들림. 패널은 열린 채 유지된다.
   * 직후 몇 초간 주민 자율 말풍선을 멈추고 떠 있던 것도 치워, 페이스메이커
   * 거리 이동 장면이 주인공이 되게 한다(G). 내 채팅·답장은 막지 않는다.
   */
  function pressPlus() {
    props.quit.onPlus();
    const now = performance.now();
    nodUntilRef.current = now + 720;
    plusQuietUntilRef.current = now + PLUS_QUIET_MS;
    runtimeRef.current?.forEach((actor, i) => {
      if (i > 0 && actor.bubble?.origin === 'ambient') {
        actor.bubble = null;
        actor.nextChatAt = Math.max(
          actor.nextChatAt,
          plusQuietUntilRef.current + rand(6000, 14000),
        );
      }
    });
    viewKeyRef.current = '';
  }

  // 수신 이벤트 재생: 토스트로 끝내지 않고 해당 실제 멤버의 말풍선/공/
  // 커지기로 보여준다. 무대 밖에 있다가 돌아와도 큐에 남은 순서대로 재생된다.
  useEffect(() => {
    for (const event of props.incomingEvents ?? []) {
      if (incomingSeenRef.current.has(event.id)) continue;
      incomingSeenRef.current.add(event.id);
      incomingQueueRef.current.push(event);
    }
    if (incomingBusyRef.current || incomingQueueRef.current.length === 0) return;
    const processNext = () => {
      const event = incomingQueueRef.current.shift();
      if (!event) {
        incomingBusyRef.current = false;
        return;
      }
      incomingBusyRef.current = true;
      liveRef.current.onIncomingEventConsumed?.(event.id);
      const index = liveRef.current.defs.findIndex(
        (d) => d.real && d.userId === event.fromId,
      );
      let waitMs = 900;
      if (event.type === 'chat' && event.body) {
        const text = event.body;
        if (index >= 0) {
          showBubble(
            index,
            { kind: 'chat', origin: 'reply', text },
            bubbleDurationMs(text),
          );
          runtimeRef.current![index].hop += 1;
        }
        sound('receive');
        addHistory({
          from: event.fromName,
          mine: false,
          kind: 'text',
          text,
        });
        waitMs = Math.min(2600, Math.max(1400, bubbleDurationMs(text)));
      } else if (event.type === 'ball') {
        // 공 수신: 애니메이션·소리만. 말풍선/기록/토스트 문구는 없다.
        if (index >= 0) {
          setBall({
            from: index,
            to: 0,
            key: Date.now() + event.id,
            returning: true,
          });
          sound('ball');
        }
        waitMs = 850;
      } else if (event.type === 'file' && event.attachment) {
        const attachment = event.attachment;
        if (index >= 0) {
          showBubble(
            index,
            { kind: 'file', origin: 'reply', text: attachment.fileName, attachment },
            8000,
          );
          runtimeRef.current![index].hop += 1;
        }
        sound('receive');
        addHistory({
          from: event.fromName,
          mine: false,
          kind: 'file',
          text: attachment.fileName,
          attachment,
        });
        waitMs = 1600;
      } else if (event.type === 'grow') {
        if (index >= 0) {
          const actor = runtimeRef.current![index];
          actor.growUntil = performance.now() + 600;
          actor.hop += 1;
          viewKeyRef.current = '';
        }
        waitMs = 1000;
      }
      later(processNext, waitMs);
    };
    processNext();
    // showBubble/addHistory/sound/later는 매 렌더 같은 동작을 한다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.incomingEvents]);

  // 미니 패널 바깥 클릭 닫힘. 내 캐릭터·패널·말하기 알약 안쪽은 제외.
  useEffect(() => {
    if (!panelOpen) return;
    const onDown = (e: globalThis.PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('.mini-panel, .actor-me, .chat-pill')) return;
      setPanelOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [panelOpen]);

  // 첨부 메뉴: 바깥 누르기·Escape로 닫고, 패널이 닫히면 함께 접는다.
  // + 버튼/메뉴 안쪽 누르기는 제외해 재클릭 토글이 그대로 동작한다.
  useEffect(() => {
    if (!panelOpen) setAttachMenuOpen(false);
  }, [panelOpen]);
  useEffect(() => {
    if (!attachMenuOpen) return;
    const onDown = (e: globalThis.PointerEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        (attachMenuRef.current?.contains(target) || attachButtonRef.current?.contains(target))
      ) {
        return;
      }
      setAttachMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setAttachMenuOpen(false);
      attachButtonRef.current?.focus();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [attachMenuOpen]);

  // 주민 생활: 옆에 앉으러 오기, 공 먼저 주워 오기, 시그니처 행동.
  // 전부 빈도 상한이 있고 조용히 모드에서는 완전히 멈춘다. 개수 기록과는
  // 연결되지 않는다(옆자리가 흡연 신호가 되지 않게).
  useEffect(() => {
    let cancelled = false;
    const timers: number[] = [];
    const schedule = (fn: () => void, ms: number) => {
      const t = window.setTimeout(() => {
        const idx = timers.indexOf(t);
        if (idx >= 0) timers.splice(idx, 1);
        fn();
      }, ms);
      timers.push(t);
    };
    const attempt = () => {
      if (cancelled) return;
      const actors = runtimeRef.current!;
      const me = actors[0];
      const quiet =
        liveRef.current.prefs.quietMode ||
        residentAmbientPaused(performance.now(), plusQuietUntilRef.current);
      if (!quiet && me && !me.dragging) {
        const candidates = liveRef.current.defs
          .map((d, i) => ({ d, i }))
          .filter(
            ({ d, i }) =>
              d.resident &&
              d.presence === 'online' &&
              !actors[i].pinned &&
              !actors[i].dragging &&
              !actors[i].free &&
              !actors[i].slide,
          );
        // 숨은 친밀감: 자주 던졌으면 주민이 공을 먼저 주워 온다.
        if (
          candidates.length > 0 &&
          residentFetchesBall(affinityRef.current) &&
          Math.random() < BALL_FETCH_CHANCE
        ) {
          const { i } = candidates[Math.floor(Math.random() * candidates.length)];
          // 공을 주워 오는 연출만. 말풍선 문구는 띄우지 않는다.
          schedule(() => {
            if (!cancelled) {
              setBall({ from: i, to: 0, key: Date.now(), returning: true });
              sound('ball');
            }
          }, 900);
        } else if (
          candidates.length > 0 &&
          Math.random() <
            sitBesideChance(affinityRef.current, todayKey()) * SIT_BESIDE_CHANCE_SCALE
        ) {
          // 오래 함께할수록 옆에 앉는 빈도가 조금 늘어난다(수치 비노출).
          const { i } = candidates[Math.floor(Math.random() * candidates.length)];
          const friend = actors[i];
          const width = stageWidthPx();
          const charPx = 56 * liveRef.current.prefs.characterScale;
          const offsetPct = ((charPx + 14) / width) * 100;
          const axis = axisBoundsPct(
            width,
            axisCharPx(liveRef.current.prefs.characterScale, liveRef.current.prefs.stagePosition),
          );
          let targetX = me.x - me.dir * offsetPct;
          if (targetX < axis.min + 2 || targetX > axis.max - 2) targetX = me.x + me.dir * offsetPct;
          targetX = Math.min(axis.max, Math.max(axis.min, targetX));
          const homeX = friend.x;
          const homeLane = friend.laneOffset;
          friend.modeUntil = performance.now() + 9000;
          slideToSpot(i, { x: (targetX / 100) * width, y: me.laneOffset }, width);
          schedule(() => {
            if (cancelled) return;
            if (!friend.pinned && !friend.dragging) {
              slideToSpot(i, { x: (homeX / 100) * stageWidthPx(), y: homeLane }, stageWidthPx());
            }
          }, 5200);
        }
      }
      schedule(attempt, RESIDENT_LIFE_ATTEMPT_MS);
    };
    schedule(attempt, RESIDENT_LIFE_FIRST_MS);

    // 시그니처 행동: 종류별(엎드리기·한 바퀴·기지개·숨기), 주민마다
    // 쿨다운이 있어 산만하지 않게, 조용히 모드에서는 완전히 멈춘다.
    const signatureTick = () => {
      if (cancelled) return;
      if (
        !liveRef.current.prefs.quietMode &&
        !residentAmbientPaused(performance.now(), plusQuietUntilRef.current)
      ) {
        const now = performance.now();
        const actors = runtimeRef.current!;
        const ready = liveRef.current.defs
          .map((d, i) => ({ d, i }))
          .filter(
            ({ d, i }) =>
              d.resident &&
              d.presence === 'online' &&
              !actors[i].pinned &&
              !actors[i].dragging &&
              !actors[i].slide &&
              actors[i].mode !== 'sleep' &&
              now >= actors[i].signatureCooldownUntil,
          );
        if (ready.length > 0 && Math.random() < SIGNATURE_CHANCE) {
          const { d, i } = ready[Math.floor(Math.random() * ready.length)];
          actors[i].signature = SIGNATURE_BY_VARIANT[d.variant];
          actors[i].signatureUntil = now + 1700;
          actors[i].signatureCooldownUntil =
            now + rand(SIGNATURE_COOLDOWN_MS[0], SIGNATURE_COOLDOWN_MS[1]);
          viewKeyRef.current = '';
        }
      }
      schedule(signatureTick, SIGNATURE_TICK_MS);
    };
    schedule(signatureTick, SIGNATURE_TICK_MS);
    return () => {
      cancelled = true;
      timers.forEach((t) => window.clearTimeout(t));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 심사 동선 가이드 신호: 실제 UI 동작으로 연결한다.
  const guideNonceRef = useRef(0);
  useEffect(() => {
    const signal = props.guideSignal;
    if (!signal || signal.nonce === guideNonceRef.current) return;
    guideNonceRef.current = signal.nonce;
    if (signal.action === 'pace') setPaceBubbleOpen(true);
    if (signal.action === 'plus') setPanelOpen(true);
  }, [props.guideSignal]);

  /* ── 충돌 회피 ──────────────────────────────────────────────────
   * 몸통 최소 간격·분리 힘·방향 전환 판단은 collision.ts 순수 함수가
   * 맡고, 여기서는 무대 좌표(x %, laneOffset px)를 px 몸통으로 바꿔
   * 건네고 결과를 반영한다. 고정·드래그·자리 이동 중은 fixed 장애물,
   * 자는/쉬는 캐릭터는 mobility가 낮아 상대가 비켜간다. */

  /** 가장자리를 따라가는 축의 길이(px). 좌/우 가장자리면 무대 높이다. */
  function stageWidthPx(): number {
    const edge = liveRef.current.prefs.stagePosition;
    if (edge === 'left' || edge === 'right') {
      return stageRef.current?.clientHeight ?? 640;
    }
    return stageRef.current?.clientWidth ?? Math.min(window.innerWidth, 480) - 32;
  }

  /** 가장자리와 수직인 축의 길이(px). */
  function stagePerpPx(): number {
    const edge = liveRef.current.prefs.stagePosition;
    if (edge === 'left' || edge === 'right') {
      return stageRef.current?.clientWidth ?? 390;
    }
    return stageRef.current?.clientHeight ?? 640;
  }

  function boundsFor(width: number, floorOnly = false): CollisionBounds {
    const scale = liveRef.current.prefs.characterScale;
    const edge = liveRef.current.prefs.stagePosition;
    const half = axisCharPx(scale, edge) / 2;
    // 보이지 않는 벽 없음: 몸통이 양쪽 끝에 딱 붙는 지점까지, 레인은
    // 반대쪽 가장자리에 딱 붙는 지점까지 전부 허용한다.
    return {
      minX: half,
      maxX: Math.max(half, width - half),
      minY: 0,
      maxY: floorOnly ? 0 : laneBoundsPx(stagePerpPx(), laneCharPx(scale, edge)).max,
    };
  }

  function bodyFor(
    actor: ActorRuntime,
    def: ActorDef,
    width: number,
    scale: number,
  ): CollisionBody {
    const size = axisCharPx(scale, liveRef.current.prefs.stagePosition);
    const walking =
      actor.mode === 'walk' && !actor.pinned && !actor.dragging && !actor.slide;
    return {
      x: (actor.x / 100) * width,
      y: actor.laneOffset,
      halfWidth: size / 2,
      halfHeight: size * 0.375,
      mobility:
        actor.pinned || actor.dragging || actor.slide
          ? 0
          : actor.mode === 'walk'
            ? 1
            : actor.mode === 'idle'
              ? 0.25
              : 0,
      fixed: Boolean(actor.pinned || actor.slide),
      vx: walking ? actor.dir * def.speed * (actor.free ? 0.55 : 1) * (width / 100) : 0,
    };
  }

  function bodiesNow(
    width: number,
    scale: number,
    defsList: ActorDef[],
  ): CollisionBody[] {
    return runtimeRef.current!.map((actor, i) => bodyFor(actor, defsList[i], width, scale));
  }

  /** 놓으려는 자리(px)가 겹치면 겹치지 않는 가장 가까운 자리를 돌려준다. */
  function resolveDropSpot(
    i: number,
    candidate: { x: number; y: number },
    floorOnly: boolean,
  ): { x: number; y: number } {
    const width = stageWidthPx();
    const scale = liveRef.current.prefs.characterScale;
    const bodies = bodiesNow(width, scale, liveRef.current.defs);
    const mine = bodies[i];
    return findNearestFreeSpot(
      { ...candidate, halfWidth: mine.halfWidth, halfHeight: mine.halfHeight },
      bodies.filter((_, j) => j !== i && !runtimeRef.current![j].dragging),
      boundsFor(width, floorOnly),
    );
  }

  /**
   * 빈 자리로 부드럽게 이동시킨다. 이미 그 자리면 바로 맞추고 false,
   * 이동이 필요하면 slide를 걸고 true를 돌려준다.
   */
  function slideToSpot(
    i: number,
    spot: { x: number; y: number },
    width: number,
    after?: 'pin' | 'walk',
    walk = false,
  ): boolean {
    const actor = runtimeRef.current![i];
    const dxPx = spot.x - (actor.x / 100) * width;
    const dyPx = spot.y - actor.laneOffset;
    if (Math.hypot(dxPx, dyPx) <= 1.5) {
      actor.slide = null;
      actor.x = (spot.x / width) * 100;
      actor.laneOffset = spot.y;
      return false;
    }
    if (Math.abs(dxPx) > 4) actor.dir = dxPx > 0 ? 1 : -1;
    actor.slide = { x: (spot.x / width) * 100, lane: spot.y, after, walk };
    return true;
  }

  /**
   * 위치 버튼: 모든 고정을 풀고(저장값 포함) 자유 이동 앵커도 해제해
   * 전원이 선택한 가장자리의 간격 둔 자리로 걸어간다.
   * 현재 축 좌표 순으로 자리를 배정해 서로 교차하지 않는다.
   */
  function gatherToEdge() {
    savePins({});
    const width = stageWidthPx();
    const actors = runtimeRef.current!;
    const axis = axisBoundsPct(
      width,
      axisCharPx(liveRef.current.prefs.characterScale, liveRef.current.prefs.stagePosition),
    );
    const slots = gatherSlots(
      actors.map((a) => a.x),
      axis.min,
      axis.max,
    );
    actors.forEach((actor, i) => {
      const slot = slots[i];
      actor.pinned = false;
      actor.free = false;
      actor.dragging = false;
      actor.anchorX = slot;
      actor.anchorLane = 0;
      actor.freeTargetX = slot;
      actor.freePauseUntil = 0;
      actor.overlapSince = 0;
      if (!slideToSpot(i, { x: (slot / 100) * width, y: 0 }, width, 'walk', true)) {
        actor.mode = 'walk';
        actor.modeUntil = performance.now() + 8000;
      }
    });
    viewKeyRef.current = '';
  }

  const gatherNonceRef = useRef(prefs.stageGatherNonce);
  useEffect(() => {
    // 설정에서 위치 버튼을 누르고 돌아온 경우
    if (consumeStageGather()) gatherToEdge();
    // 마운트 시 한 번만. gatherToEdge는 렌더마다 새로 만들어지지만 동작은 같다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (gatherNonceRef.current !== prefs.stageGatherNonce) {
      gatherNonceRef.current = prefs.stageGatherNonce;
      consumeStageGather();
      gatherToEdge();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.stageGatherNonce]);

  function togglePin(i: number) {
    const actor = runtimeRef.current![i];
    const width = stageWidthPx();
    if (actor.pinned) {
      actor.pinned = false;
      actor.free = false;
      const pins = loadPins();
      delete pins[defs[i].id];
      savePins(pins);
      // 바닥으로 내려앉되, 아래에 다른 캐릭터가 있으면 겹치지 않는
      // 가장 가까운 바닥 자리로 비켜 내려간다.
      const spot = resolveDropSpot(i, { x: (actor.x / 100) * width, y: 0 }, true);
      if (slideToSpot(i, spot, width, 'walk')) {
        actor.mode = 'idle';
      } else {
        actor.mode = 'walk';
        actor.modeUntil = performance.now() + 8000;
      }
    } else {
      // 고정할 자리가 겹쳐 있으면 빈 자리로 밀려난 뒤 그 자리에 고정된다.
      const spot = resolveDropSpot(
        i,
        { x: (actor.x / 100) * width, y: actor.laneOffset },
        false,
      );
      if (slideToSpot(i, spot, width, 'pin')) {
        actor.mode = 'idle';
      } else {
        pinAt(i);
        return;
      }
    }
    viewKeyRef.current = '';
  }

  function pinAt(i: number) {
    const actor = runtimeRef.current![i];
    actor.pinned = true;
    actor.free = false;
    actor.mode = 'idle';
    actor.modeUntil = performance.now() + 60_000;
    const pins = loadPins();
    pins[defs[i].id] = { x: actor.x, lane: actor.laneOffset };
    savePins(pins);
    // 고정 표시는 이름표의 작은 핀 선 아이콘만. 문구 말풍선은 띄우지 않는다.
    viewKeyRef.current = '';
  }

  function onPointerDown(i: number, e: PointerEvent<HTMLButtonElement>) {
    runtimeRef.current![i].slide = null;
    // 길게 누르기는 내 캐릭터·상대 캐릭터 모두 내 화면에서만 고정/해제다.
    // 드래그와 충돌하지 않게, 움직이면 타이머를 다시 재고 드래그 중
    // 멈춰서 꾹 누르면 놓을 때 고정/해제를 예약한다.
    const armLongPress = (): number => {
      return window.setTimeout(() => {
        const press = pressRef.current;
        if (!press || press.index !== i) return;
        press.longFired = true;
        suppressClickRef.current = true;
        if (navigator.vibrate) navigator.vibrate(12);
        const decision = longPressDecision({
          moved: press.moved,
          pinned: runtimeRef.current![i].pinned,
        });
        if (decision !== 'still-hold') {
          // 드래그 중 멈춰서 꾹 눌렀다: 놓으면 그 자리에 고정/해제
          press.pinOnDrop = decision === 'pin-on-drop';
          // 고정 예약 표시는 이름표 핀 아이콘으로만. 문구 말풍선은 띄우지 않는다.
        } else {
          togglePin(i);
        }
      }, LONG_PRESS_MS);
    };
    pressRef.current = {
      index: i,
      startedAt: performance.now(),
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      longFired: false,
      pinOnDrop: false,
      startLane: runtimeRef.current![i].laneOffset,
      stillX: e.clientX,
      stillY: e.clientY,
      timer: armLongPress(),
    };
    (pressRef.current as { arm?: () => number }).arm = armLongPress;
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onPointerMove(i: number, e: PointerEvent<HTMLButtonElement>) {
    const press = pressRef.current;
    if (!press || press.index !== i) return;
    const dx = e.clientX - press.startX;
    const dy = e.clientY - press.startY;
    if (!press.moved && Math.hypot(dx, dy) > 12) {
      press.moved = true;
      if (pendingTapRef.current?.index === i) cancelPendingTap();
      window.clearTimeout(press.timer);
      runtimeRef.current![i].dragging = true;
      press.stillX = e.clientX;
      press.stillY = e.clientY;
      press.timer = (press as { arm?: () => number }).arm?.() ?? 0;
    }
    if (press.moved) {
      const rect = stageRef.current?.getBoundingClientRect();
      if (!rect) return;
      const actor = runtimeRef.current![i];
      const edge = liveRef.current.prefs.stagePosition;
      const axisDelta = edge === 'left' || edge === 'right' ? dy : dx;
      const laneDelta =
        edge === 'bottom' ? -dy : edge === 'top' ? dy : edge === 'left' ? dx : -dx;
      const axisPos =
        edge === 'left' || edge === 'right'
          ? ((e.clientY - rect.top) / rect.height) * 100
          : ((e.clientX - rect.left) / rect.width) * 100;
      // 클램프는 잘림 방지 최소만: 몸통이 끝에 딱 붙는 지점까지 가고,
      // 이름표·말풍선은 shift와 위/아래 전환으로 잘리지 않는다.
      // 끝 근처(10px 이내)에 놓으면 끝에 딱 붙는다.
      const scale = liveRef.current.prefs.characterScale;
      const axisLen = edge === 'left' || edge === 'right' ? rect.height : rect.width;
      const perpLen = edge === 'left' || edge === 'right' ? rect.width : rect.height;
      const axis = axisBoundsPct(axisLen, axisCharPx(scale, edge));
      const lane = laneBoundsPx(perpLen, laneCharPx(scale, edge));
      actor.x = snapClamp(axisPos, axis.min, axis.max, (10 / axisLen) * 100);
      actor.laneOffset = snapClamp(press.startLane + laneDelta, lane.min, lane.max, 10);
      actor.dir = axisDelta >= 0 ? 1 : -1;
      if (Math.hypot(e.clientX - press.stillX, e.clientY - press.stillY) > 14) {
        press.stillX = e.clientX;
        press.stillY = e.clientY;
        window.clearTimeout(press.timer);
        if (!press.longFired) press.timer = (press as { arm?: () => number }).arm?.() ?? 0;
      }
    }
  }

  function onPointerUp(i: number) {
    const press = pressRef.current;
    if (!press || press.index !== i) return;
    window.clearTimeout(press.timer);
    if (!press.moved && performance.now() - press.startedAt >= LONG_PRESS_MS) {
      // 길게 눌러 고정/해제했으면 놓을 때 탭(공/패널)도 실행하지 않는다.
      suppressClickRef.current = true;
      if (pendingTapRef.current?.index === i) cancelPendingTap();
    }
    if (press.moved) {
      suppressClickRef.current = true;
      const actor = runtimeRef.current![i];
      actor.dragging = false;
      const width = stageWidthPx();
      const px = (actor.x / 100) * width;
      const drop = dropDecision({
        pinOnDrop: press.pinOnDrop,
        pinned: actor.pinned,
        laneOffset: actor.laneOffset,
      });
      if (drop === 'pin') {
        // 고정 중 옮겼거나 드래그 중 꾹 눌렀으면 그 자리에 고정(갱신).
        // 다른 캐릭터 위에 놓았으면 빈 자리로 밀려난 뒤 고정된다.
        const spot = resolveDropSpot(i, { x: px, y: actor.laneOffset }, false);
        if (slideToSpot(i, spot, width, 'pin')) actor.mode = 'idle';
        else pinAt(i);
      } else if (drop === 'free') {
        // 바닥에서 떨어진 곳에 놓으면 그 근처를 맴돈다. 겹쳐 놓았으면
        // 빈 자리로 밀려나 그곳이 맴도는 중심이 된다.
        const spot = resolveDropSpot(i, { x: px, y: actor.laneOffset }, false);
        actor.free = true;
        actor.anchorX = (spot.x / width) * 100;
        actor.anchorLane = spot.y;
        actor.freeTargetX = actor.anchorX;
        actor.freePauseUntil = performance.now() + 1500;
        actor.mode = 'idle';
        actor.modeUntil = performance.now() + 60_000;
        slideToSpot(i, spot, width);
      } else {
        // 바닥 근처에 놓으면 겹치지 않는 가장 가까운 바닥 자리로
        // 부드럽게 내려앉는다.
        const spot = resolveDropSpot(i, { x: px, y: 0 }, true);
        actor.free = false;
        actor.mode = 'idle';
        actor.modeUntil = performance.now() + 4000;
        slideToSpot(i, spot, width);
      }
    }
    pressRef.current = null;
  }

  /* ── 무대 루프 ────────────────────────────────────────────────── */

  useEffect(() => {
    let raf = 0;
    let last = performance.now();

    const nextMode = (actor: ActorRuntime, def: ActorDef): { mode: Mode; seconds: number } => {
      if (def.presence === 'offline') return { mode: 'sleep', seconds: 30 };
      // 주민 일과: 밤에는 자고, 점심에는 졸고, 아침에는 기지개(시그니처) 후 걷는다.
      if (def.resident && def.presence === 'online') {
        const routine = routinePose(new Date().getHours(), def.name.length);
        if (routine === 'sleep') return { mode: 'sleep', seconds: rand(14, 22) };
        if (routine === 'doze' && Math.random() < 0.6) return { mode: 'doze', seconds: rand(6, 10) };
        if (routine === 'stretch' && actor.mode !== 'walk') {
          actor.signature = 'stretch';
          actor.signatureUntil = performance.now() + 1700;
          return { mode: 'walk', seconds: rand(6, 11) };
        }
      }
      if (def.presence === 'away') {
        return actor.mode === 'doze'
          ? { mode: 'sleep', seconds: rand(8, 13) }
          : { mode: 'doze', seconds: rand(7, 11) };
      }
      switch (actor.mode) {
        case 'walk':
          if (def.resident && Math.random() < 0.28) return { mode: 'doze', seconds: rand(5, 8) };
          return Math.random() < 0.55
            ? { mode: 'idle', seconds: rand(2.5, 4.5) }
            : { mode: 'walk', seconds: rand(6, 11) };
        case 'idle':
          if (def.resident && Math.random() < 0.22) return { mode: 'doze', seconds: rand(5, 8) };
          return { mode: 'walk', seconds: rand(6, 11) };
        case 'doze':
          return Math.random() < 0.5
            ? { mode: 'sleep', seconds: rand(8, 13) }
            : { mode: 'walk', seconds: rand(6, 10) };
        case 'sleep':
          return Math.random() < 0.5
            ? { mode: 'idle', seconds: rand(2.5, 4) }
            : { mode: 'walk', seconds: rand(6, 11) };
      }
    };

    // 내 상태가 바뀌는 순간 자세도 바로 바꾼다(졸다 깨는 데 수 초 걸리지 않게).
    const prevMyPresence: { value: Presence | null } = { value: null };

    const frame = (now: number) => {
      const dt = Math.min(now - last, 50) / 1000;
      last = now;
      const actors = runtimeRef.current!;
      const { defs: liveDefs, prefs: p } = liveRef.current;
      const reduced =
        p.reduceMotion ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const stageWidth = stageWidthPx();
      const scale = p.characterScale;
      const bounds = boundsFor(stageWidth);
      const axis = axisBoundsPct(stageWidth, axisCharPx(scale, p.stagePosition));
      const laneMax = laneBoundsPx(stagePerpPx(), laneCharPx(scale, p.stagePosition)).max;
      // 이름표 간격: 이름표가 켜져 있으면 그 너비만큼, 꺼져 있으면 몸통+여유.
      const softDistance = p.showNameplate && !reduced ? 82 : 56 * scale + 20;

      // 만료된 말풍선을 먼저 치워야 자동 말풍선 차례 판단이 정확하다.
      actors.forEach((actor) => {
        if (actor.bubble && now >= actor.bubbleUntil) actor.bubble = null;
        if (actor.signature && now >= actor.signatureUntil) actor.signature = null;
      });

      // 1단계: 각자 의도대로 움직인다. 걷는 캐릭터는 앞을 보고
      // 마주치면 방향을 바꾸거나 멈춰서 비켜간다(steer).
      const bodiesBefore = bodiesNow(stageWidth, scale, liveDefs);
      actors.forEach((actor, i) => {
        const def = liveDefs[i];
        if (!def) return;
        // 내 캐릭터(defs[0])의 presence는 이미 유효 상태(자동/수동)다.
        const presence: Presence = def.presence;
        (actor as ActorRuntime & { presenceNow?: Presence }).presenceNow = presence;
        if (i === 0 && prevMyPresence.value !== presence) {
          const first = prevMyPresence.value === null;
          prevMyPresence.value = presence;
          if (!first && !actor.dragging && !actor.slide && !actor.free) {
            if (presence === 'online' && (actor.mode === 'doze' || actor.mode === 'sleep')) {
              actor.mode = 'idle';
              actor.modeUntil = now + rand(2.5, 4.5) * 1000;
            } else if (presence === 'away' && (actor.mode === 'walk' || actor.mode === 'idle')) {
              actor.mode = 'doze';
              actor.modeUntil = now + rand(7, 11) * 1000;
            } else if (presence === 'offline' && actor.mode !== 'sleep') {
              actor.mode = 'sleep';
              actor.modeUntil = now + 30_000;
            }
          }
        }
        // 실제 멤버 자세는 서버 presence를 따른다(오프라인=잠, 자리비움=졸기).
        if (def.real && !actor.dragging && !actor.slide && !actor.free) {
          if (presence === 'offline' && actor.mode !== 'sleep') {
            actor.mode = 'sleep';
            actor.modeUntil = now + 30_000;
          } else if (
            presence === 'away' &&
            (actor.mode === 'walk' || actor.mode === 'idle')
          ) {
            actor.mode = 'doze';
            actor.modeUntil = now + rand(7, 11) * 1000;
          } else if (
            presence === 'online' &&
            (actor.mode === 'doze' || actor.mode === 'sleep')
          ) {
            actor.mode = 'idle';
            actor.modeUntil = now + rand(2.5, 4.5) * 1000;
          }
        }
        const others = bodiesBefore.filter((_, j) => j !== i && !actors[j].dragging);

        if (!actor.dragging) {
          // 화면 크기 변화·구 저장 위치도 밀착 범위 안으로 맞춘다.
          actor.x = Math.min(axis.max, Math.max(axis.min, actor.x));
          actor.laneOffset = Math.min(laneMax, Math.max(0, actor.laneOffset));
        }
        if (actor.dragging) {
          // 드래그 중에는 손가락이 위치를 정하고, 다른 캐릭터와의
          // 겹침 판단에서는 제외한다(들어 올린 상태). 놓는 순간
          // 겹치지 않는 가장 가까운 자리로 밀려난다.
        } else if (actor.slide) {
          // 겹치지 않는 자리로 부드럽게 밀려나는 중(속도 상한 + 감쇠).
          // 위치 버튼으로 모일 때는 걷는 모습으로 일정하게 걸어간다.
          const slide = actor.slide;
          actor.mode = slide.walk ? 'walk' : 'idle';
          const dxPx = ((slide.x - actor.x) / 100) * stageWidth;
          const dyPx = slide.lane - actor.laneOffset;
          if (Math.abs(dxPx) > 4) actor.dir = dxPx > 0 ? 1 : -1;
          const dist = Math.hypot(dxPx, dyPx);
          const step = reduced
            ? dist
            : slide.walk
              ? Math.min(dist, Math.max(110 * dt, dist * (1 - Math.exp(-dt * 2.4))))
              : Math.min(dist, Math.max(300 * dt, dist * (1 - Math.exp(-dt * 9))));
          if (dist <= 0.6 || step >= dist) {
            actor.x = slide.x;
            actor.laneOffset = slide.lane;
            actor.slide = null;
            if (slide.after === 'pin') {
              actor.pinned = true;
              actor.free = false;
              actor.modeUntil = now + 60_000;
              const pins = loadPins();
              pins[def.id] = { x: actor.x, lane: actor.laneOffset };
              savePins(pins);
            } else if (slide.after === 'walk') {
              actor.mode = 'walk';
              actor.modeUntil = now + 8000;
            }
          } else {
            actor.x += ((dxPx * step) / dist / stageWidth) * 100;
            actor.laneOffset += (dyPx * step) / dist;
          }
        } else if (actor.pinned) {
          actor.mode =
            presence === 'offline' ? 'sleep' : presence === 'away' ? 'doze' : 'idle';
        } else if (actor.free) {
          // 바닥에서 떨어진 곳 근처를 천천히 맴돈다
          if (now >= actor.freePauseUntil) {
            const dx = actor.freeTargetX - actor.x;
            if (Math.abs(dx) < 0.4) {
              // 다음 목표는 다른 캐릭터와 겹치지 않는 자리로 고른다.
              let target = actor.x;
              for (let attempt = 0; attempt < 4; attempt++) {
                const candidate = Math.min(
                  axis.max,
                  Math.max(axis.min, actor.anchorX + rand(-9, 9)),
                );
                const candidateBody: CollisionBody = {
                  ...bodiesBefore[i],
                  x: (candidate / 100) * stageWidth,
                  y: actor.anchorLane,
                };
                target = candidate;
                if (!others.some((other) => isOverlapping(candidateBody, other))) break;
              }
              actor.freeTargetX = target;
              actor.freePauseUntil = now + rand(1.5, 4) * 1000;
              actor.mode = 'idle';
            } else if (!reduced) {
              actor.mode = 'walk';
              actor.dir = dx > 0 ? 1 : -1;
              const speedPx = def.speed * 0.55 * (stageWidth / 100);
              const decision = steer(
                { ...bodiesBefore[i], dir: actor.dir, speedPx },
                others,
                bounds,
                { softDistance, canTurn: now >= actor.turnCooldownUntil },
              );
              if (decision.action === 'go') {
                actor.x += actor.dir * def.speed * 0.55 * decision.speedScale * dt;
              } else {
                // 앞이 막혔다: 잠시 쉬고 반대쪽을 새 목표로 삼는다.
                if (decision.action === 'turn') actor.turnCooldownUntil = now + 900;
                actor.freePauseUntil = now + rand(1.2, 2.4) * 1000;
                actor.freeTargetX = Math.min(
                  axis.max,
                  Math.max(
                    axis.min,
                    actor.anchorX + (actor.x >= actor.anchorX ? -rand(4, 9) : rand(4, 9)),
                  ),
                );
                actor.mode = 'idle';
              }
            }
            actor.laneOffset +=
              (actor.anchorLane + Math.sin(now / 900 + i) * 3 - actor.laneOffset) * dt * 2;
            actor.laneOffset = Math.min(laneMax, Math.max(0, actor.laneOffset));
          } else {
            actor.mode = 'idle';
          }
        } else {
          if (presence === 'offline' && actor.mode !== 'sleep') {
            actor.mode = 'sleep';
            actor.modeUntil = now + 30_000;
          } else if (presence === 'away' && actor.mode === 'walk') {
            actor.mode = 'doze';
            actor.modeUntil = now + rand(7, 11) * 1000;
          } else if (now >= actor.modeUntil) {
            const next = nextMode(actor, { ...def, presence });
            if (next.mode === 'walk' && actor.mode !== 'walk' && Math.random() < 0.4) {
              actor.dir = actor.dir === 1 ? -1 : 1;
            }
            actor.mode = next.mode;
            actor.modeUntil = now + next.seconds * 1000;
          }

          if (actor.mode === 'walk' && !reduced) {
            // 심사 가이드 중에는 보행을 늦춰 클릭하기 쉽게 한다.
            const speedFactor = liveRef.current.guideMode ? 0.4 : 1;
            const speedPx = def.speed * speedFactor * (stageWidth / 100);
            const decision = steer(
              { ...bodiesBefore[i], dir: actor.dir, speedPx },
              others,
              bounds,
              { softDistance, canTurn: now >= actor.turnCooldownUntil },
            );
            if (decision.action === 'turn') {
              actor.dir = actor.dir === 1 ? -1 : 1;
              actor.turnCooldownUntil = now + 900;
              actor.x += actor.dir * def.speed * speedFactor * dt;
            } else if (decision.action === 'wait') {
              // 돌 공간이 없거나 쿨다운 중: 멈춰서 비켜간다.
              actor.mode = 'idle';
              actor.modeUntil = now + rand(1.2, 2.2) * 1000;
            } else {
              actor.x += actor.dir * def.speed * speedFactor * decision.speedScale * dt;
            }
            if (actor.x <= axis.min) {
              actor.x = axis.min;
              actor.dir = 1;
            } else if (actor.x >= axis.max) {
              actor.x = axis.max;
              actor.dir = -1;
            }
          }
        }

        if (
          // 실제 멤버는 자동 일상 말풍선을 만들지 않는다.
          !def.real &&
          !p.quietMode &&
          !residentAmbientPaused(now, plusQuietUntilRef.current) &&
          !actor.bubble &&
          !actor.slide &&
          !actor.dragging &&
          presence === 'online' &&
          (actor.mode === 'walk' || actor.mode === 'idle') &&
          now >= actor.nextChatAt
        ) {
          if (canShowAmbientBubble(actors.map((a) => a.bubble?.origin ?? null))) {
            // 무대가 비어 있을 때만: 자동 말풍선은 동시에 최대 1개.
            // 한마디는 시간대·요일·최근 상호작용 기반(개수 언급 없음).
            const nowDate = new Date();
            actor.bubble = {
              kind: 'chat',
              origin: 'ambient',
              text: def.resident
                ? residentLine({
                    name: def.name,
                    date: nowDate,
                    dateKey: todayKey(nowDate),
                    recentInteraction:
                      nowDate.getTime() - affinityRef.current.lastInteractionAt < 10 * 60_000
                        ? affinityRef.current.lastInteraction
                        : null,
                    familiar: isFamiliar(affinityRef.current),
                  })
                : pick(def.chats),
            };
            actor.bubbleUntil = now + 3800 * p.bubbleDurationScale;
            actor.nextChatAt =
              now + rand(AMBIENT_CHAT_INTERVAL_MS[0], AMBIENT_CHAT_INTERVAL_MS[1]);
          } else {
            // 내 채팅·답장·입력 중이나 다른 자동 말풍선이 떠 있으면 미룬다.
            actor.nextChatAt = now + rand(4, 9) * 1000;
          }
        }
      });

      // 2단계: 분리. 부드러운 힘으로 이름표 간격을 벌리고, projection으로
      // 몸통 최소 간격을 보장한다. 고정·자는 캐릭터는 밀리지 않는다.
      const bodiesNowList = bodiesNow(stageWidth, scale, liveDefs);
      const solidIndexes = actors
        .map((actor, i) => (actor.dragging ? -1 : i))
        .filter((i) => i >= 0);
      const separated = separationStep(
        solidIndexes.map((i) => bodiesNowList[i]),
        bounds,
        dt,
        { softDistance },
      );
      solidIndexes.forEach((actorIndex, k) => {
        actors[actorIndex].x = Math.min(
          axis.max,
          Math.max(axis.min, (separated[k].x / stageWidth) * 100),
        );
      });

      // 3단계: 한쪽으로 몰려 자리 자체가 부족한 병적인 경우, 겹침이
      // 오래 지속된 캐릭터 하나를 가장 가까운 빈 자리로 재배치한다.
      const bodiesAfter = bodiesNow(stageWidth, scale, liveDefs);
      let worst = -1;
      let worstDepth = 0;
      actors.forEach((actor, i) => {
        if (actor.dragging || actor.pinned || actor.slide) {
          actor.overlapSince = 0;
          return;
        }
        let depth = 0;
        bodiesAfter.forEach((other, j) => {
          if (j !== i && !actors[j].dragging) {
            depth += Math.max(
              0,
              requiredDx(bodiesAfter[i], other) - Math.abs(bodiesAfter[i].x - other.x),
            );
          }
        });
        if (depth > 0.5) {
          if (!actor.overlapSince) actor.overlapSince = now;
          if (
            now - actor.overlapSince > 1500 &&
            now >= actor.relocateCooldownUntil &&
            depth > worstDepth
          ) {
            worst = i;
            worstDepth = depth;
          }
        } else {
          actor.overlapSince = 0;
        }
      });
      if (worst >= 0) {
        const actor = actors[worst];
        const floorOnly = !actor.free && actor.laneOffset <= 28;
        const spot = findNearestFreeSpot(
          {
            x: bodiesAfter[worst].x,
            y: floorOnly ? 0 : actor.laneOffset,
            halfWidth: bodiesAfter[worst].halfWidth,
            halfHeight: bodiesAfter[worst].halfHeight,
          },
          bodiesAfter.filter((_, j) => j !== worst),
          boundsFor(stageWidth, floorOnly),
        );
        if (slideToSpot(worst, spot, stageWidth)) {
          actor.hop += 1;
          actor.mode = 'idle';
          if (actor.free) {
            actor.anchorX = (spot.x / stageWidth) * 100;
            actor.anchorLane = spot.y;
            actor.freeTargetX = actor.anchorX;
          }
        }
        actor.overlapSince = 0;
        actor.relocateCooldownUntil = now + 4000;
      }

      // 가까이 있는 말풍선끼리는 우선순위 낮은 쪽을 위로 비켜준다.
      const lifts = bubbleLifts(
        actors.map((actor) => ({ x: actor.x, origin: actor.bubble?.origin ?? null })),
      );

      actors.forEach((actor, i) => {
        const def = liveDefs[i];
        if (!def) return;
        lastPosCache.set(def.id, { x: actor.x, lane: actor.laneOffset });
        const node = nodeRefs.current[i];
        if (node) {
          const edge = p.stagePosition;
          const lanePx = def.lane + actor.laneOffset;
          node.style.left = '';
          node.style.right = '';
          node.style.top = '';
          node.style.bottom = '';
          if (edge === 'top') {
            node.style.left = `${actor.x}%`;
            node.style.top = `${lanePx}px`;
            node.style.transform = 'translateX(-50%)';
          } else if (edge === 'left') {
            node.style.top = `${actor.x}%`;
            node.style.left = `${lanePx}px`;
            node.style.transform = 'translateY(-50%)';
          } else if (edge === 'right') {
            node.style.top = `${actor.x}%`;
            node.style.right = `${lanePx}px`;
            node.style.transform = 'translateY(-50%)';
          } else {
            node.style.left = `${actor.x}%`;
            node.style.bottom = `${lanePx}px`;
            node.style.transform = 'translateX(-50%)';
          }
          node.style.zIndex = actor.dragging ? '9' : actor.bubble ? '6' : def.resident ? '2' : '3';
          // 이름표·활동·말풍선은 캐릭터 위에 뜨고, 화면 위쪽 공간이
          // 모자라면 아래로 뒤집혀 잘리지 않는다(드래그 중에도 동일).
          const stageW = stageRef.current?.clientWidth ?? stageWidth;
          const stageH = stageRef.current?.clientHeight ?? stageWidth;
          const charW = charWidthPx(scale);
          const charH = charHeightPx(scale);
          const centerXPx =
            edge === 'left'
              ? lanePx + charW / 2
              : edge === 'right'
                ? stageW - lanePx - charW / 2
                : (actor.x / 100) * stageW;
          const spaceAbovePx =
            edge === 'bottom'
              ? stageH - lanePx - charH
              : edge === 'top'
                ? lanePx
                : (actor.x / 100) * stageH - charH / 2;
          const plateNeeded =
            p.showNameplate || def.countChip ? (def.countChip ? 56 : 36) : 0;
          const bubbleNeeded = actor.bubble
            ? (actor.bubble.kind === 'photo' || actor.bubble.kind === 'file'
                ? 150
                : actor.bubble.kind === 'sticker'
                  ? 76
                  : 122) + (lifts[i] ?? 0)
            : 0;
          const prevSide: PlateSide =
            node.dataset.plateSide === 'below' ? 'below' : 'above';
          node.dataset.plateSide = plateSide(
            spaceAbovePx,
            plateNeeded + bubbleNeeded,
            prevSide,
          );
          // 말풍선·이름표는 가로로만 밀어 잘림을 막는다(캐릭터는 끝에
          // 딱 붙은 채로 둘 수 있다).
          const halfBubble = 94;
          const shift = Math.max(
            8 - (centerXPx - halfBubble),
            Math.min(0, stageW - 8 - (centerXPx + halfBubble)),
          );
          node.style.setProperty('--bubble-shift', `${shift}px`);
          node.style.setProperty('--bubble-lift', `${lifts[i] ?? 0}px`);
          const halfPlate = estimatePlateHalfWidth(def, i === 0);
          const plateShift = Math.max(
            6 - (centerXPx - halfPlate),
            Math.min(0, stageW - 6 - (centerXPx + halfPlate)),
          );
          node.style.setProperty('--plate-shift', `${plateShift}px`);
        }
      });

      // 페이스메이커("요즘의 나"): 내 캐릭터에 결합된 그림자.
      // 거리 매핑은 3플랫폼 통일(Android 방식): 동률·앞섬이면 안쪽
      // 옆에 앉고, 개수 차가 양수일 때만 진행 방향으로 차이×너비만큼
      // 앞(상한 4너비)에 선다. 차이 0~1은 원호로 옮겨 +0.5에서도
      // 몸통이 겹치지 않는다. 내가 졸거나 자면 옆에 앉는다.
      // 충돌 회피 bodies에 넣지 않으므로 친구도 밀어내지 않는다.
      const quit = liveRef.current.quit;
      const paceRt = paceRuntimeRef.current;
      if (quit.pacemakerVisible && actors[0]) {
        const me = actors[0];
        const charPx = 28 * Math.max(1, Math.round((56 * scale) / 28));
        const placement =
          me.mode === 'doze' || me.mode === 'sleep'
            ? { aheadWidths: 0, sideWidths: 1 }
            : quit.pace.placement;
        const offsetPct = ((placement.aheadWidths * charPx) / stageWidth) * 100;
        // 가장자리 끝에 닿으면 거리를 압축한다(화면 밖으로 나가지 않음).
        const targetX = Math.min(axis.max, Math.max(axis.min, me.x + me.dir * offsetPct));
        const targetLane = Math.min(laneMax, Math.max(0, me.laneOffset + placement.sideWidths * charPx));
        if (!paceRt.initialized) {
          paceRt.x = targetX;
          paceRt.lane = targetLane;
          paceRt.dir = me.dir;
          paceRt.initialized = true;
        }
        if (me.dragging) {
          // 드래그 중에는 따라오지 않는다. 내려놓은 뒤 걸어온다.
          paceRt.mode = 'idle';
        } else {
          // 방향이 바뀌면 순간이동하지 않고 내 뒤(안쪽 레인)를 돌아 걸어간다.
          const sideNow = Math.sign(paceRt.x - me.x);
          const sideTarget = Math.sign(targetX - me.x);
          const crossing = sideNow !== 0 && sideTarget !== 0 && sideNow !== sideTarget;
          const desiredLane = crossing ? targetLane + 24 : targetLane;
          const dxPx = ((targetX - paceRt.x) / 100) * stageWidth;
          const dyPx = desiredLane - paceRt.lane;
          const dist = Math.hypot(dxPx, dyPx);
          // 거리 이동 이징(G): +1로 좁혀지는 이동이 약 1초 걸어 좁혀지는
          // 장면으로 읽히게 지수 이징으로 붙는다(mainFeel.paceEaseStep).
          const step = reduced ? dist : paceEaseStep(dist, dt);
          if (dist > 0.6 && step > 0) {
            paceRt.x += ((dxPx * step) / dist / stageWidth) * 100;
            paceRt.lane += (dyPx * step) / dist;
            if (Math.abs(dxPx) > 3) paceRt.dir = dxPx > 0 ? 1 : -1;
          } else {
            paceRt.x = targetX;
            paceRt.lane = targetLane;
          }
          // 앞섬(posture 'sit')이면 옆에서 앉아 쉰다. 뒤로 물러나지 않고
          // 색·표정도 바뀌지 않는다.
          const sitting =
            me.pinned ||
            me.free ||
            me.mode === 'doze' ||
            me.mode === 'sleep' ||
            quit.pace.dozing ||
            quit.pace.posture === 'sit';
          paceRt.mode =
            dist > 6
              ? 'walk'
              : quit.pace.dozing
                ? 'doze'
                : me.mode === 'sleep'
                  ? 'sleep'
                  : me.mode === 'doze'
                    ? 'doze'
                    : sitting
                      ? 'sit'
                      : me.mode;
          if (dist <= 6) paceRt.dir = me.dir;
        }
        const node = paceNodeRef.current;
        if (node) {
          const edge = p.stagePosition;
          const lanePx = paceRt.lane;
          node.style.left = '';
          node.style.right = '';
          node.style.top = '';
          node.style.bottom = '';
          if (edge === 'top') {
            node.style.left = `${paceRt.x}%`;
            node.style.top = `${lanePx}px`;
            node.style.transform = 'translateX(-50%)';
          } else if (edge === 'left') {
            node.style.top = `${paceRt.x}%`;
            node.style.left = `${lanePx}px`;
            node.style.transform = 'translateY(-50%)';
          } else if (edge === 'right') {
            node.style.top = `${paceRt.x}%`;
            node.style.right = `${lanePx}px`;
            node.style.transform = 'translateY(-50%)';
          } else {
            node.style.left = `${paceRt.x}%`;
            node.style.bottom = `${lanePx}px`;
            node.style.transform = 'translateX(-50%)';
          }
          const stageW = stageRef.current?.clientWidth ?? stageWidth;
          const stageH = stageRef.current?.clientHeight ?? stageWidth;
          const charW = charWidthPx(scale);
          const charH = charHeightPx(scale);
          const centerXPx =
            edge === 'left'
              ? lanePx + charW / 2
              : edge === 'right'
                ? stageW - lanePx - charW / 2
                : (paceRt.x / 100) * stageW;
          const spaceAbovePx =
            edge === 'bottom'
              ? stageH - lanePx - charH
              : edge === 'top'
                ? lanePx
                : (paceRt.x / 100) * stageH - charH / 2;
          const prevSide: PlateSide =
            node.dataset.plateSide === 'below' ? 'below' : 'above';
          node.dataset.plateSide = plateSide(
            spaceAbovePx,
            36 + (node.dataset.bubbleOpen ? 88 : 0),
            prevSide,
          );
          const halfPlate = 44;
          const plateShift = Math.max(
            6 - (centerXPx - halfPlate),
            Math.min(0, stageW - 6 - (centerXPx + halfPlate)),
          );
          node.style.setProperty('--plate-shift', `${plateShift}px`);
          const halfBubble = 94;
          const bubbleShift = Math.max(
            8 - (centerXPx - halfBubble),
            Math.min(0, stageW - 8 - (centerXPx + halfBubble)),
          );
          node.style.setProperty('--bubble-shift', `${bubbleShift}px`);
        }
        const paceKey = `${paceRt.mode}|${paceRt.dir}`;
        if (paceKey !== paceViewKeyRef.current) {
          paceViewKeyRef.current = paceKey;
          setPaceView({ mode: paceRt.mode, dir: paceRt.dir });
        }
      } else {
        paceRt.initialized = false;
      }

      const key = actors
        .map(
          (a, i) =>
            `${a.mode}|${a.dir}|${a.bubble?.kind ?? ''}:${a.bubble?.text ?? ''}|${a.hop}|${
              now < a.squashUntil ? 1 : 0
            }|${now < a.growUntil ? 1 : 0}|${
              (a as ActorRuntime & { presenceNow?: Presence }).presenceNow ?? ''
            }|${a.pinned ? 1 : 0}|${i === 0 && now < nodUntilRef.current ? 1 : 0}|${
              a.signature ?? ''
            }`,
        )
        .join(';');
      if (key !== viewKeyRef.current) {
        viewKeyRef.current = key;
        setViews(
          actors.map((a, i) => ({
            mode: a.mode,
            dir: a.dir,
            bubble: a.bubble,
            hop: a.hop,
            squash: now < a.squashUntil,
            grow: now < a.growUntil,
            presence:
              (a as ActorRuntime & { presenceNow?: Presence }).presenceNow ?? 'online',
            pinned: a.pinned,
            nod: i === 0 && now < nodUntilRef.current,
            signature: a.signature,
          })),
        );
      }
      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  const showCountRows = props.quit.quitCampaign && !props.quit.hide;

  // 페이스메이커 말풍선은 잠깐만 뜬다(호버/탭).
  useEffect(() => {
    if (!paceBubbleOpen) return;
    const t = window.setTimeout(() => setPaceBubbleOpen(false), 4200);
    return () => window.clearTimeout(t);
  }, [paceBubbleOpen]);

  /** 무대 스냅샷 저장. 개수·페이스메이커는 명시 선택한 경우에만 포함. */
  async function takeSnapshot() {
    const characters: {
      name: string;
      color: string;
      x: number;
      bubble: string | null;
      pacemaker?: boolean;
      custom?: CustomCharacterData | null;
    }[] = defs.map((def, i) => ({
      name: def.name,
      color: def.color,
      x: runtimeRef.current![i]?.x ?? def.startX,
      bubble: views[i]?.bubble?.kind === 'chat' ? views[i].bubble.text : null,
      custom: def.custom ?? null,
    }));
    if (snapshotIncludePace && props.quit.pacemakerVisible) {
      characters.push({
        name: '요즘의 나',
        color: desaturate(props.myColor),
        x: paceRuntimeRef.current.x,
        bubble: null,
        pacemaker: true,
        custom: props.myCustom ?? null,
      });
    }
    try {
      await saveSnapshot({
        characters,
        season: seasonOf(new Date(props.quit.nowMs)),
        dark: document.documentElement.dataset.theme === 'dark',
        countLine:
          snapshotIncludeCount && showCountRows ? props.quit.paceLineText : null,
      });
      showBubble(
        0,
        { kind: 'chat', origin: 'interaction', text: '장면을 저장했어요' },
        2800,
      );
    } catch {
      showBubble(
        0,
        { kind: 'chat', origin: 'interaction', text: '저장이 안 됐어요' },
        2800,
      );
    }
  }

  const season = seasonOf(new Date(props.quit.nowMs));
  const seasonDecor = SEASON_DECOR[season];

  return (
    <div
      className={`stage-wrap${props.guideMode ? ' guide-mode' : ''}`}
      style={
        {
          '--bubble-scale': prefs.bubbleScale,
          '--bubble-opacity': prefs.bubbleOpacity,
        } as React.CSSProperties
      }
    >
      <div
        className="stage-scene"
        data-edge={prefs.stagePosition}
        data-season={season}
        ref={stageRef}
        aria-label={`${props.groupName} 옆자리 무대`}
        onPointerDown={(e) => {
        }}
      >

        <span className="season-prop" aria-hidden="true" title={seasonDecor.label}>
          {seasonDecor.prop}
        </span>

        {props.quit.pacemakerVisible && (
          <div
            ref={paceNodeRef}
            className="actor pacemaker"
            data-bubble-open={paceBubbleOpen || undefined}
            style={
              {
                left: '16%',
                bottom: 0,
                zIndex: 1,
                opacity: prefs.stageOpacity < 1 ? prefs.stageOpacity : undefined,
                '--plate-reserve': '36px',
              } as React.CSSProperties
            }
          >
            {paceBubbleOpen && (
              <span className="stage-bubble bubble-chat">
                {props.quit.pacemakerBubbleText}
              </span>
            )}
            <span className="actor-flip" style={{ transform: `scaleX(${paceView.dir})` }}>
              <span className={`actor-body mode-${paceView.mode}`}>
                <Character
                  bare
                  label="요즘의 나"
                  size={Math.round(56 * prefs.characterScale)}
                  bodyColor={desaturate(props.myColor)}
                  variant={prefs.variant}
                  custom={props.myCustom ?? null}
                  customDesaturated
                  swirl={false}
                  pose={paceView.mode}
                />
              </span>
            </span>
            {props.quit.pacemakerNameplate && prefs.showNameplate && (
              <button
                type="button"
                className="nameplate stage-nameplate pacemaker-plate"
                aria-label={`요즘의 나. ${props.quit.pacemakerBubbleText}`}
                onClick={() => setPaceBubbleOpen((v) => !v)}
                onMouseEnter={() => setPaceBubbleOpen(true)}
                onMouseLeave={() => setPaceBubbleOpen(false)}
              >
                요즘의 나
              </button>
            )}
          </div>
        )}

        {ball && (
          <Ball
            key={ball.key}
            from={{
              x: runtimeRef.current![ball.from].x,
              lane: runtimeRef.current![ball.from].laneOffset,
            }}
            to={{
              x: runtimeRef.current![ball.to].x,
              lane: runtimeRef.current![ball.to].laneOffset,
            }}
            edge={prefs.stagePosition}
            scale={prefs.characterScale}
            stageRef={stageRef}
            onLanded={() =>
              ballLanded(ball.to, ball.returning)
            }
          />
        )}

        {impact && (
          <span
            key={impact.key}
            className="ball-impact"
            aria-hidden="true"
            style={impactStyle(impact, prefs.stagePosition, prefs.characterScale)}
          >
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
          </span>
        )}

        {defs.map((def, i) => {
          const view = views[i] ?? {
            mode: def.startMode,
            dir: def.startDir,
            bubble: null,
            hop: 0,
            squash: false,
            grow: false,
            presence: def.presence,
            pinned: false,
            nod: false,
            signature: null,
          };
          const size = Math.round(def.baseSize * prefs.characterScale);
          const pose: CharacterPose = view.signature ?? view.mode;
          // 가장자리 빼꼼: 구름 주민이 가장자리 근처에서 숨기 행동을 하면
          // 가장자리 뒤에서 빼꼼 내다보는 모습이 된다.
          const actorX = runtimeRef.current![i]?.x ?? def.startX;
          const peeking =
            view.signature === 'hide' && (actorX < 13 || actorX > 87);
          return (
            <button
              key={def.id}
              type="button"
              ref={(el) => {
                nodeRefs.current[i] = el;
              }}
              className={`actor${def.resident ? ' actor-resident' : def.real ? ' actor-real' : ' actor-me'} actor-${view.presence}`}
              style={
                {
                  left: `${def.startX}%`,
                  bottom: def.lane,
                  zIndex: def.resident ? 2 : 3,
                  opacity: prefs.stageOpacity < 1 ? prefs.stageOpacity : undefined,
                  // 말풍선은 이름표(있으면 개수 칩까지) 위에 뜬다.
                  '--plate-reserve':
                    prefs.showNameplate || def.countChip
                      ? def.countChip
                        ? '58px'
                        : '38px'
                      : '8px',
                } as React.CSSProperties
              }
              aria-label={
                def.real
                  ? `${def.name} (실제 친구, ${def.groupName} 그룹, ${PRESENCE_LABEL[view.presence]}), 눌러서 말랑공 던지기, 이름표 눌러서 활동 보기, 길게 눌러서 내 화면에 고정하거나 해제하기`
                  : def.resident
                    ? `${def.name} (상주 주민, ${PRESENCE_LABEL[view.presence]}), 눌러서 말랑공 던지기, 이름표 눌러서 활동 보기, 길게 눌러서 내 화면에 고정하거나 해제하기`
                    : `${def.name} (${PRESENCE_LABEL[view.presence]}), 눌러서 기록과 채팅 열기, 두 번 눌러서 커지기, 길게 눌러서 고정하거나 해제하기`
              }
              onClick={(e) => tapActor(i, e)}
              onMouseEnter={() => {
                // 활동은 hover에서만 본다. 터치 기기는 이름표 탭으로 본다.
                if (!window.matchMedia('(hover: hover)').matches) return;
                const actor = runtimeRef.current![i];
                if (actor.dragging) return;
                if (!actor.bubble || actor.bubble.kind === 'activity') showActivity(i);
              }}
              onMouseLeave={() => {
                const actor = runtimeRef.current![i];
                if (actor.bubble?.kind === 'activity') {
                  actor.bubble = null;
                  viewKeyRef.current = '';
                }
              }}
              onPointerDown={(e) => onPointerDown(i, e)}
              onPointerMove={(e) => onPointerMove(i, e)}
              onPointerUp={() => onPointerUp(i)}
              onPointerCancel={() => onPointerUp(i)}
              onContextMenu={(e) => {
                // 우클릭 메뉴는 없다. 공/커지기/고정은 제스처로만 한다.
                e.preventDefault();
              }}
            >
              {view.bubble && (
                <span
                  className={`stage-bubble bubble-${view.bubble.kind}`}
                  data-bubble-origin={view.bubble.origin}
                >
                  {view.bubble.kind === 'file' && view.bubble.attachment ? (
                    <StageFileBubble
                      attachment={view.bubble.attachment}
                      onNotice={(msg) => liveRef.current.onNotice?.(msg)}
                    />
                  ) : view.bubble.kind === 'photo' && view.bubble.image ? (
                    <img src={view.bubble.image} alt="보낸 사진" />
                  ) : view.bubble.kind === 'typing' ? (
                    <span className="typing-dots" aria-label="입력 중">
                      <i />
                      <i />
                      <i />
                    </span>
                  ) : view.bubble.kind === 'activity' && view.bubble.link ? (
                    <span
                      className="activity-bubble-link"
                      role="link"
                      tabIndex={0}
                      title="세부 링크 열기"
                      onClick={(e) => {
                        e.stopPropagation();
                        window.open(view.bubble!.link!, '_blank', 'noopener');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.stopPropagation();
                          window.open(view.bubble!.link!, '_blank', 'noopener');
                        }
                      }}
                    >
                      {view.bubble.text} 🔗
                    </span>
                  ) : (
                    view.bubble.text
                  )}
                </span>
              )}
              <span className="actor-flip" style={{ transform: `scaleX(${view.dir})` }}>
                <span key={view.hop} className={`actor-hop${view.hop ? ' hop' : ''}`}>
                  <span
                    className={`actor-body mode-${view.mode}${view.squash ? ' squash' : ''}${
                      view.grow ? ' grow' : ''
                    }${view.nod ? ' nod' : ''}${
                      view.signature ? ` signature-${view.signature}` : ''
                    }${peeking ? ' peeking' : ''}`}
                  >
                    <Character
                      bare
                      label={def.name}
                      size={size}
                      bodyColor={def.color}
                      variant={def.variant}
                      custom={def.custom ?? null}
                      swirl={props.swirl}
                      pose={pose}
                    />
                  </span>
                </span>
              </span>
              {(prefs.showNameplate || def.countChip) && (
                <span className="actor-plates">
                  {prefs.showNameplate && (
                    <span className="nameplate stage-nameplate">
                      <span
                        className={`presence-dot presence-${view.presence}`}
                        aria-hidden="true"
                      />
                      {view.pinned && (
                        <span className="pin-mark" aria-label="고정됨">
                          <LineIcon name="pin" size={11} />
                        </span>
                      )}
                      {def.statusEmoji && (
                        <span aria-hidden="true">{def.statusEmoji}</span>
                      )}
                      {def.name}
                      {i === 0 && <span>· 나</span>}
                    </span>
                  )}
                  {def.countChip && <span className="count-chip">{def.countChip}</span>}
                </span>
              )}
            </button>
          );
        })}

      </div>

      {panelOpen ? (
        <div
          ref={panelRef}
          className={`mini-panel${panelPos ? ' dragged' : ''}`}
          style={panelPos ? { left: panelPos.x, top: panelPos.y } : undefined}
        >
          <div
            className="mini-panel-handle"
            role="button"
            aria-label="패널 위치 옮기기"
            title="끌어서 패널 위치 옮기기"
            onPointerDown={startPanelDrag}
            onPointerMove={movePanelDrag}
            onPointerUp={endPanelDrag}
            onPointerCancel={endPanelDrag}
          >
            <LineIcon name="grip" size={18} />
          </div>
          {showCountRows && (
            <div className="mini-count">
              <p className="mini-pace">{props.quit.paceLineText}</p>
              {props.quit.times.length === 0 ? (
                <p className="mini-since">오늘 아직 기록이 없어요</p>
              ) : (
                <>
                  <Footprints
                    times={props.quit.times}
                    nowMs={props.quit.nowMs}
                    shadowAtMs={props.quit.shadowAtMs}
                  />
                  <p className="mini-since">
                    마지막 개비로부터 {formatSince(props.quit.sinceLastMs ?? 0)}
                  </p>
                </>
              )}
              <CounterButtons
                size="compact"
                onPlus={pressPlus}
                onMinus={props.quit.onMinus}
                minusDisabled={!props.quit.todayCount}
              />
            </div>
          )}
          {/* 채팅 입력칸은 패널을 열자마자 바로 보인다. */}
          {showHistory && (
            <div className="chat-history" ref={historyScrollRef} aria-label="최근 대화 기록">
              <div className="chat-history-head">
                <p className="chat-history-note">
                  최근 3일 기록 · 이 기기에만 저장돼요. 설정의 대화 기록과 같은 기록이에요.
                </p>
                <button
                  type="button"
                  className="text-btn danger-text"
                  disabled={history.length === 0}
                  onClick={() => {
                    if (window.confirm('대화 기록을 모두 지울까요? 되돌릴 수 없어요.')) {
                      setHistory(clearChat());
                    }
                  }}
                >
                  기록 지우기
                </button>
              </div>
              {history.length === 0 ? (
                <p className="hint">아직 대화가 없어요. 아래 입력창으로 짧게 말해보세요.</p>
              ) : (
                history.map((entry) =>
                  entry.kind === 'interaction' ? (
                    <div key={entry.id} className="history-row interaction">
                      <span className="history-interaction">{entry.text}</span>
                      <span className="history-time">{formatChatTime(entry.at)}</span>
                    </div>
                  ) : (
                  <div key={entry.id} className={`history-row${entry.mine ? ' mine' : ''}`}>
                    <span className="history-from">
                      {entry.mine ? '나' : entry.from}
                    </span>
                    {entry.kind === 'file' && entry.attachment ? (
                      <FileBubble
                        attachment={entry.attachment}
                        onNotice={(msg) => liveRef.current.onNotice?.(msg)}
                      />
                    ) : entry.kind === 'photo' ? (
                      <img className="history-photo" src={entry.text} alt="보낸 사진" />
                    ) : (
                      <span className={`history-text${entry.kind === 'sticker' ? ' sticker' : ''}`}>
                        {entry.text}
                      </span>
                    )}
                    <span className="history-time">{formatChatTime(entry.at)}</span>
                  </div>
                  ),
                )
              )}
            </div>
          )}

          {showStickers && (
            <div className="sticker-row" aria-label="스티커 보내기">
              {STICKERS.map((s) => (
                <button key={s} type="button" className="sticker-btn" onClick={() => sendSticker(s)}>
                  {s}
                </button>
              ))}
            </div>
          )}

          {attachMenuOpen && (
            <div
              ref={attachMenuRef}
              id="stage-attach-menu"
              className="attach-menu"
              role="menu"
              aria-label="첨부 종류 선택"
            >
              <button
                type="button"
                role="menuitem"
                className="attach-menu-item"
                onClick={() => pickAttachment('photo')}
              >
                <LineIcon name="image" size={21} />
                <span>
                  사진·영상
                  <small>이미지·영상 파일</small>
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="attach-menu-item"
                onClick={() => pickAttachment('file')}
              >
                <LineIcon name="file" size={21} />
                <span>
                  파일
                  <small>PDF·txt</small>
                </span>
              </button>
            </div>
          )}

          <form className="chat-bar" onSubmit={sendText}>
            <button
              ref={attachButtonRef}
              type="button"
              className={`chat-icon-btn${attachMenuOpen ? ' active' : ''}`}
              aria-label="사진·파일 첨부"
              title="사진·파일 첨부 (사진·영상·PDF·txt, 2MB까지)"
              aria-haspopup="menu"
              aria-expanded={attachMenuOpen}
              aria-controls="stage-attach-menu"
              disabled={sendingFile}
              onClick={toggleAttachMenu}
            >
              <LineIcon name="plus" size={21} />
            </button>
            <input
              ref={photoFileRef}
              type="file"
              accept={ATTACHMENT_PHOTO_ACCEPT}
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void sendAttachment(file);
                e.target.value = '';
              }}
            />
            <input
              ref={documentFileRef}
              type="file"
              accept={ATTACHMENT_FILE_ACCEPT}
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void sendAttachment(file);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              className={`chat-icon-btn${showStickers ? ' active' : ''}`}
              aria-label="스티커 보내기"
              aria-expanded={showStickers}
              onClick={() => {
                setAttachMenuOpen(false);
                setShowStickers((v) => !v);
              }}
            >
              <LineIcon name="smile" size={21} />
            </button>
            <input
              className="chat-input"
              value={draft}
              maxLength={80}
              placeholder={
                props.groupChatEnabled
                  ? '표시 중인 그룹에 말하기'
                  : props.effectivePresence === 'offline'
                    ? '오프라인이에요. 말풍선만 이 기기에 남아요'
                    : '주민에게 짧게 말하기 (짧은 반응만 와요)'
              }
              aria-label="메시지 입력"
              onChange={(e) => setDraft(e.target.value)}
            />
            <button
              type="button"
              className={`chat-icon-btn${showHistory ? ' active' : ''}`}
              aria-label="최근 기록 보기"
              aria-expanded={showHistory}
              onClick={() => setShowHistory((v) => !v)}
            >
              <LineIcon name="history" size={21} />
            </button>
            <button type="submit" className="chat-send" disabled={!draft.trim()} aria-label="보내기">
              <LineIcon name="arrowUp" size={19} />
            </button>
          </form>

          <div className="snapshot-row">
            <button
              type="button"
              className="text-btn"
              aria-expanded={snapshotOpen}
              onClick={() => setSnapshotOpen((v) => !v)}
            >
              <LineIcon name="camera" size={16} /> 무대 장면 저장
            </button>
            {snapshotOpen && (
              <div className="snapshot-options">
                {props.quit.pacemakerVisible && (
                  <label>
                    <input
                      type="checkbox"
                      checked={snapshotIncludePace}
                      onChange={(e) => setSnapshotIncludePace(e.target.checked)}
                    />{' '}
                    요즘의 나도 포함
                  </label>
                )}
                {showCountRows && (
                  <label>
                    <input
                      type="checkbox"
                      checked={snapshotIncludeCount}
                      onChange={(e) => setSnapshotIncludeCount(e.target.checked)}
                    />{' '}
                    개수 한 줄도 포함
                  </label>
                )}
                <button type="button" className="sub-btn" onClick={() => void takeSnapshot()}>
                  이미지 저장/공유
                </button>
                <span className="hint block">
                  {props.quit.quitCampaign
                    ? '기본은 캐릭터 장면만 저장돼요. 개수와 요즘의 나는 고른 경우에만 들어가요.'
                    : '캐릭터 장면만 저장돼요.'}
                </span>
              </div>
            )}
          </div>
        </div>
      ) : (
        <button type="button" className="chat-pill" onClick={() => setPanelOpen(true)}>
          {showCountRows ? '기록 · 옆자리에게 말하기' : '옆자리에게 말하기'}
        </button>
      )}
    </div>
  );
}

/** 무대 좌표(x %, lane px)를 무대 안 중심점 px로 바꾼다. */
function stagePointPx(
  pos: { x: number; lane: number },
  edge: StagePosition,
  stageW: number,
  stageH: number,
  scale: number,
): { x: number; y: number } {
  const charW = charWidthPx(scale);
  const charH = charHeightPx(scale);
  switch (edge) {
    case 'top':
      return { x: (pos.x / 100) * stageW, y: pos.lane + charH * 0.55 };
    case 'left':
      return { x: pos.lane + charW / 2, y: (pos.x / 100) * stageH };
    case 'right':
      return { x: stageW - pos.lane - charW / 2, y: (pos.x / 100) * stageH };
    default:
      return { x: (pos.x / 100) * stageW, y: stageH - pos.lane - charH * 0.55 };
  }
}

/** 맞은 자리 별 임팩트의 위치(캐릭터 몸통 중심). */
function impactStyle(
  impact: { x: number; lane: number },
  edge: StagePosition,
  scale: number,
): React.CSSProperties {
  const charW = charWidthPx(scale);
  const charH = charHeightPx(scale);
  switch (edge) {
    case 'top':
      return { left: `${impact.x}%`, top: impact.lane + charH * 0.55 };
    case 'left':
      return { left: impact.lane + charW / 2, top: `${impact.x}%` };
    case 'right':
      return { right: impact.lane + charW / 2, top: `${impact.x}%` };
    default:
      return { left: `${impact.x}%`, bottom: impact.lane + charH * 0.45 };
  }
}

/**
 * 하얀 눈덩이: 거리 비례 높이·시간의 포물선으로 날아가며 회전하고,
 * 맞으면 별 임팩트(ballLanded 쪽)와 함께 찌그러진다.
 */
function Ball(props: {
  from: { x: number; lane: number };
  to: { x: number; lane: number };
  edge: StagePosition;
  scale: number;
  stageRef: React.RefObject<HTMLDivElement | null>;
  onLanded: () => void;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const landedRef = useRef(false);
  useLayoutEffect(() => {
    const el = ref.current;
    const stage = props.stageRef.current;
    const land = () => {
      if (!landedRef.current) {
        landedRef.current = true;
        props.onLanded();
      }
    };
    if (!el || !stage) {
      land();
      return;
    }
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    const from = stagePointPx(props.from, props.edge, w, h, props.scale);
    const to = stagePointPx(props.to, props.edge, w, h, props.scale);
    el.style.left = `${from.x - 9}px`;
    el.style.top = `${from.y - 9}px`;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const flight = ballFlight(dx, dy);
    const durationMs = reduced ? 180 : flight.durationMs;
    const apexPx = reduced ? 0 : flight.apexPx;
    const spinDeg = reduced ? 0 : flight.spinDeg;
    // 포물선을 잘게 샘플링해 가로는 등속, 세로는 중력 궤적이 되게 한다.
    const steps = 16;
    const frames: Keyframe[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const point = ballPointAt(dx, dy, apexPx, t);
      const squash = t === 1 ? ' scale(1.25, 0.7)' : ` scale(${1 + Math.sin(t * Math.PI) * 0.07})`;
      frames.push({
        transform: `translate(${point.x}px, ${point.y}px) rotate(${spinDeg * t}deg)${squash}`,
        offset: t,
      });
    }
    const anim = el.animate(frames, { duration: durationMs, easing: 'linear' });
    anim.onfinish = land;
    return () => anim.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <span ref={ref} className="snow-ball" aria-hidden="true" />;
}
