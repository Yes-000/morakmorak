import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CHAT_HISTORY_MAX,
  appendChat,
  clearChat,
  consumeStageGather,
  dropDecision,
  formatChatTime,
  gatherSlots,
  loadChat,
  loadPrefs,
  longPressDecision,
  parsePrefs,
  pruneChat,
  requestStageGather,
  type ChatEntry,
} from './prefs';

const DAY = 24 * 60 * 60 * 1000;

function entry(at: number, partial: Partial<ChatEntry> = {}): ChatEntry {
  return { id: String(at), from: '나', mine: true, kind: 'text', text: '안녕', at, ...partial };
}

describe('대화 기록 프루닝', () => {
  it('최근 3일만 남기고 상한 200개를 넘으면 오래된 것부터 버린다', () => {
    const now = 1_700_000_000_000;
    const kept = pruneChat([entry(now - 4 * DAY), entry(now - 2 * DAY), entry(now)], now);
    expect(kept).toHaveLength(2);

    const many = Array.from({ length: 250 }, (_, i) => entry(now - (250 - i) * 1000));
    const capped = pruneChat(many, now);
    expect(capped).toHaveLength(200);
    expect(capped[0].at).toBe(now - 200 * 1000);
  });

  it('상호작용(콕/말랑공/인사) 기록도 프루닝에서 살아남는다', () => {
    const now = Date.now();
    const kept = pruneChat(
      [entry(now, { kind: 'interaction', text: '서연에게 콕 찔렀어요 👉 · 서연: 앗, 간지러워요' })],
      now,
    );
    expect(kept[0].kind).toBe('interaction');
  });
});

describe('대화 기록 저장소 (morakmorak:chat:v1)', () => {
  let store: Map<string, string>;

  beforeEach(() => {
    store = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('옛 공 상호작용 문구 기록은 loadChat에서 제외된다(공은 애니메이션·소리만)', () => {
    appendChat({ from: '나', mine: true, kind: 'text', text: '지금 흔들려요' });
    appendChat({
      from: '나',
      mine: true,
      kind: 'interaction',
      text: '서연에게 말랑공 던졌어요',
    });
    const loaded = loadChat();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].text).toBe('지금 흔들려요');
  });

  it('파일 기록은 첨부 메타와 함께 읽힌다', () => {
    appendChat({
      from: '친구',
      mine: false,
      kind: 'file',
      text: '메모.txt',
      attachment: { id: 'a1', fileName: '메모.txt', mimeType: 'text/plain', size: 12 },
    });
    const loaded = loadChat();
    expect(loaded[0].kind).toBe('file');
    expect(loaded[0].attachment?.id).toBe('a1');
  });

  it('clearChat은 저장소를 비워 설정·무대 양쪽에서 사라진다', () => {
    appendChat({ from: '나', mine: true, kind: 'text', text: '안녕' });
    expect(loadChat()).toHaveLength(1);
    expect(clearChat()).toEqual([]);
    expect(store.has('morakmorak:chat:v1')).toBe(false);
    expect(loadChat()).toEqual([]);
  });

  it('presenceMode 없는 구버전 저장은 자동이 기본, 수동 값은 보존된다', () => {
    store.set('morakmorak:prefs:v1', JSON.stringify({ presence: 'offline' }));
    const migrated = loadPrefs();
    expect(migrated.presenceMode).toBe('auto');
    expect(migrated.presence).toBe('offline');
  });

  it('수동으로 바꾼 presenceMode는 저장값 그대로 유지된다', () => {
    store.set(
      'morakmorak:prefs:v1',
      JSON.stringify({ presenceMode: 'manual', presence: 'away' }),
    );
    const loaded = loadPrefs();
    expect(loaded.presenceMode).toBe('manual');
    expect(loaded.presence).toBe('away');
    // 깨진 값은 자동/활동중으로 되돌린다.
    store.set(
      'morakmorak:prefs:v1',
      JSON.stringify({ presenceMode: '가끔', presence: '자는중' }),
    );
    expect(loadPrefs().presenceMode).toBe('auto');
    expect(loadPrefs().presence).toBe('online');
  });

  it('테마 기본값은 밝게(light), 저장된 선택은 존중한다', () => {
    expect(loadPrefs().darkMode).toBe('light');
    store.set('morakmorak:prefs:v1', JSON.stringify({}));
    expect(loadPrefs().darkMode).toBe('light');
    for (const darkMode of ['dark', 'system', 'light']) {
      store.set('morakmorak:prefs:v1', JSON.stringify({ darkMode }));
      expect(loadPrefs().darkMode).toBe(darkMode);
    }
    store.set('morakmorak:prefs:v1', JSON.stringify({ darkMode: '새벽' }));
    expect(loadPrefs().darkMode).toBe('light');
  });

  it('던지기 소리는 기본 켜짐이고 끈 저장값을 유지한다', () => {
    expect(loadPrefs().throwSound).toBe(true);
    store.set('morakmorak:prefs:v1', JSON.stringify({ throwSound: false }));
    expect(loadPrefs().throwSound).toBe(false);
    store.set('morakmorak:prefs:v1', JSON.stringify({}));
    expect(loadPrefs().throwSound).toBe(true);
  });

  it('캐릭터 크기는 0.4~1.6 범위로 보정된다', () => {
    store.set('morakmorak:prefs:v1', JSON.stringify({ characterScale: 9 }));
    expect(loadPrefs().characterScale).toBe(1.6);
    store.set('morakmorak:prefs:v1', JSON.stringify({ characterScale: 0.1 }));
    expect(loadPrefs().characterScale).toBe(0.4);
    store.set('morakmorak:prefs:v1', JSON.stringify({ characterScale: '큼' }));
    expect(loadPrefs().characterScale).toBe(0.6);
  });
});

describe('formatChatTime', () => {
  it('오늘이면 시:분, 다른 날이면 월/일 시:분', () => {
    const now = new Date(2026, 11, 18, 15, 0);
    expect(formatChatTime(new Date(2026, 11, 18, 9, 5).getTime(), now)).toBe('09:05');
    expect(formatChatTime(new Date(2026, 11, 16, 9, 5).getTime(), now)).toBe('12/16 09:05');
  });
});

describe('위치 버튼·드래그/고정 판정', () => {
  it('위치 버튼 자리 배정: 현재 x 순으로 벌려 교차하지 않는다', () => {
    expect(gatherSlots([80, 20, 50], 11, 86)).toEqual([86, 11, 48.5]);
    expect(gatherSlots([50], 11, 86)).toEqual([48.5]);
    expect(gatherSlots([], 11, 86)).toEqual([]);
  });

  it('길게 누르기: 안 움직이면 고정 토글, 드래그 중이면 놓을 때 예약', () => {
    expect(longPressDecision({ moved: false, pinned: false })).toBe('still-hold');
    expect(longPressDecision({ moved: false, pinned: true })).toBe('still-hold');
    expect(longPressDecision({ moved: true, pinned: false })).toBe('pin-on-drop');
    expect(longPressDecision({ moved: true, pinned: true })).toBe('unpin-on-drop');
  });

  it('드롭: 고정 예약/고정 중이면 고정, 들렸으면 자유 배치, 아니면 바닥 복귀', () => {
    expect(dropDecision({ pinOnDrop: true, pinned: false, laneOffset: 0 })).toBe('pin');
    expect(dropDecision({ pinOnDrop: false, pinned: true, laneOffset: 0 })).toBe('pin');
    expect(dropDecision({ pinOnDrop: false, pinned: false, laneOffset: 60 })).toBe('free');
    expect(dropDecision({ pinOnDrop: false, pinned: false, laneOffset: 10 })).toBe('floor');
  });

  it('채팅 상한은 200개로 통일됐다', () => {
    expect(CHAT_HISTORY_MAX).toBe(200);
  });

  it('parsePrefs는 깨진 값을 null로 돌려준다(멀티탭 동기화에서 무시)', () => {
    expect(parsePrefs(null)).toBeNull();
    expect(parsePrefs('깨짐')).toBeNull();
    expect(parsePrefs('42')).toBeNull();
    expect(parsePrefs(JSON.stringify({ awayMinutes: 0 }))?.awayMinutes).toBe(0);
  });

  it('parsePrefs는 새 캐릭터 종류를 유지하고 알 수 없는 종류는 방석으로 보정한다', () => {
    expect(parsePrefs(JSON.stringify({ variant: 'pudding' }))?.variant).toBe('pudding');
    expect(parsePrefs(JSON.stringify({ variant: 'sprout' }))?.variant).toBe('sprout');
    expect(parsePrefs(JSON.stringify({ variant: 'dragon' }))?.variant).toBe('cushion');
    expect(parsePrefs(JSON.stringify({ variant: 42 }))?.variant).toBe('cushion');
  });
});

describe('위치 버튼 의도 보관 (고정 해제 후 이동)', () => {
  let store: Map<string, string>;
  beforeEach(() => {
    store = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('requestStageGather는 고정 저장값을 지우고 한 번만 소비된다', () => {
    store.set('morakmorak:pins', JSON.stringify({ me: { x: 50, lane: 30 } }));
    requestStageGather();
    expect(store.has('morakmorak:pins')).toBe(false);
    expect(consumeStageGather()).toBe(true);
    expect(consumeStageGather()).toBe(false);
  });
});
