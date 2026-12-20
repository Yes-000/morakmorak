// 실제 친구 그룹의 순수 판정 로직.
// 그룹 정원 5명(본인 외 초대 최대 4명), 무대 표시 그룹 최대 2개.
import type { AttachmentMeta, ServerGroup, ServerGroupMember } from '../application/api';
import { VARIANTS, type CharacterVariant, type Presence } from './prefs';
import { composeActivityText, detailLinkFor } from './activitySync';
import {
  normalizeAppliedCustomCharacter,
  type AppliedCustomCharacter,
} from '../domain/customCharacter';

export const MAX_GROUP_MEMBERS = 5;
export const MAX_VISIBLE_GROUPS = 2;

/** 무대에 올릴 실제 그룹 멤버 한 명. 중복이면 먼저 표시된 그룹을 대표로 둔다. */
export interface RealStageMember {
  id: string;
  name: string;
  variant: CharacterVariant;
  color: string;
  /** 멤버가 적용 중인 자체 도트 캐릭터. 있으면 프리셋 대신 그린다. */
  customCharacter: AppliedCustomCharacter | null;
  presence: Presence;
  groupId: string;
  groupName: string;
  /** 활동 공유를 켠 멤버의 현재 활동 문구. 꺼져 있으면 null(표시 금지). */
  activity: string | null;
  /**
   * 세부 이름을 눌렀을 때 열 링크. 세부가 숨겨져 있으면 null이라
   * 링크도 함께 숨는다. 실제 링크가 없으면 이름 검색 링크 폴백.
   */
  activityLink: string | null;
}

/**
 * 멤버 활동 문구(2단계). 상위는 공유를 켠 경우에만, 세부는 눈까지
 * 뜬 경우에만 붙인다. 서버가 문구를 실어 보내도 허용이 없으면
 * 표시하지 않는다(상위 기본 꺼짐·세부 기본 켜짐·hover/tap 전용).
 */
function memberDetailAllowed(member: ServerGroupMember): boolean {
  const share = member.activityShare ?? member.activity_share;
  if (share !== true && share !== 1) return false;
  const detailShare = member.activityDetailShare ?? member.activity_detail_share;
  return detailShare === true || detailShare === 1;
}

export function memberActivity(member: ServerGroupMember): string | null {
  const share = member.activityShare ?? member.activity_share;
  const shared = share === true || share === 1;
  if (!shared) return null;
  return composeActivityText(
    member.activity,
    memberDetailAllowed(member) ? member.activityDetail : null,
  );
}

/**
 * 멤버 세부 링크. 눈이 감겨 있으면 서버가 링크를 실어 보내도
 * 돌려주지 않는다(세부 숨김이면 링크도 숨김).
 */
export function memberActivityLink(member: ServerGroupMember): string | null {
  if (!memberDetailAllowed(member)) return null;
  return detailLinkFor(member.activityDetail, member.activityDetailUrl);
}

/** 무대에서 재생할 수신 이벤트(말풍선/공/커지기). */
export interface IncomingStageEvent {
  id: number;
  fromId: string;
  fromName: string;
  type: 'ball' | 'grow' | 'chat' | 'file';
  body: string | null;
  groupId?: string | null;
  groupName?: string | null;
  attachment?: AttachmentMeta | null;
}

/** 서버가 0/1로 줄 수도 있어 boolean으로 정규화해 읽는다. */
export function isGroupVisible(group: ServerGroup): boolean {
  return group.visible === true || (group.visible as unknown) === 1;
}

export function visibleGroups(groups: readonly ServerGroup[]): ServerGroup[] {
  return groups.filter(isGroupVisible);
}

export function visibleGroupCount(groups: readonly ServerGroup[]): number {
  return visibleGroups(groups).length;
}

/**
 * 이 그룹 표시를 켤 수 있는지. 이미 켜진 그룹은 그대로 켤 수 있고,
 * 새로 켜는 경우에만 표시 2개 상한을 적용한다.
 */
export function canEnableVisible(
  groups: readonly ServerGroup[],
  groupId: string,
): boolean {
  const target = groups.find((g) => g.id === groupId);
  if (!target) return false;
  if (isGroupVisible(target)) return true;
  return visibleGroupCount(groups) < MAX_VISIBLE_GROUPS;
}

/** 초대 가능한 남은 자리(본인 포함 정원 기준). */
export function remainingInviteSlots(group: ServerGroup): number {
  const capacity = group.capacity || MAX_GROUP_MEMBERS;
  const count = Math.max(group.memberCount || 0, group.members?.length ?? 0);
  return Math.max(0, capacity - count);
}

export function normalizeVariant(value: string | null | undefined): CharacterVariant {
  return VARIANTS.some((v) => v.id === value)
    ? (value as CharacterVariant)
    : 'cushion';
}

export function normalizeColor(value: string | null | undefined): string {
  return value && /^#[0-9a-f]{6}$/i.test(value.trim())
    ? value.trim().toLowerCase()
    : '#fdeeda';
}

export function normalizePresence(value: string | null | undefined): Presence {
  return value === 'online' || value === 'away' || value === 'offline'
    ? value
    : 'offline';
}

/**
 * 표시 켠 그룹들의 멤버 중 본인을 빼고 중복을 제거한 무대 명단.
 * 같은 사람이 두 표시 그룹에 모두 있으면 한 번만, 먼저 나온 그룹 소속으로 올린다.
 */
export function visibleRealMembers(
  groups: readonly ServerGroup[],
  myId: string | null | undefined,
): RealStageMember[] {
  const seen = new Set<string>();
  const result: RealStageMember[] = [];
  for (const group of visibleGroups(groups)) {
    for (const member of group.members ?? []) {
      if (!member.id || member.id === myId || seen.has(member.id)) continue;
      seen.add(member.id);
      result.push({
        id: member.id,
        name: member.name?.trim() || '옆자리 친구',
        variant: normalizeVariant(member.characterVariant),
        color: normalizeColor(member.characterColor),
        customCharacter: normalizeAppliedCustomCharacter(member.customCharacter),
        presence: normalizePresence(member.presence),
        groupId: group.id,
        groupName: group.name,
        activity: memberActivity(member),
        activityLink: memberActivityLink(member),
      });
    }
  }
  return result;
}

/**
 * 그룹코드 만료 시각을 ms epoch로 정규화한다.
 * 서버가 숫자(ms)·숫자 문자열·ISO 문자열 어느 형태로 줘도 읽고,
 * 초 단위 epoch로 오면 ms로 올린다. 읽을 수 없으면 null.
 */
export function inviteExpiryMs(
  value: string | number | null | undefined,
): number | null {
  if (value === null || value === undefined || value === '') return null;
  let ms: number;
  if (typeof value === 'number') {
    ms = value;
  } else if (/^\d+$/.test(value.trim())) {
    ms = Number(value.trim());
  } else {
    ms = Date.parse(value);
  }
  if (!Number.isFinite(ms) || ms <= 0) return null;
  // 초 단위 epoch(10자리 안팎)는 ms로 환산한다.
  if (ms < 100_000_000_000) ms *= 1000;
  return ms;
}

/**
 * 낙관적 업데이트용 순수 목록 연산.
 * 클릭 즉시 화면(App의 groups 상태)에 먼저 반영하고, 서버가 실패하면
 * 같은 연산의 역연산으로 되돌린다. 전부 새 배열을 돌려주고 입력은
 * 건드리지 않는다. id 중복이 생기지 않게 각 연산이 스스로 막는다.
 */

/** 생성 중인 임시 그룹 카드의 id 접두사. 서버 id와 절대 겹치지 않는다. */
export const TEMP_GROUP_PREFIX = 'temp:';

export function isTempGroupId(id: string): boolean {
  return id.startsWith(TEMP_GROUP_PREFIX);
}

/** 끝에 붙인다. 같은 id가 이미 있으면 그대로 둔다(중복 카드 방지). */
export function appendGroup(
  groups: readonly ServerGroup[],
  group: ServerGroup,
): ServerGroup[] {
  if (groups.some((g) => g.id === group.id)) return [...groups];
  return [...groups, group];
}

/**
 * targetId 카드를 서버 그룹으로 그 자리에서 교체한다(임시 카드 → 실제).
 * 서버 그룹이 이미 목록에 있으면(폴링이 먼저 가져온 경우) 임시 카드만
 * 지우고, 임시 카드가 사라졌으면(폴링이 덮은 경우) 끝에 붙인다.
 */
export function replaceGroup(
  groups: readonly ServerGroup[],
  targetId: string,
  next: ServerGroup,
): ServerGroup[] {
  const withoutNext =
    next.id === targetId ? [...groups] : groups.filter((g) => g.id !== next.id);
  const index = withoutNext.findIndex((g) => g.id === targetId);
  if (index === -1) return appendGroup(withoutNext, next);
  const result = [...withoutNext];
  result[index] = next;
  return result;
}

export function removeGroup(
  groups: readonly ServerGroup[],
  groupId: string,
): ServerGroup[] {
  return groups.filter((g) => g.id !== groupId);
}

/** 지웠던 카드를 원래 자리에 되돌린다(삭제/나가기 실패 롤백). */
export function restoreGroup(
  groups: readonly ServerGroup[],
  group: ServerGroup,
  index: number,
): ServerGroup[] {
  if (groups.some((g) => g.id === group.id)) return [...groups];
  const result = [...groups];
  result.splice(Math.max(0, Math.min(index, result.length)), 0, group);
  return result;
}

/** 한 그룹의 일부 필드만 바꾼다(이름변경·표시토글·코드 폐기 등). */
export function patchGroup(
  groups: readonly ServerGroup[],
  groupId: string,
  patch: Partial<ServerGroup>,
): ServerGroup[] {
  return groups.map((g) => (g.id === groupId ? { ...g, ...patch } : g));
}

/** 멤버 한 명을 목록에서 빼고 인원 수도 맞춘다(내보내기 낙관 반영). */
export function removeGroupMemberLocal(
  groups: readonly ServerGroup[],
  groupId: string,
  memberId: string,
): ServerGroup[] {
  return groups.map((g) => {
    if (g.id !== groupId) return g;
    const members = (g.members ?? []).filter((m) => m.id !== memberId);
    return { ...g, members, memberCount: members.length };
  });
}

/** 뺐던 멤버를 원래 자리에 되돌린다(내보내기 실패 롤백). */
export function restoreGroupMember(
  groups: readonly ServerGroup[],
  groupId: string,
  member: ServerGroupMember,
  index: number,
): ServerGroup[] {
  return groups.map((g) => {
    if (g.id !== groupId) return g;
    const current = g.members ?? [];
    if (current.some((m) => m.id === member.id)) return g;
    const members = [...current];
    members.splice(Math.max(0, Math.min(index, members.length)), 0, member);
    return { ...g, members, memberCount: members.length };
  });
}

/**
 * 서버 목록으로 교체하되, 아직 생성 중인 임시 카드는 남긴다.
 * 폴링/백그라운드 재조회가 생성 완료 전에 도착해도 임시 카드가
 * 사라졌다 다시 나타나는 깜빡임을 막는다. 생성 성공 시 replaceGroup이,
 * 실패 시 removeGroup이 임시 카드를 정리한다.
 */
export function mergeServerGroups(
  serverGroups: readonly ServerGroup[],
  prevGroups: readonly ServerGroup[],
): ServerGroup[] {
  const temps = prevGroups.filter(
    (g) => isTempGroupId(g.id) && !serverGroups.some((s) => s.id === g.id),
  );
  return [...serverGroups, ...temps];
}

/** 만료 날짜를 "12월 26일까지"처럼 사람이 읽는 날짜로. 없으면 null. */
export function formatInviteExpiry(
  value: string | number | null | undefined,
): string | null {
  const ms = inviteExpiryMs(value);
  if (ms === null) return null;
  const d = new Date(ms);
  return `${d.getMonth() + 1}월 ${d.getDate()}일까지`;
}

/**
 * 그룹코드 마스킹 표기. 구분자(-)는 남기고 마지막 두 글자만 보여준다.
 * 옆 사람이 화면을 봐도 코드 전체가 드러나지 않게 하기 위함이다.
 */
export function maskGroupCode(code: string): string {
  const chars = [...code.trim()];
  if (chars.length === 0) return '••••-••••-••••';
  let visible = 0;
  return chars
    .map((c, i) => {
      if (c === '-') return '-';
      // 뒤에서 두 글자까지만 그대로 둔다.
      const rest = chars.slice(i + 1).filter((x) => x !== '-').length;
      if (rest < 2 && visible < 2) { visible += 1; return c; }
      return '•';
    })
    .join('');
}
