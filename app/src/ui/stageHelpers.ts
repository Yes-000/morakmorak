// 무대(Stage) 순수 헬퍼·로컬 저장. Stage.tsx에서 분리했다(동작 변경 없음).
// 고정 위치/미니 패널 위치 저장, 캐릭터 치수, 이름표 너비 추정,
// 무대 좌표 변환을 담는다.
import type { CSSProperties } from 'react';
import type { StagePosition } from './prefs';
import type { ActorDef, PanelPos } from './stageModel';

// 고정 위치는 이 기기 로컬 전용이다. 상대 화면과 동기화되지 않는다.
const PIN_KEY = 'morakmorak:pins';
export function loadPins(): Record<string, { x: number; lane: number }> {
  try {
    return JSON.parse(localStorage.getItem(PIN_KEY) ?? '{}');
  } catch {
    return {};
  }
}
export function savePins(pins: Record<string, { x: number; lane: number }>) {
  try {
    localStorage.setItem(PIN_KEY, JSON.stringify(pins));
  } catch {
    /* 저장 실패는 무시 */
  }
}

const PANEL_POS_KEY = 'morakmorak:mini-panel-pos';
export function loadPanelPos(): PanelPos | null {
  try {
    const raw = JSON.parse(localStorage.getItem(PANEL_POS_KEY) ?? 'null') as PanelPos | null;
    return raw && Number.isFinite(raw.x) && Number.isFinite(raw.y) ? raw : null;
  } catch {
    return null;
  }
}
export function savePanelPos(pos: PanelPos) {
  try {
    localStorage.setItem(PANEL_POS_KEY, JSON.stringify(pos));
  } catch {
    /* 저장 실패는 무시 */
  }
}

// 설정 화면을 다녀와도 캐릭터가 있던 자리에서 이어서 움직이도록
// 마지막 위치를 모듈에 보관한다(위치 버튼으로 모일 때 걷는 모습이 보인다).
export const lastPosCache = new Map<string, { x: number; lane: number }>();

// 이동 범위: 보이지 않는 벽 없이 몸통이 화면 끝에 딱 붙는 지점까지
// (axisBoundsPct/laneBoundsPx). 이름표·말풍선 잘림은 shift와
// 위/아래 방향 전환(plateSide)이 막으므로 범위를 더 좁히지 않는다.

/** 실제 렌더링되는 캐릭터 폭(px). Character의 정수 배율과 맞춘다. */
export function charWidthPx(scale: number): number {
  return 28 * Math.max(1, Math.round(2 * scale));
}
/** 실제 렌더링되는 캐릭터 높이(px, 26행 픽셀맵). */
export function charHeightPx(scale: number): number {
  return 26 * Math.max(1, Math.round(2 * scale));
}
/** 가장자리를 따라가는 축 방향의 캐릭터 치수(좌/우 가장자리면 높이). */
export function axisCharPx(scale: number, edge: StagePosition): number {
  return edge === 'left' || edge === 'right' ? charHeightPx(scale) : charWidthPx(scale);
}
/** 가장자리와 수직인 축 방향의 캐릭터 치수(좌/우 가장자리면 너비). */
export function laneCharPx(scale: number, edge: StagePosition): number {
  return edge === 'left' || edge === 'right' ? charWidthPx(scale) : charHeightPx(scale);
}
export const STICKER_REPLIES = ['🫶', '🌿 옆자리 지킬게요', '☕ 한 모금 어때요?'];

export function rand(min: number, max: number) {
  return min + Math.random() * (max - min);
}
export function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

/**
 * 이름표 절반 너비 추정(px). 긴 닉네임(최대 20자) 이름표가 무대
 * 가장자리에서 잘리지 않게 plate-shift 클램프에 쓴다. 매 프레임
 * offsetWidth를 읽으면 레이아웃이 강제되므로 글자 수로 넉넉히
 * 추정한다(한글·이모지 11px, 그 외 6.5px, 패딩·점·배지 포함).
 * CSS max-width(240px)의 절반인 120px을 넘지 않는다.
 */
export function estimatePlateHalfWidth(def: ActorDef, isMe: boolean): number {
  let width = 16 + 12; // 좌우 패딩 + 상태 점·간격
  if (def.statusEmoji) width += 18;
  for (const ch of def.name) width += (ch.codePointAt(0) ?? 0) > 0x1100 ? 11 : 6.5;
  if (isMe) width += 30; // '· 나'
  return Math.min(120, Math.max(44, width / 2));
}

/** 무대 좌표(x %, lane px)를 무대 안 중심점 px로 바꾼다. */
export function stagePointPx(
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
export function impactStyle(
  impact: { x: number; lane: number },
  edge: StagePosition,
  scale: number,
): CSSProperties {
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
