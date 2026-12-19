// 로컬 데이터 모델과 내보내기/가져오기 코드.
//
// 기본은 캐릭터 메신저다. 감연 캠페인(quitCampaignOn)은 설정에서 켜는
// 선택 기능으로 신규 사용자는 기본 OFF이고, 켰을 때만 +1/-1·페이스메이커·
// 기록 감연 요소가 나타난다. 플래그가 없던 기존 저장값은 mode가
// reduce/quit였으면 켜진 상태로 마이그레이션해 기록과 상태를 보존한다.
// 감연 기록은 날짜별 +1 시각 목록(shared/quit.ts)뿐이며 캠페인을 꺼도
// 지우지 않는다. 옛 한 칸·한 땀·봉인·개수 모드 데이터는 폐기됐고,
// 구버전 저장값을 읽을 때 프로필·친구·온보딩 완료만 이어받는다.
// 옛 개수를 가짜 시각으로 바꾸지 않는다 — 간격과 페이스 기준이
// 거짓말이 되기 때문이다.
//
// 내보내기 코드: 공통 스키마(3플랫폼 통일) "MORAK2." + base64url(JSON)
//   { v: 2, exportedAt, quit: { mode, campaignOn, shareCount, paceVisible,
//     records: { 날짜: [시각ms] } }, profile: { name, cushionColor, ... } }
// mode는 실제 유효 모드(캠페인 OFF면 messenger)라 구버전 앱이 가져와도
// 감연 층이 갑자기 켜지지 않는다.
// profile의 추가 필드는 플랫폼별 선택 필드다. 구 형식(데스크톱 중첩
// {v:2,data:{...}}, 웹 최상위 days/settings)도 읽고, 구 "MORAK1."
// 코드는 프로필·친구만 가져온다. 검증 실패 시 null — 기본값으로
// 조용히 초기화한 뒤 성공으로 표시하지 않는다.

import {
  QuitDays,
  QuitMode,
  campaignOnForMode,
  effectiveQuitMode,
  isQuitMode,
  parseDateKey,
} from './quit';

export const EXPORT_PREFIX = 'MORAK2.';
export const LEGACY_EXPORT_PREFIX = 'MORAK1.';
export const DEFAULT_CUSHION_COLOR = '#F3E5C8';

export interface FriendRecord {
  id: string;
  name: string;
  /** 초대 코드에 담겨 있던 한마디(선택) */
  msg?: string;
  cushionColor?: string;
}

export interface LocalData {
  /** 날짜별 +1 시각 목록. 키 없음 = 미기록, 빈 배열 = 기록된 0 */
  days: QuitDays;
  /** 감연 캠페인 세부 방식(줄이는 연습/끊는 중). 꺼져 있으면 화면은 메신저 */
  mode: QuitMode;
  /** 감연 캠페인 온/오프. 신규 기본 OFF, 기존 reduce/quit 사용자는 ON으로 마이그레이션 */
  quitCampaignOn: boolean;
  /** 친구에게 오늘 개수 보이기. 기본 OFF(비공개) */
  shareCount: boolean;
  /** 요즘의 나 페이스메이커 표시. 기본 ON(감연 캠페인을 켰을 때만 보임) */
  pacemakerOn: boolean;
  /** 페이스메이커 이름표 표시. 끄면 이름표 자체가 감연 사용을 암시하지 않는다 */
  pacemakerNameplate: boolean;
  /** 가림 모드에서도 페이스메이커를 보이기. 기본 OFF(가림 중에는 함께 숨음) */
  pacemakerInConceal: boolean;
  /** 페이스메이커 첫 등장 안내를 이미 보여줬는지 */
  pacemakerIntroSeen: boolean;
  myName: string;
  cushionColor: string;
  friends: FriendRecord[];
  onboarded: boolean;
}

export function defaultLocalData(): LocalData {
  return {
    days: {},
    mode: 'messenger',
    quitCampaignOn: false,
    shareCount: false,
    pacemakerOn: true,
    pacemakerNameplate: true,
    pacemakerInConceal: false,
    pacemakerIntroSeen: false,
    myName: '나',
    cushionColor: DEFAULT_CUSHION_COLOR,
    friends: [],
    onboarded: false,
  };
}

// ---------- base64url (UTF-8 안전, Buffer 비의존) ----------

export function encodeBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeBase64Url(encoded: string): string {
  const normalized = encoded.trim().replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

// ---------- 정규화 / 구버전 마이그레이션 ----------

function asRecord(v: unknown): Record<string, unknown> {
  return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function normalizeDays(v: unknown): QuitDays {
  const days: QuitDays = {};
  for (const [key, value] of Object.entries(asRecord(v))) {
    if (!parseDateKey(key) || !Array.isArray(value)) continue;
    // 날짜 키가 그날 기록의 기준이다. 시간대가 바뀌어 시각의 로컬
    // 날짜가 키와 어긋나도 기록을 버리지 않는다(웹과 같은 규칙).
    const times = value
      .filter((t): t is number => typeof t === 'number' && Number.isFinite(t))
      .sort((a, b) => a - b);
    days[key] = times;
  }
  return days;
}

function normalizeFriend(v: unknown): FriendRecord | null {
  const f = asRecord(v);
  if (typeof f.id !== 'string' || !f.id || typeof f.name !== 'string' || !f.name) return null;
  const msg =
    typeof f.msg === 'string' ? f.msg : typeof f.message === 'string' ? f.message : undefined;
  return {
    id: f.id,
    name: f.name,
    ...(msg ? { msg } : {}),
    cushionColor:
      typeof f.cushionColor === 'string' && f.cushionColor
        ? f.cushionColor
        : DEFAULT_CUSHION_COLOR,
  };
}

function normalizeFriends(v: unknown): FriendRecord[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const friends: FriendRecord[] = [];
  for (const item of v) {
    const friend = normalizeFriend(item);
    if (friend && !seen.has(friend.id)) {
      seen.add(friend.id);
      friends.push(friend);
    }
  }
  return friends;
}

/**
 * 저장값/가져오기 페이로드를 현재 모델로 정규화한다.
 * 구버전(한 칸·봉인 시절) 모양이면 프로필·친구·온보딩만 이어받고
 * 캐릭터 메신저로 시작한다(캠페인 OFF).
 */
export function normalizeLocalData(raw: unknown): LocalData {
  const base = defaultLocalData();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  const settings = asRecord(r.settings);
  const profile = asRecord(r.profile);

  const myName =
    typeof r.myName === 'string' && r.myName
      ? r.myName
      : typeof settings.myName === 'string' && settings.myName
        ? settings.myName
        : typeof profile.name === 'string' && profile.name
          ? profile.name
          : base.myName;
  const cushionColor =
    typeof r.cushionColor === 'string' && r.cushionColor
      ? r.cushionColor
      : typeof settings.cushionColor === 'string' && settings.cushionColor
        ? settings.cushionColor
        : typeof profile.cushionColor === 'string' && profile.cushionColor
          ? profile.cushionColor
          : base.cushionColor;
  const friends = normalizeFriends(
    Array.isArray(r.friends) ? r.friends : settings.friends,
  );
  const onboarded = bool(
    r.onboarded,
    bool(r.onboardingDone, false),
  );

  // 새 모델인지: mode가 유효할 때만 감연 설정을 잇는다. mode가 없어도
  // 시각 목록 모양의 기록이 있으면 버리지 않고 보존한다(캠페인은 OFF).
  const mode = isQuitMode(r.mode) ? r.mode : null;
  if (mode === null) {
    const quitCampaignOn = bool(r.quitCampaignOn, false);
    return {
      ...base,
      days: normalizeDays(r.days),
      mode: quitCampaignOn ? 'reduce' : 'messenger',
      quitCampaignOn,
      myName,
      cushionColor,
      friends,
      onboarded,
    };
  }
  return {
    days: normalizeDays(r.days),
    mode,
    // 플래그가 없던 기존 저장값: reduce/quit였으면 켜진 상태 그대로,
    // messenger였으면 꺼진 상태 그대로 이어받는다.
    quitCampaignOn: bool(r.quitCampaignOn, campaignOnForMode(mode)),
    shareCount: bool(r.shareCount, base.shareCount),
    pacemakerOn: bool(r.pacemakerOn, base.pacemakerOn),
    pacemakerNameplate: bool(r.pacemakerNameplate, base.pacemakerNameplate),
    pacemakerInConceal: bool(r.pacemakerInConceal, base.pacemakerInConceal),
    pacemakerIntroSeen: bool(r.pacemakerIntroSeen, base.pacemakerIntroSeen),
    myName,
    cushionColor,
    friends,
    onboarded,
  };
}

// ---------- 내보내기 / 가져오기 ----------

export interface ExportPayload {
  v: 2;
  exportedAt: string;
  data: LocalData;
  /** 구버전 코드에서 온 경우 true (옛 감연 기록은 포함되지 않음) */
  legacy: boolean;
  /**
   * 코드에 실제로 들어 있던 선택 필드(LocalData 필드명). 없는 필드는
   * 병합 때 지금 값을 유지한다(다른 플랫폼 코드로 토글이 초기화되지 않게).
   */
  present?: string[];
}

export function encodeExport(data: LocalData, now: Date): string {
  const records: Record<string, number[]> = {};
  for (const [date, times] of Object.entries(data.days)) {
    records[date] = [...times].sort((a, b) => a - b);
  }
  const payload = {
    v: 2,
    exportedAt: now.toISOString(),
    quit: {
      mode: effectiveQuitMode(data.mode, data.quitCampaignOn),
      campaignOn: data.quitCampaignOn,
      shareCount: data.shareCount,
      paceVisible: data.pacemakerOn,
      records,
    },
    profile: {
      name: data.myName,
      cushionColor: data.cushionColor,
      friends: data.friends.map((f) => ({
        id: f.id,
        name: f.name,
        message: f.msg ?? null,
        cushionColor: f.cushionColor ?? DEFAULT_CUSHION_COLOR,
      })),
      onboardingDone: data.onboarded,
      pacemakerNameplate: data.pacemakerNameplate,
      pacemakerInHide: data.pacemakerInConceal,
      pacemakerIntroSeen: data.pacemakerIntroSeen,
    },
  };
  return EXPORT_PREFIX + encodeBase64Url(JSON.stringify(payload));
}

function isRecordValue(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function isValidTimes(v: unknown): v is number[] {
  return (
    Array.isArray(v) &&
    v.every((t) => typeof t === 'number' && Number.isFinite(t) && t >= 0)
  );
}

function parseRecords(v: unknown): QuitDays | null {
  if (!isRecordValue(v)) return null;
  const days: QuitDays = {};
  for (const [date, times] of Object.entries(v)) {
    if (!parseDateKey(date) || !isValidTimes(times)) return null;
    days[date] = [...times].sort((a, b) => a - b);
  }
  return days;
}

function parseFriendsStrict(v: unknown): FriendRecord[] | null {
  if (!Array.isArray(v)) return null;
  const friends: FriendRecord[] = [];
  for (const item of v) {
    const friend = normalizeFriend(item);
    if (!friend) return null;
    friends.push(friend);
  }
  return friends;
}

function exportedAtOf(r: Record<string, unknown>): string | null {
  if (typeof r.exportedAt !== 'string') return null;
  return Number.isFinite(Date.parse(r.exportedAt)) ? r.exportedAt : null;
}

/** 공통 스키마({v:2, quit, profile})를 엄격히 검증한다. */
function decodeCommonSchema(r: Record<string, unknown>): ExportPayload | null {
  if (r.v !== 2) return null;
  const exportedAt = exportedAtOf(r);
  if (exportedAt === null) return null;
  if (!isRecordValue(r.quit) || !isRecordValue(r.profile)) return null;
  const quit = r.quit;
  const profile = r.profile;
  if (!isQuitMode(quit.mode)) return null;
  if ('campaignOn' in quit && typeof quit.campaignOn !== 'boolean') return null;
  if (typeof quit.shareCount !== 'boolean') return null;
  if (typeof quit.paceVisible !== 'boolean') return null;
  const days = parseRecords(quit.records);
  if (!days) return null;
  if (typeof profile.name !== 'string') return null;
  if ('cushionColor' in profile && typeof profile.cushionColor !== 'string') return null;

  const base = defaultLocalData();
  const present: string[] = [];
  const boolField = (
    key: string,
    field: string,
    fallback: boolean,
  ): boolean | null => {
    if (!(key in profile)) return fallback;
    if (typeof profile[key] !== 'boolean') return null;
    present.push(field);
    return profile[key] as boolean;
  };
  const pacemakerNameplate = boolField(
    'pacemakerNameplate',
    'pacemakerNameplate',
    base.pacemakerNameplate,
  );
  const pacemakerInConceal =
    'pacemakerInHide' in profile
      ? boolField('pacemakerInHide', 'pacemakerInConceal', base.pacemakerInConceal)
      : boolField('pacemakerInConceal', 'pacemakerInConceal', base.pacemakerInConceal);
  const pacemakerIntroSeen = boolField(
    'pacemakerIntroSeen',
    'pacemakerIntroSeen',
    base.pacemakerIntroSeen,
  );
  const onboarded =
    'onboardingDone' in profile
      ? boolField('onboardingDone', 'onboarded', base.onboarded)
      : boolField('onboarded', 'onboarded', base.onboarded);
  if (
    pacemakerNameplate === null ||
    pacemakerInConceal === null ||
    pacemakerIntroSeen === null ||
    onboarded === null
  ) {
    return null;
  }
  if ('campaignOn' in quit) present.push('quitCampaignOn');
  let friends: FriendRecord[] = [];
  if ('friends' in profile) {
    const parsed = parseFriendsStrict(profile.friends);
    if (!parsed) return null;
    friends = parsed;
    present.push('friends');
  }
  return {
    v: 2,
    exportedAt,
    legacy: false,
    present,
    data: {
      days,
      mode: quit.mode,
      // campaignOn이 없는 구버전 코드: reduce/quit면 켜진 것으로 잇는다.
      quitCampaignOn:
        typeof quit.campaignOn === 'boolean'
          ? quit.campaignOn
          : campaignOnForMode(quit.mode),
      shareCount: quit.shareCount,
      pacemakerOn: quit.paceVisible,
      pacemakerNameplate,
      pacemakerInConceal,
      pacemakerIntroSeen,
      myName: profile.name,
      cushionColor:
        typeof profile.cushionColor === 'string' && profile.cushionColor
          ? profile.cushionColor
          : '',
      friends,
      onboarded,
    },
  };
}

/** 데스크톱 구형식({v:2, data:{...}})를 엄격히 검증한다. */
function decodeDesktopLegacy(r: Record<string, unknown>): ExportPayload | null {
  if (r.v !== 2 || !isRecordValue(r.data)) return null;
  const data = r.data;
  if (!isQuitMode(data.mode)) return null;
  const days = parseRecords(data.days);
  if (!days) return null;
  for (const key of [
    'quitCampaignOn',
    'shareCount',
    'pacemakerOn',
    'pacemakerNameplate',
    'pacemakerInConceal',
    'pacemakerIntroSeen',
    'onboarded',
  ]) {
    if (key in data && typeof data[key] !== 'boolean') return null;
  }
  if ('friends' in data && !parseFriendsStrict(data.friends)) return null;
  const present = [
    'quitCampaignOn',
    'shareCount',
    'pacemakerOn',
    'pacemakerNameplate',
    'pacemakerInConceal',
    'pacemakerIntroSeen',
    'onboarded',
    'friends',
    'myName',
    'cushionColor',
  ].filter((key) => key in data);
  return {
    v: 2,
    exportedAt: exportedAtOf(r) ?? new Date(0).toISOString(),
    data: normalizeLocalData(data),
    legacy: false,
    present,
  };
}

/** 웹 구형식(최상위 days:{날짜:{times,legacyCount}}, settings, profile). */
function decodeWebLegacy(r: Record<string, unknown>): ExportPayload | null {
  if (!isRecordValue(r.days)) return null;
  const days: QuitDays = {};
  for (const [date, value] of Object.entries(r.days)) {
    if (!parseDateKey(date) || !isRecordValue(value)) return null;
    if ('times' in value) {
      if (!isValidTimes(value.times)) return null;
      // 시각을 모르는 legacyCount만 있는 날은 기록된 0으로 만들지 않고
      // 가져오지 않는다(가짜 시각을 만들지 않는 데스크톱 규칙).
      const legacyCount =
        typeof value.legacyCount === 'number' ? value.legacyCount : 0;
      if (value.times.length === 0 && legacyCount > 0) continue;
      days[date] = [...value.times].sort((a, b) => a - b);
    } else if ('count' in value) {
      if (value.count !== null && typeof value.count !== 'number') return null;
      // 개수만 있는 날은 시각이 없어 가져오지 않는다.
      continue;
    } else {
      return null;
    }
  }
  if ('settings' in r && !isRecordValue(r.settings)) return null;
  const settings = asRecord(r.settings);
  if ('mode' in settings && !isQuitMode(settings.mode)) return null;
  for (const key of [
    'campaignOn',
    'quitCampaignOn',
    'shareCount',
    'pacemaker',
    'pacemakerNameplate',
    'pacemakerInHide',
  ]) {
    if (key in settings && typeof settings[key] !== 'boolean') return null;
  }
  const profile = asRecord(r.profile);
  let friends: FriendRecord[] = [];
  if ('friends' in r) {
    const parsed = parseFriendsStrict(r.friends);
    if (!parsed) return null;
    friends = parsed;
  }
  const base = defaultLocalData();
  const present: string[] = [];
  if ('campaignOn' in settings || 'quitCampaignOn' in settings) {
    present.push('quitCampaignOn');
  }
  if ('pacemakerNameplate' in settings) present.push('pacemakerNameplate');
  if ('pacemakerInHide' in settings) present.push('pacemakerInConceal');
  if ('friends' in r) present.push('friends');
  if ('onboardingDone' in r) present.push('onboarded');
  const boolOr = (v: unknown, fallback: boolean) =>
    typeof v === 'boolean' ? v : fallback;
  return {
    v: 2,
    exportedAt: exportedAtOf(r) ?? new Date(0).toISOString(),
    legacy: false,
    present,
    data: {
      days,
      mode: isQuitMode(settings.mode) ? settings.mode : 'messenger',
      quitCampaignOn: boolOr(
        settings.campaignOn ?? settings.quitCampaignOn,
        campaignOnForMode(isQuitMode(settings.mode) ? settings.mode : 'messenger'),
      ),
      shareCount: boolOr(settings.shareCount, false),
      pacemakerOn: boolOr(settings.pacemaker, true),
      pacemakerNameplate: boolOr(settings.pacemakerNameplate, base.pacemakerNameplate),
      pacemakerInConceal: boolOr(settings.pacemakerInHide, base.pacemakerInConceal),
      pacemakerIntroSeen: base.pacemakerIntroSeen,
      myName: typeof profile.name === 'string' ? profile.name : '',
      cushionColor:
        typeof profile.cushionColor === 'string' ? profile.cushionColor : '',
      friends,
      onboarded: boolOr(r.onboardingDone, base.onboarded),
    },
  };
}

export function decodeExport(code: string): ExportPayload | null {
  const trimmed = code.trim();
  const isCurrent = trimmed.startsWith(EXPORT_PREFIX);
  const isLegacy =
    trimmed.startsWith(LEGACY_EXPORT_PREFIX) || trimmed.startsWith('morakmorak:v1:');
  if (!isCurrent && !isLegacy) return null;
  try {
    const prefix = isCurrent
      ? EXPORT_PREFIX
      : trimmed.startsWith(LEGACY_EXPORT_PREFIX)
        ? LEGACY_EXPORT_PREFIX
        : 'morakmorak:v1:';
    const parsed: unknown = JSON.parse(decodeBase64Url(trimmed.slice(prefix.length)));
    if (!isRecordValue(parsed)) return null;
    if (isCurrent) {
      if ('quit' in parsed) return decodeCommonSchema(parsed);
      if ('data' in parsed) return decodeDesktopLegacy(parsed);
      if ('days' in parsed) return decodeWebLegacy(parsed);
      return null;
    }
    // MORAK1 계열: 구조가 있는 코드만 읽는다. 빈 객체를 기본값으로
    // 바꿔 성공 표시하지 않는다.
    if (!('days' in parsed) && !('settings' in parsed)) return null;
    if ('days' in parsed && !isRecordValue(parsed.days)) return null;
    if ('settings' in parsed && !isRecordValue(parsed.settings)) return null;
    return {
      v: 2,
      exportedAt: exportedAtOf(parsed) ?? new Date(0).toISOString(),
      data: normalizeLocalData(parsed),
      legacy: true,
    };
  } catch {
    return null;
  }
}

export interface MergeResult {
  data: LocalData;
  /** 가져온 쪽 기록이 채택된 날짜 수 */
  daysTaken: number;
  /** 기존 기록이 유지된 날짜 수 */
  daysKept: number;
}

/**
 * 가져오기 병합: 날짜별로 더 긴 시각 목록(더 완전한 기록)을 남기고,
 * 길이가 같으면 합집합(중복 시각 제거)으로 맞춘다. 설정·모드는 가져온
 * 값으로, 친구는 합집합으로, 온보딩 상태는 기존을 유지한다. 코드에
 * 없던 선택 필드(present에 없음)는 지금 값을 유지한다.
 */
export function mergeImport(local: LocalData, imported: ExportPayload): MergeResult {
  const days: QuitDays = { ...local.days };
  let daysTaken = 0;
  let daysKept = 0;
  for (const [key, incoming] of Object.entries(imported.data.days)) {
    const existing = days[key];
    if (existing === undefined) {
      days[key] = incoming;
      daysTaken += 1;
    } else if (incoming.length > existing.length) {
      days[key] = incoming;
      daysTaken += 1;
    } else if (incoming.length === existing.length) {
      const union = [...new Set([...existing, ...incoming])].sort((a, b) => a - b);
      if (union.length !== existing.length) {
        days[key] = union;
        daysTaken += 1;
      } else {
        daysKept += 1;
      }
    } else {
      daysKept += 1;
    }
  }
  const friendsById = new Map(local.friends.map((f) => [f.id, f]));
  for (const f of imported.data.friends) friendsById.set(f.id, f);
  const present = imported.present;
  const keepIfAbsent = <K extends 'pacemakerNameplate' | 'pacemakerInConceal' | 'pacemakerIntroSeen'>(
    field: K,
  ): LocalData[K] =>
    present && !present.includes(field) ? local[field] : imported.data[field];
  return {
    data: {
      ...imported.data,
      // 구버전 코드는 감연 설정이 없으므로 지금 모드·토글을 그대로 둔다
      ...(imported.legacy
        ? {
            mode: local.mode,
            quitCampaignOn: local.quitCampaignOn,
            shareCount: local.shareCount,
            pacemakerOn: local.pacemakerOn,
            pacemakerNameplate: local.pacemakerNameplate,
            pacemakerInConceal: local.pacemakerInConceal,
            pacemakerIntroSeen: local.pacemakerIntroSeen,
          }
        : {
            pacemakerNameplate: keepIfAbsent('pacemakerNameplate'),
            pacemakerInConceal: keepIfAbsent('pacemakerInConceal'),
            pacemakerIntroSeen: keepIfAbsent('pacemakerIntroSeen'),
          }),
      // 이름·색이 코드에 비어 있으면 지금 값을 지우지 않는다.
      myName: imported.data.myName || local.myName,
      cushionColor: imported.data.cushionColor || local.cushionColor,
      days,
      friends: [...friendsById.values()],
      onboarded: local.onboarded,
    },
    daysTaken,
    daysKept,
  };
}
