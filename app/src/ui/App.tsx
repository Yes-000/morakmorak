import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CELL_PRESETS,
  ENTRUST_PRESETS,
  cellSentence,
  emptyDay,
  exportCode,
  importCode,
  parseCardPayload,
  parseInvitePayload,
  seasonStage,
  shouldSuggestInvite,
  todayKey,
  weeklySummary,
  type AppState,
  type CardPayload,
  type Cell,
  type InvitePayload,
} from '../domain/model';
import { loadState, reduce, saveState, type Action } from '../application/store';
import { Character } from './Character';
import { Stage } from './Stage';
import { Settings } from './Settings';
import {
  LOCAL_GROUPS,
  groupMembers,
  loadPrefs,
  savePrefs,
  type Prefs,
} from './prefs';
import { Friends } from './Friends';
import { Onboarding } from './Onboarding';
import { CardReceive, InviteReceive } from './Receive';
import { copyText } from './links';

type Screen = 'home' | 'cell' | 'craving' | 'evening' | 'friends' | 'records' | 'settings';

type PendingLink =
  | { kind: 'invite'; payload: InvitePayload }
  | { kind: 'card'; payload: CardPayload }
  | null;

function parsePendingLink(): PendingLink {
  const hash = window.location.hash.replace(/^#/, '');
  const params = new URLSearchParams(hash);
  const invite = params.get('invite');
  if (invite) {
    const payload = parseInvitePayload(invite);
    if (payload) return { kind: 'invite', payload };
  }
  // 표준 봉인 해시는 #seal=, 구 모바일 #card=도 함께 읽는다.
  const card = params.get('seal') ?? params.get('card');
  if (card) {
    const payload = parseCardPayload(card);
    if (payload) return { kind: 'card', payload };
  }
  return null;
}

export default function App() {
  const [state, setState] = useState(loadState);
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const [screen, setScreen] = useState<Screen>('home');
  const [toast, setToast] = useState<string | null>(null);
  const [pendingLink, setPendingLink] = useState<PendingLink>(parsePendingLink);
  const [reviewingOnboarding, setReviewingOnboarding] = useState(false);
  const toastTimer = useRef<number | undefined>(undefined);

  const today = todayKey();
  const day = state.days[today] ?? emptyDay(today);

  useEffect(() => saveState(state), [state]);
  useEffect(() => savePrefs(prefs), [prefs]);

  // 다크 모드: 시스템/라이트/다크를 문서 테마로 반영한다.
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = prefs.darkMode === 'dark' || (prefs.darkMode === 'system' && mq.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [prefs.darkMode]);

  function patchPrefs(patch: Partial<Prefs>) {
    setPrefs((prev) => ({ ...prev, ...patch }));
  }

  function dispatch(action: Action): boolean {
    const r = reduce(state, action, today);
    setState(r.state);
    return r.stitchGranted;
  }

  function showToast(msg: string) {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 4000);
  }

  function clearPendingLink() {
    setPendingLink(null);
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  if (state.settings.hide) {
    return (
      <main className="app hide-mode">
        <p className="hide-dot" aria-label="가림 모드" />
        <button className="text-btn" onClick={() => dispatch({ type: 'toggleHide' })}>
          돌아가기
        </button>
      </main>
    );
  }

  const showOnboarding = !pendingLink && (!state.onboardingDone || reviewingOnboarding);

  const isHome = !pendingLink && !showOnboarding && screen === 'home';
  const showChrome = !pendingLink && !showOnboarding;

  return (
    <main className={isHome ? 'app app-home' : 'app'}>
      {showChrome &&
        (isHome ? (
          <div className="corner-bar">
            <button
              type="button"
              className="corner-btn"
              aria-label="오늘의 한 칸 열기"
              title="오늘의 한 칸"
              onClick={() => setScreen('cell')}
            >
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                <rect x="4" y="4" width="16" height="16" rx="3" fill="none" stroke="currentColor" strokeWidth="1.8" />
                <rect x="4" y="4" width="8" height="8" rx="3" fill="currentColor" />
                <path d="M12 4v16M4 12h16" stroke="currentColor" strokeWidth="1.8" />
              </svg>
              {shouldSuggestInvite(state, today) && <span className="corner-dot" aria-hidden="true" />}
            </button>
            <span className="corner-spacer" />
            <button
              type="button"
              className="corner-btn"
              aria-label="친구 열기"
              title="친구"
              onClick={() => setScreen('friends')}
            >
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                <circle cx="9" cy="8.5" r="3.2" fill="none" stroke="currentColor" strokeWidth="1.8" />
                <path d="M3.5 19c.8-3 2.9-4.5 5.5-4.5S13.7 16 14.5 19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                <circle cx="17" cy="9.5" r="2.6" fill="none" stroke="currentColor" strokeWidth="1.8" />
                <path d="M16.5 14.6c2.2.2 3.6 1.6 4.2 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            </button>
            <button
              type="button"
              className="corner-btn"
              aria-label="기록 열기"
              title="기록"
              onClick={() => setScreen('records')}
            >
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                <path d="M5 5.5h14M5 12h14M5 18.5h9" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
              </svg>
            </button>
            <button
              type="button"
              className="corner-btn"
              aria-label="설정 열기"
              title="설정"
              onClick={() => setScreen('settings')}
            >
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                <path d="M4 7h9M17.5 7H20M4 17h3.5M12 17h8" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
                <circle cx="15" cy="7" r="2.4" fill="none" stroke="currentColor" strokeWidth="1.9" />
                <circle cx="9.5" cy="17" r="2.4" fill="none" stroke="currentColor" strokeWidth="1.9" />
              </svg>
            </button>
          </div>
        ) : (
          <header className="header">
            <button
              type="button"
              className="back-btn"
              aria-label="옆자리 무대로 돌아가기"
              onClick={() => setScreen('home')}
            >
              <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">
                <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              옆자리
            </button>
            {screen !== 'settings' && (
              <button
                type="button"
                className="corner-btn"
                aria-label="설정 열기"
                title="설정"
                onClick={() => setScreen('settings')}
              >
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                  <path d="M4 7h9M17.5 7H20M4 17h3.5M12 17h8" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
                  <circle cx="15" cy="7" r="2.4" fill="none" stroke="currentColor" strokeWidth="1.9" />
                  <circle cx="9.5" cy="17" r="2.4" fill="none" stroke="currentColor" strokeWidth="1.9" />
                </svg>
              </button>
            )}
          </header>
        ))}

      {pendingLink?.kind === 'invite' && (
        <InviteReceive
          payload={pendingLink.payload}
          swirl={state.settings.swirl}
          alreadyFriend={state.friends.some((f) => f.id === pendingLink.payload.id)}
          onRegister={() => {
            dispatch({ type: 'addFriend', payload: pendingLink.payload });
            clearPendingLink();
            setScreen('friends');
            showToast('친구로 등록했어요. 이 기기에만 남아요.');
          }}
          onDismiss={clearPendingLink}
        />
      )}

      {pendingLink?.kind === 'card' && (
        <CardReceive
          payload={pendingLink.payload}
          today={today}
          swirl={state.settings.swirl}
          alreadySaved={state.receivedCards.some((c) => c.id === pendingLink.payload.id)}
          onSave={() => {
            dispatch({ type: 'addCard', payload: pendingLink.payload });
            clearPendingLink();
            setScreen('friends');
            showToast('보관함에 넣었어요. 열람 여부는 알려지지 않아요.');
          }}
          onDismiss={() => {
            clearPendingLink();
            setScreen('friends');
          }}
        />
      )}

      {showOnboarding && (
        <Onboarding
          initialCell={state.cell}
          cushionColor={state.profile.cushionColor}
          swirl={state.settings.swirl}
          stitches={state.totalStitches}
          onComplete={(cell) => {
            dispatch({ type: 'completeOnboarding', cell });
            setReviewingOnboarding(false);
          }}
        />
      )}

      {!pendingLink && !showOnboarding && screen === 'home' && (
        <Home prefs={prefs} state={state} />
      )}

      {!pendingLink && !showOnboarding && screen === 'cell' && (
        <CellPanel
          state={state}
          day={day}
          suggestInvite={shouldSuggestInvite(state, today)}
          onCraving={() => {
            const granted = dispatch({ type: 'startCraving' });
            if (granted) showToast('한 땀이 수놓아졌어요.');
            setScreen('craving');
          }}
          onEvening={() => setScreen('evening')}
          onPlus={() => {
            dispatch({ type: 'plus' });
            showToast('기록했어요. 되돌리려면 기록에서 지울 수 있어요.');
          }}
          onPostponed={() => {
            dispatch({ type: 'postponed' });
            showToast('미룬 것도 기록이에요.');
          }}
          onUncounted={() => {
            dispatch({ type: 'uncounted' });
            showToast('세지 않을게요. 쉼표로만 남겨둘게요.');
          }}
          onChangeCell={(cell) => dispatch({ type: 'changeCell', cell })}
          onInviteAccept={() => setScreen('friends')}
          onInviteDecline={() => {
            dispatch({ type: 'declineInvite' });
            showToast('알겠어요. 한동안 다시 묻지 않을게요.');
          }}
        />
      )}

      {!pendingLink && !showOnboarding && screen === 'craving' && (
        <Craving
          cell={state.cell}
          swirl={state.settings.swirl}
          cushionColor={state.profile.cushionColor}
          stitches={state.totalStitches}
          stitchToday={day.stitchGranted}
          onEnd={(kind) => {
            if (kind === 'smoked') dispatch({ type: 'plus' });
            if (kind === 'postponed') dispatch({ type: 'postponed' });
            showToast(
              kind === 'held'
                ? '한 칸 지켰어요.'
                : kind === 'postponed'
                  ? '여기까지 같이 있었어요.'
                  : '여기까지 왔어요. 한 땀 남겨둘게요.',
            );
            setScreen('home');
          }}
        />
      )}

      {!pendingLink && !showOnboarding && screen === 'evening' && (
        <Evening
          state={state}
          day={day}
          onFold={(tomorrowCell, line) => {
            const granted = dispatch({ type: 'fold', tomorrowCell, line });
            showToast(granted ? '오늘을 접었어요. 한 땀이 수놓아졌어요.' : '오늘을 접었어요.');
            setScreen('home');
          }}
        />
      )}

      {!pendingLink && !showOnboarding && screen === 'friends' && (
        <Friends
          state={state}
          today={today}
          prefs={prefs}
          onPrefs={patchPrefs}
          onSetProfile={(name, cushionColor) => dispatch({ type: 'setProfile', name, cushionColor })}
          onSetShareMode={(mode) => dispatch({ type: 'setShareMode', mode })}
          onOpenCard={(cardId) => dispatch({ type: 'openCard', cardId })}
          showToast={showToast}
        />
      )}

      {!pendingLink && !showOnboarding && screen === 'records' && (
        <Records
          state={state}
          today={today}
          onUndoPlus={() => dispatch({ type: 'undoPlus' })}
          onOpenSettings={() => setScreen('settings')}
          onImport={(code) => {
            const merged = importCode(state, code);
            if (!merged) {
              showToast('코드를 읽지 못했어요. 내보내기 코드가 맞는지 확인해주세요.');
              return false;
            }
            dispatch({ type: 'replaceState', state: merged });
            showToast('가져왔어요. 기록은 최근 수정이, 한 땀은 큰 값이 남았어요.');
            return true;
          }}
          onReset={() => {
            dispatch({ type: 'reset' });
            showToast('기록을 모두 지웠어요.');
            setScreen('home');
          }}
          showToast={showToast}
        />
      )}

      {!pendingLink && !showOnboarding && screen === 'settings' && (
        <Settings
          prefs={prefs}
          onPrefs={patchPrefs}
          profileName={state.profile.name}
          cushionColor={state.profile.cushionColor}
          onSetProfile={(name, cushionColor) => dispatch({ type: 'setProfile', name, cushionColor })}
          swirl={state.settings.swirl}
          onToggleSwirl={() => dispatch({ type: 'toggleSwirl' })}
          activityShare={state.settings.activityShare}
          onToggleActivityShare={() => dispatch({ type: 'toggleActivityShare' })}
          onToggleHide={() => dispatch({ type: 'toggleHide' })}
          onReviewOnboarding={() => setReviewingOnboarding(true)}
          stitches={state.totalStitches}
        />
      )}

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}

    </main>
  );
}

// 첫 화면 = 무대만. 배경 장식·카드·탭바 없이 단색 바탕에
// 캐릭터들이 하단 가장자리에 서 있고, 아래 알약 채팅 입력만 남는다.
// 한 칸·흔들려·기록은 모서리 아이콘을 눌러 패널/화면으로 접근한다.
function Home(props: { prefs: Prefs; state: AppState }) {
  const { state, prefs } = props;
  const group = LOCAL_GROUPS.find((g) => g.id === prefs.activeGroupId) ?? LOCAL_GROUPS[0];
  return (
    <section className="screen home-screen">
      <Stage
        key={group.id}
        prefs={prefs}
        swirl={state.settings.swirl}
        activityShare={state.settings.activityShare}
        myLabel={state.profile.name.trim() || '나'}
        myColor={state.profile.cushionColor}
        stitches={state.totalStitches}
        members={groupMembers(group.id)}
        groupName={group.name}
      />
    </section>
  );
}

// 오늘의 한 칸 패널: 첫 화면에서 치운 카드·버튼들이 여기로 모인다.
function CellPanel(props: {
  state: AppState;
  day: ReturnType<typeof emptyDay>;
  suggestInvite: boolean;
  onCraving: () => void;
  onEvening: () => void;
  onPlus: () => void;
  onPostponed: () => void;
  onUncounted: () => void;
  onChangeCell: (cell: Cell) => void;
  onInviteAccept: () => void;
  onInviteDecline: () => void;
}) {
  const { state, day } = props;
  const [changing, setChanging] = useState(false);
  return (
    <section className="screen">
      <p className="core-line">결정은 미루고, 옆자리는 지킨다</p>
      <h1>오늘의 한 칸</h1>

      <div className="card">
        <div className="home-cell-line">
          <span className="cell-label">오늘의 한 칸</span>
          <span className="stitch-count" aria-label={`한 땀 ${state.totalStitches}개`}>
            한 땀 {state.totalStitches}
          </span>
        </div>
        <p className="cell-sentence" title={cellSentence(state.cell)}>
          {state.cell.trigger} · {state.cell.action}
        </p>
        {state.entrustedLine && (
          <p className="entrusted">어제의 내가 맡긴 말 · “{state.entrustedLine}”</p>
        )}
        <button className="text-btn home-change" onClick={() => setChanging((v) => !v)}>
          한 칸 바꾸기
        </button>
        {changing && (
          <div className="chips">
            {CELL_PRESETS.map((c) => (
              <button
                key={c.trigger}
                className="chip"
                onClick={() => {
                  props.onChangeCell(c);
                  setChanging(false);
                }}
              >
                {c.trigger}
              </button>
            ))}
          </div>
        )}
      </div>

      {props.suggestInvite && (
        <div className="card invite-suggest">
          <span className="cell-label">옆자리 초대</span>
          <p>돌아온 날이 쌓였어요. 옆자리에 응원해줄 친구를 초대해볼까요? 개수는 보이지 않아요.</p>
          <div className="sub-row">
            <button className="sub-btn" onClick={props.onInviteAccept}>
              친구 초대하기
            </button>
            <button className="sub-btn" onClick={props.onInviteDecline}>
              지금은 혼자 할래요
            </button>
          </div>
        </div>
      )}

      <button className="primary" onClick={props.onCraving}>
        지금 흔들려
      </button>
      <div className="sub-row">
        <button className="sub-btn" onClick={props.onPlus}>
          +1 기록
        </button>
        <button className="sub-btn" onClick={props.onPostponed}>
          미뤘어요
        </button>
        <button className="sub-btn" onClick={props.onUncounted}>
          이건 세지 않을래
        </button>
      </div>
      <button className="sub-btn wide" onClick={props.onEvening}>
        저녁 접기
      </button>
      <p className="background-info">
        {day.postponed > 0 && <>오늘 {day.postponed}번 미뤘어요 · </>}
        {day.count === null ? '아직 기록 없음 (0개비와는 달라요)' : `오늘 ${day.count}개비`}
      </p>
    </section>
  );
}

function Craving(props: {
  cell: Cell;
  swirl: boolean;
  cushionColor: string;
  stitches: number;
  stitchToday: boolean;
  onEnd: (kind: 'held' | 'postponed' | 'smoked') => void;
}) {
  const [left, setLeft] = useState(180);
  const [extra, setExtra] = useState(false);
  useEffect(() => {
    const id = window.setInterval(() => setLeft((v) => Math.max(0, v - 1)), 1000);
    return () => window.clearInterval(id);
  }, []);
  const mm = String(Math.floor(left / 60)).padStart(2, '0');
  const ss = String(left % 60).padStart(2, '0');
  const alternatives = useMemo(
    () => [props.cell.action, '물 한 모금 마시기', '창밖 3분 보기', '노래 한 곡 듣기'],
    [props.cell.action],
  );
  const [picked, setPicked] = useState(alternatives[0]);

  return (
    <section className="screen">
      <p className="core-line">어제의 나와 같이 앉아 있어요</p>
      <h1>3분만 같이 있어요</h1>
      <div className="stage pair">
        <Character label="어제의 나" size={112} bodyColor="#96d09b" swirl={props.swirl} bubble="옆에 앉아 있어요" />
        <Character label="나" size={112} swirl={props.swirl} bodyColor={props.cushionColor} stitches={props.stitches} />
      </div>
      <p className="timer" aria-label={`남은 시간 ${mm}분 ${ss}초`}>
        {mm}:{ss}
      </p>
      {!props.stitchToday && <p className="hint">오늘 한 땀은 여기까지 쌓였어요</p>}
      <div className="chips center">
        {alternatives.map((a) => (
          <button key={a} className={picked === a ? 'chip picked' : 'chip'} onClick={() => setPicked(a)}>
            {a}
          </button>
        ))}
      </div>
      <div className="end-row">
        <button className="sub-btn" onClick={() => props.onEnd('held')}>
          버텼어요
        </button>
        <button className="sub-btn" onClick={() => props.onEnd('postponed')}>
          미뤘어요
        </button>
        <button className="sub-btn" onClick={() => props.onEnd('smoked')}>
          피웠어 · +1 기록
        </button>
      </div>
      {!extra && left === 0 && (
        <button
          className="text-btn"
          onClick={() => {
            setExtra(true);
            setLeft(420);
          }}
        >
          7분 더 같이 있기
        </button>
      )}
    </section>
  );
}

function Evening(props: {
  state: AppState;
  day: ReturnType<typeof emptyDay>;
  onFold: (tomorrowCell: Cell, line: string | null) => void;
}) {
  const { state, day } = props;
  const [tomorrow, setTomorrow] = useState<Cell>(state.tomorrowCell ?? state.cell);
  const [line, setLine] = useState<string | null>(null);
  const [showCount, setShowCount] = useState(false);
  return (
    <section className="screen">
      <p className="core-line">저녁에 맡기고, 아침에 받아요</p>
      <h1>오늘을 접어요</h1>

      <div className="card">
        <span className="cell-label">받는 자리</span>
        <p>{state.entrustedLine ? `어제 맡긴 말 · “${state.entrustedLine}”` : '오늘도 한 칸이면 돼요.'}</p>
      </div>

      <div className="card">
        <span className="cell-label">오늘의 사실</span>
        {day.postponed > 0 && <p>오늘 {day.postponed}번 미뤘어요.</p>}
        <p>오늘 한 칸은 “{state.cell.trigger}”였어요.</p>
        <button className="text-btn" onClick={() => setShowCount((v) => !v)}>
          {showCount
            ? day.count === null
              ? '아직 기록 없음'
              : `오늘 ${day.count}개비`
            : '개수 보기'}
        </button>
      </div>

      <div className="card">
        <span className="cell-label">내일 한 칸</span>
        <div className="chips">
          {CELL_PRESETS.map((c) => (
            <button
              key={c.trigger}
              className={tomorrow.trigger === c.trigger ? 'chip picked' : 'chip'}
              onClick={() => setTomorrow(c)}
            >
              {c.trigger === state.cell.trigger ? '오늘과 같은 한 칸' : c.trigger}
            </button>
          ))}
        </div>
        <span className="cell-label">내일의 나에게 한 줄 맡기기</span>
        <div className="chips">
          {ENTRUST_PRESETS.map((l) => (
            <button key={l} className={line === l ? 'chip picked' : 'chip'} onClick={() => setLine(l)}>
              {l}
            </button>
          ))}
        </div>
      </div>

      <button className="primary" onClick={() => props.onFold(tomorrow, line)}>
        이대로 접기
      </button>
    </section>
  );
}

function Records(props: {
  state: AppState;
  today: string;
  onUndoPlus: () => void;
  onOpenSettings: () => void;
  onImport: (code: string) => boolean;
  onReset: () => void;
  showToast: (msg: string) => void;
}) {
  const { state } = props;
  const days = Object.values(state.days).sort((a, b) => b.date.localeCompare(a.date));
  const weekly = weeklySummary(state, props.today);
  const season = seasonStage(state.totalStitches);
  const [importText, setImportText] = useState('');
  const [showExport, setShowExport] = useState(false);
  const code = showExport ? exportCode(state) : '';

  return (
    <section className="screen">
      <p className="core-line">미룬 횟수가 먼저, 개수는 뒤에</p>
      <h1>기록</h1>
      <p className="background-info">
        방석에 한 땀 {state.totalStitches}개가 수놓아졌어요. 지금 무늬는 {season.name}예요.
      </p>

      <div className="card">
        <span className="cell-label">이번 주 패턴</span>
        <div className="week-row" aria-label="최근 7일">
          {weekly.days.map((d) => (
            <div key={d.date} className={d.hasRecord ? 'week-day recorded' : 'week-day'}>
              <span className="week-weekday">{d.weekday}</span>
              <span className="week-mark" aria-hidden="true">
                {d.postponed > 0 ? '◐' : d.hasRecord ? '●' : '○'}
              </span>
              <span className="hint">
                {d.postponed > 0
                  ? `미룸\n${d.postponed}번`
                  : d.countRecorded
                    ? `${d.count}개비`
                    : d.hasRecord
                      ? '기록 있음'
                      : '기록 없음'}
              </span>
            </div>
          ))}
        </div>
        {weekly.lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>

      {days.length === 0 && <p className="hint">아직 기록이 없어요. 오늘 한 칸부터 시작해요.</p>}
      <ul className="record-list">
        {days.map((d) => (
          <li key={d.date} className="record-row">
            <span>{d.date}</span>
            <span>
              {d.postponed > 0 && `${d.postponed}번 미룸 · `}
              {d.count === null ? '기록 없음' : `${d.count}개비`}
              {d.uncounted > 0 && ` · 쉼표 ${d.uncounted}`}
              {d.stitchGranted && ' · 한 땀'}
            </span>
          </li>
        ))}
      </ul>
      <button className="sub-btn wide" onClick={props.onUndoPlus}>
        오늘 +1 되돌리기
      </button>

      <h2>데이터 옮기기</h2>
      <div className="card">
        <p>
          계정이 없어서 기록은 이 기기에만 있어요. 코드를 복사해두면 다른 기기에서 가져올 수
          있어요.
        </p>
        <button className="sub-btn wide" onClick={() => setShowExport((v) => !v)}>
          {showExport ? '내보내기 코드 숨기기' : '내보내기 코드 보기'}
        </button>
        {showExport && (
          <>
            <textarea className="text-input code-input" readOnly value={code} rows={4} onFocus={(e) => e.target.select()} />
            <button
              className="sub-btn wide"
              onClick={async () => {
                const ok = await copyText(code);
                props.showToast(ok ? '내보내기 코드를 복사했어요.' : '복사가 안 됐어요. 코드를 길게 눌러 복사해주세요.');
              }}
            >
              코드 복사
            </button>
          </>
        )}
        <span className="cell-label">가져오기</span>
        <textarea
          className="text-input code-input"
          value={importText}
          rows={4}
          placeholder="MORAK1.… 코드를 붙여넣으세요 (데스크톱 코드도 돼요)"
          onChange={(e) => setImportText(e.target.value)}
        />
        <button
          className="sub-btn wide"
          onClick={() => {
            if (props.onImport(importText)) setImportText('');
          }}
        >
          코드로 가져오기
        </button>
        <p className="hint">
          병합 규칙: 날짜별 기록은 더 최근에 수정한 쪽이, 한 땀은 큰 값이, 설정은 가져온 값이
          남아요.
        </p>
      </div>

      <button className="sub-btn wide" onClick={props.onOpenSettings}>
        설정 열기 (프로필·캐릭터·말풍선·무대·테마)
      </button>
      <button
        className="sub-btn wide danger"
        onClick={() => {
          if (window.confirm('기록을 모두 지울까요? 되돌릴 수 없어요.')) props.onReset();
        }}
      >
        기록 모두 지우기
      </button>
      <p className="hint">기록은 이 기기에만 저장돼요. 계정도, 서버 전송도 없어요.</p>
    </section>
  );
}
