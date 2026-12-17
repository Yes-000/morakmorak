import { useCallback, useEffect, useRef, useState } from 'react';
import { Character, Presence } from './Character';
import type { ActivitySettings, MyActivity } from '../shared/types';
import { DEFAULT_SETTINGS } from '../shared/types';

// 데모 친구 활동은 스크립트 시드다. 실제 앱/웹사이트를 감지하지 않는다(§5.8).
const FRIENDS = [
  { id: 'seoyeon', name: '서연', color: '#C9D8B6', activity: 'Chrome 하는 중', reply: '옆에 앉아 있어요' },
  { id: 'jiho', name: '지호', color: '#BFD3DD', activity: '문서 작업 중', reply: '마무리 잘해요' },
  { id: 'minjun', name: '민준', color: '#EBC7A8', activity: '음악 듣는 중', reply: '노래 한 곡 같이 들을까요?' },
] as const;

const MANUAL_PRESETS = ['음악 듣는 중', '문서 작업 중', '쉬는 중', '커피 마시는 중', '산책 중'];
const CELL_PRESETS = [
  '점심 후 한 개비, 물 먼저 마시고 3분 앉아 있기',
  '출근길 첫 한 개비, 물 한 모금 마시고 3분 걷기',
  '커피와 함께 피우는 한 개비, 커피만 먼저 마시고 3분 앉아 있기',
  '퇴근 후 한 개비, 샤워 먼저 하고 3분 앉아 있기',
];

interface LocalState {
  date: string;
  cell: string;
  count: number | null;
  postponed: number;
}

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function loadLocal(): LocalState {
  try {
    const raw = localStorage.getItem('morakmorak-desktop:v1');
    if (raw) {
      const parsed = JSON.parse(raw) as LocalState;
      if (parsed.date === todayKey()) return parsed;
      return { date: todayKey(), cell: parsed.cell, count: null, postponed: 0 };
    }
  } catch {
    /* 무시 */
  }
  return { date: todayKey(), cell: CELL_PRESETS[0], count: null, postponed: 0 };
}

/** 친구 상태는 1분마다 한 칸씩 돌아가며 걷기/졸기/잠자기를 모두 보여준다(데모 연출). */
function friendPresence(index: number, phase: number): Presence {
  const order: Presence[] = ['online', 'away', 'offline'];
  return order[(index + phase) % 3];
}

export function App() {
  const [panelOpen, setPanelOpen] = useState(
    () => new URLSearchParams(location.search).get('panel') === '1',
  );
  const [hovered, setHovered] = useState<string | null>(null);
  const hoverTimer = useRef<number | null>(null);
  const [phase, setPhase] = useState(0);
  const [local, setLocal] = useState<LocalState>(loadLocal);
  const [message, setMessage] = useState('');
  const [target, setTarget] = useState<string>('seoyeon');
  const [friendBubble, setFriendBubble] = useState<{ id: string; text: string } | null>(null);
  const [timerLeft, setTimerLeft] = useState<number | null>(null);
  const [activity, setActivity] = useState<MyActivity>({
    label: null,
    previewCategory: null,
    settings: { ...DEFAULT_SETTINGS },
  });

  useEffect(() => {
    localStorage.setItem('morakmorak-desktop:v1', JSON.stringify(local));
  }, [local]);

  useEffect(() => {
    const t = setInterval(() => setPhase((p) => p + 1), 60_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    window.morak?.setPanelOpen(panelOpen);
  }, [panelOpen]);

  useEffect(() => {
    const onToggle = () => setPanelOpen((o) => !o);
    window.addEventListener('morak:toggle-panel', onToggle);
    return () => window.removeEventListener('morak:toggle-panel', onToggle);
  }, []);

  useEffect(() => {
    if (!window.morak) return;
    void window.morak.getActivity().then(setActivity);
    return window.morak.onActivity(setActivity);
  }, []);

  useEffect(() => {
    if (timerLeft === null || timerLeft <= 0) return;
    const t = setTimeout(() => setTimerLeft(timerLeft - 1), 1000);
    return () => clearTimeout(t);
  }, [timerLeft]);

  const handleHover = useCallback((id: string, hovering: boolean) => {
    if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
    if (hovering) {
      // 데스크톱 호버 180ms 지연 후 말풍선 (§5.1)
      hoverTimer.current = window.setTimeout(() => setHovered(id), 180);
    } else {
      setHovered((h) => (h === id ? null : h));
    }
  }, []);

  const updateSettings = useCallback(
    async (patch: Partial<ActivitySettings>) => {
      if (window.morak) {
        setActivity(await window.morak.setSettings(patch));
      } else {
        // 브라우저 개발 모드 폴백: 감지 없이 수동 상태만
        setActivity((a) => {
          const settings = { ...a.settings, ...patch };
          return {
            settings,
            previewCategory: null,
            label: settings.sharing ? settings.manualStatus : null,
          };
        });
      }
    },
    [],
  );

  const sendMessage = () => {
    const text = message.trim();
    if (!text) return;
    setMessage('');
    const friend = FRIENDS.find((f) => f.id === target) ?? FRIENDS[0];
    setFriendBubble({ id: friend.id, text });
    window.setTimeout(() => setFriendBubble({ id: friend.id, text: friend.reply }), 2200);
    window.setTimeout(() => setFriendBubble(null), 5200);
  };

  const bubbleFor = (id: string, activityText: string | null): string | null => {
    if (friendBubble?.id === id) return friendBubble.text;
    if (hovered === id) return activityText;
    return null;
  };

  const timerLabel =
    timerLeft === null
      ? '지금 흔들려 · 3분 같이 앉기'
      : timerLeft > 0
        ? `옆에 앉아 있어요 · ${Math.floor(timerLeft / 60)}:${String(timerLeft % 60).padStart(2, '0')}`
        : '3분 지났어요. 버텨도 피워도 한 땀은 남아요';

  return (
    <div
      className="root"
      onPointerMove={(e) => {
        const interactive = (e.target as HTMLElement).closest('[data-interactive]');
        window.morak?.setInteractive(Boolean(interactive));
      }}
      onPointerLeave={() => window.morak?.setInteractive(false)}
    >
      {panelOpen && (
        <section className="panel" data-interactive="true" aria-label="모락모락 패널">
          <header className="panel-head">
            <div>
              <p className="core-line">결정은 미루고, 옆자리는 지킨다.</p>
              <h1>오늘 지킬 건 한 칸이면 돼요</h1>
            </div>
            <button type="button" className="ghost" onClick={() => setPanelOpen(false)}>
              닫기
            </button>
          </header>

          <label className="field">
            <span>오늘의 한 칸</span>
            <select
              value={local.cell}
              onChange={(e) => setLocal((s) => ({ ...s, cell: e.target.value }))}
            >
              {CELL_PRESETS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            className="primary"
            onClick={() => setTimerLeft(timerLeft === null || timerLeft <= 0 ? 180 : null)}
          >
            {timerLabel}
          </button>

          <div className="row">
            <button
              type="button"
              onClick={() => setLocal((s) => ({ ...s, count: (s.count ?? 0) + 1 }))}
            >
              +1 기록
            </button>
            <button
              type="button"
              onClick={() => setLocal((s) => ({ ...s, postponed: s.postponed + 1 }))}
            >
              미뤘어요
            </button>
            <span className="background-info">
              오늘 미룬 횟수 {local.postponed}번
              {local.count !== null && ` · ${local.count}개비`}
            </span>
          </div>

          <div className="row message-row">
            <select value={target} onChange={(e) => setTarget(e.target.value)} aria-label="받을 친구">
              {FRIENDS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <input
              value={message}
              maxLength={40}
              placeholder="짧은 한마디 (이 기기에서만 보여요)"
              onChange={(e) => setMessage(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && sendMessage()}
            />
            <button type="button" onClick={sendMessage}>
              보내기
            </button>
          </div>
          <p className="note">데모 친구예요. 메시지는 서버로 가지 않고 이 화면에서만 보여요.</p>

          <fieldset className="activity-settings">
            <legend>내 활동 표시</legend>
            <label className="check">
              <input
                type="checkbox"
                checked={activity.settings.sharing}
                onChange={(e) => void updateSettings({ sharing: e.target.checked })}
              />
              활동 공유 켜기 (기본 꺼짐)
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={activity.settings.allowAppName}
                disabled={!activity.settings.sharing}
                onChange={(e) => void updateSettings({ allowAppName: e.target.checked })}
              />
              앱 이름까지 표시 (허용 목록에 있는 앱만, 기본은 카테고리만)
            </label>
            <label className="field">
              <span>수동 상태 (감지가 안 될 때)</span>
              <select
                value={activity.settings.manualStatus ?? ''}
                onChange={(e) =>
                  void updateSettings({ manualStatus: e.target.value || null })
                }
              >
                <option value="">표시 안 함</option>
                {MANUAL_PRESETS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
            <p className="note">
              미리보기 — 설정 화면에서만 계속 보여요:{' '}
              {activity.label ?? activity.previewCategory ?? '말풍선 없음'}
            </p>
            <p className="note">
              프로세스 이름만 읽고 창 제목은 읽지 않아요. 활동 기록은 저장하지 않아요.
            </p>
          </fieldset>
        </section>
      )}

      <div className="stage">
        <p className="hint">캐릭터에 마우스를 올려보세요 · 친구 활동은 데모 장면이에요</p>
        <div className="characters">
          {FRIENDS.map((f, i) => (
            <Character
              key={f.id}
              name={f.name}
              bodyColor={f.color}
              presence={friendPresence(i, phase)}
              bubble={bubbleFor(f.id, f.activity)}
              demo
              wanderClass={`wander-${i}`}
              onHoverChange={(h) => handleHover(f.id, h)}
              onClick={() => setPanelOpen(true)}
            />
          ))}
          <Character
            name="나"
            bodyColor="#F3E5C8"
            presence="online"
            bubble={bubbleFor('me', activity.label)}
            wanderClass="wander-me"
            onHoverChange={(h) => handleHover('me', h)}
            onClick={() => setPanelOpen(true)}
          />
        </div>
        <div className="floor" aria-hidden="true" />
      </div>
    </div>
  );
}
