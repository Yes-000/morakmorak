// 무대(Stage) 타입 모음. Stage.tsx에서 분리했다(동작 변경 없음).
// 배우 정의/런타임/뷰, 말풍선, 미니 패널 위치, 무대 props를 담는다.
import type { BubbleOrigin } from '../domain/chat';
import type { SignatureAction } from '../domain/stageLife';
import type { IncomingStageEvent, RealStageMember } from './groupLogic';
import type {
  AppliedCustomCharacter,
  CustomCharacterData,
} from '../domain/customCharacter';
import type { Pace } from '../domain/model';
import type { ChatAttachment, Prefs, Presence, Resident } from './prefs';

export type Mode = 'walk' | 'idle' | 'doze' | 'sleep';
export type BubbleKind = 'chat' | 'activity' | 'sticker' | 'photo' | 'typing' | 'file';

export interface Bubble {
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

export interface ActorDef {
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

export interface ActorRuntime {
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

export interface ActorView {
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

export type PanelPos = { x: number; y: number };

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
  /** 표시 그룹이 하나라도 켜져 있으면 선택한 그룹 하나에만 채팅을 보낸다. */
  groupChatEnabled?: boolean;
  /** 표시 중인 그룹(최대 2개). 2개면 입력창 위에 선택 칩을 보여준다. */
  chatGroups?: { id: string; name: string }[];
  selectedChatGroupId?: string | null;
  onSelectChatGroup?: (groupId: string) => void;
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
