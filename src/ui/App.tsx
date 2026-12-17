import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CELL_PRESETS,
  ENTRUST_PRESETS,
  cellSentence,
  emptyDay,
  todayKey,
  type Cell,
} from '../domain/model';
import { loadState, reduce, saveState, type Action } from '../application/store';
import { Character } from './Character';

type Screen = 'home' | 'craving' | 'evening' | 'records';

export default function App() {
  const [state, setState] = useState(loadState);
  const [screen, setScreen] = useState<Screen>('home');
  const [toast, setToast] = useState<string | null>(null);
  const [bubble, setBubble] = useState<string | null>(null);
  const bubbleTimer = useRef<number | undefined>(undefined);
  const toastTimer = useRef<number | undefined>(undefined);

  const today = todayKey();
  const day = state.days[today] ?? emptyDay(today);

  useEffect(() => saveState(state), [state]);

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

  // 활동/상태 표시는 상시 노출 금지 — 탭/호버/포커스 시에만 말풍선으로, 2.4초 뒤 소멸.
  function showBubble() {
    if (state.settings.hide) return;
    setBubble('옆자리를 지키는 중');
    window.clearTimeout(bubbleTimer.current);
    bubbleTimer.current = window.setTimeout(() => setBubble(null), 2400);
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

  return (
    <main className="app">
      <header className="header">
        <span className="logo" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="24" height="24">
            <path d="M12 20 C8 17 16 15 14 11 C12.8 8.8 8.5 9.5 9.8 6" fill="none" stroke="#8A8178" strokeWidth="1.9" strokeLinecap="round" />
          </svg>
          모락모락
        </span>
        <button className="text-btn" onClick={() => setScreen('records')}>
          설정
        </button>
      </header>

      {screen === 'home' && (
        <Home
          state={state}
          day={day}
          bubble={bubble}
          onCharacterTap={showBubble}
          onCraving={() => {
            const granted = dispatch({ type: 'startCraving' });
            if (granted) showToast('한 땀이 수놓아졌어요.');
            setScreen('craving');
          }}
          onPlus={() => {
            dispatch({ type: 'plus' });
            showToast('기록했어요. 되돌리려면 기록 탭에서 지울 수 있어요.');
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
        />
      )}

      {screen === 'craving' && (
        <Craving
          cell={state.cell}
          swirl={state.settings.swirl}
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

      {screen === 'evening' && (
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

      {screen === 'records' && (
        <Records
          state={state}
          onUndoPlus={() => dispatch({ type: 'undoPlus' })}
          onToggleSwirl={() => dispatch({ type: 'toggleSwirl' })}
          onToggleHide={() => dispatch({ type: 'toggleHide' })}
          onReset={() => {
            dispatch({ type: 'reset' });
            showToast('기록을 모두 지웠어요.');
            setScreen('home');
          }}
        />
      )}

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}

      <nav className="tabbar" aria-label="화면 이동">
        {(
          [
            ['home', '오늘'],
            ['craving', '흔들려'],
            ['evening', '저녁 접기'],
            ['records', '기록'],
          ] as [Screen, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            className={screen === key ? 'tab active' : 'tab'}
            aria-current={screen === key ? 'page' : undefined}
            onClick={() => {
              if (key === 'craving' && screen !== 'craving') {
                const granted = dispatch({ type: 'startCraving' });
                if (granted) showToast('한 땀이 수놓아졌어요.');
              }
              setScreen(key);
            }}
          >
            {label}
          </button>
        ))}
      </nav>
    </main>
  );
}

function Home(props: {
  state: ReturnType<typeof loadState>;
  day: ReturnType<typeof emptyDay>;
  bubble: string | null;
  onCharacterTap: () => void;
  onCraving: () => void;
  onPlus: () => void;
  onPostponed: () => void;
  onUncounted: () => void;
  onChangeCell: (cell: Cell) => void;
}) {
  const { state, day } = props;
  const [changing, setChanging] = useState(false);
  return (
    <section className="screen">
      <p className="core-line">결정은 미루고, 옆자리는 지킨다.</p>
      <h1>오늘 지킬 건 한 칸이면 돼요</h1>
      {state.entrustedLine && (
        <p className="entrusted">어제의 내가 맡긴 말 · “{state.entrustedLine}”</p>
      )}

      <div className="stage">
        <div onMouseEnter={props.onCharacterTap} onFocus={props.onCharacterTap}>
          <Character
            label="나"
            bubble={props.bubble}
            swirl={state.settings.swirl}
            stitches={state.totalStitches}
            onTap={props.onCharacterTap}
          />
        </div>
      </div>
      <p className="hint">캐릭터를 눌러보세요</p>

      <div className="cell-card">
        <span className="cell-label">오늘의 한 칸</span>
        <p className="cell-sentence">{cellSentence(state.cell)}</p>
        <button className="text-btn" onClick={() => setChanging((v) => !v)}>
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
        <Character label="어제의 나" size={132} bodyColor="#E4EBE2" swirl={props.swirl} bubble="옆에 앉아 있어요" />
        <Character label="나" size={148} swirl={props.swirl} stitches={props.stitches} />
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
  state: ReturnType<typeof loadState>;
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
  state: ReturnType<typeof loadState>;
  onUndoPlus: () => void;
  onToggleSwirl: () => void;
  onToggleHide: () => void;
  onReset: () => void;
}) {
  const { state } = props;
  const days = Object.values(state.days).sort((a, b) => b.date.localeCompare(a.date));
  return (
    <section className="screen">
      <p className="core-line">미룬 횟수가 먼저, 개수는 뒤에</p>
      <h1>기록</h1>
      <p className="background-info">방석에 한 땀 {state.totalStitches}개가 수놓아졌어요.</p>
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

      <h2>설정</h2>
      <label className="setting-row">
        <span>머리 위 김 한 줄</span>
        <input type="checkbox" checked={state.settings.swirl} onChange={props.onToggleSwirl} />
      </label>
      <button className="sub-btn wide" onClick={props.onToggleHide}>
        가림 모드 켜기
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
