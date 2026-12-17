// 설정 패널 전면: 프로필·캐릭터·말풍선·활동/음악·소리·무대/창·단축키.
// 데스크톱 전용 설정은 별도 localStorage 키에 저장되고, 이름·방석 색은
// 기존 데이터(초대·봉인·모바일 연동)와 공유한다.
import { Character } from './Character';
import type { ActivitySettings, MyActivity } from '../shared/types';
import {
  BG_THEMES,
  BUBBLE_THEMES,
  CHARACTER_COLORS,
  CHARACTER_KINDS,
  DesktopSettings,
  STATUS_EMOJIS,
} from '../shared/desktopSettings';
import { playSound } from './sound';

const MANUAL_PRESETS = ['음악 듣는 중', '문서 작업 중', '쉬는 중', '커피 마시는 중', '산책 중'];

interface Props {
  settings: DesktopSettings;
  onChange: (patch: Partial<DesktopSettings>) => void;
  myName: string;
  onMyName: (name: string) => void;
  cushionColor: string;
  onCushionColor: (color: string) => void;
  activity: MyActivity;
  onActivitySettings: (patch: Partial<ActivitySettings>) => void;
  onReplayOnboarding: () => void;
  onHide: () => void;
  onQuit: () => void;
}

function Toggle({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="check toggle-row">
      <span className="toggle-text">
        {label}
        {hint ? <small>{hint}</small> : null}
      </span>
      <input
        type="checkbox"
        className="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}

function Range({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="range-row">
      <span>
        {label} <em>{format(value)}</em>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

export function SettingsPanel({
  settings: s,
  onChange,
  myName,
  onMyName,
  cushionColor,
  onCushionColor,
  activity,
  onActivitySettings,
  onReplayOnboarding,
  onHide,
  onQuit,
}: Props) {
  return (
    <div className="section settings">
      <h2>프로필</h2>
      <div className="profile-preview">
        <Character
          name={myName || '나'}
          bodyColor={cushionColor}
          kind={s.characterKind}
          presence={s.manualPresence}
          bubble={null}
          mini
          onHoverChange={() => undefined}
          onClick={() => undefined}
        />
        <div className="profile-preview-text">
          <strong>
            {s.statusEmoji} {myName || '나'}
          </strong>
          <span>{s.statusMessage || '상태 메시지가 없어요'}</span>
          {s.musicSharing && s.musicTitle ? <span>🎵 {s.musicTitle}</span> : null}
        </div>
      </div>
      <label className="field">
        <span>내 이름 (초대·봉인 카드에도 표시)</span>
        <input value={myName} maxLength={20} onChange={(e) => onMyName(e.target.value)} />
      </label>
      <label className="field">
        <span>상태 메시지 (내 캐릭터에 마우스를 올리면 보여요)</span>
        <input
          value={s.statusMessage}
          maxLength={40}
          placeholder="예: 오늘도 한 칸이면 돼요"
          onChange={(e) => onChange({ statusMessage: e.target.value })}
        />
      </label>
      <div className="field">
        <span>상태 이모지</span>
        <div className="emoji-row">
          {STATUS_EMOJIS.map((e) => (
            <button
              key={e}
              type="button"
              className={s.statusEmoji === e ? 'emoji-chip active' : 'emoji-chip'}
              aria-pressed={s.statusEmoji === e}
              onClick={() => onChange({ statusEmoji: e })}
            >
              {e}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span>내 상태 (수동 변경)</span>
        <div className="segmented" role="group" aria-label="내 상태">
          {(
            [
              ['online', '🟢 활동 중'],
              ['away', '🟡 쉬는 중'],
              ['offline', '⚪ 자리 비움'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={s.manualPresence === value ? 'active' : ''}
              aria-pressed={s.manualPresence === value}
              onClick={() => onChange({ manualPresence: value })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <h2>캐릭터</h2>
      <div className="kind-row" role="group" aria-label="캐릭터 종류">
        {CHARACTER_KINDS.map((k) => (
          <button
            key={k.id}
            type="button"
            className={s.characterKind === k.id ? 'kind-card active' : 'kind-card'}
            aria-pressed={s.characterKind === k.id}
            onClick={() => onChange({ characterKind: k.id })}
          >
            <Character
              name={k.label}
              bodyColor={cushionColor}
              kind={k.id}
              presence="online"
              bubble={null}
              mini
              onHoverChange={() => undefined}
              onClick={() => undefined}
            />
            <span>{k.label}</span>
          </button>
        ))}
      </div>
      <div className="field">
        <span>캐릭터 색상</span>
        <div className="swatch-row">
          {CHARACTER_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              className={cushionColor === c ? 'swatch active' : 'swatch'}
              style={{ background: c }}
              aria-label={`색상 ${c}`}
              aria-pressed={cushionColor === c}
              onClick={() => onCushionColor(c)}
            />
          ))}
        </div>
      </div>
      <Range
        label="캐릭터 크기"
        value={s.charSize}
        min={0.75}
        max={1.35}
        step={0.05}
        format={(v) => `${Math.round(v * 100)}%`}
        onChange={(v) => onChange({ charSize: v })}
      />
      <Range
        label="캐릭터 투명도"
        value={s.charOpacity}
        min={0.4}
        max={1}
        step={0.05}
        format={(v) => `${Math.round(v * 100)}%`}
        onChange={(v) => onChange({ charOpacity: v })}
      />
      <Toggle
        label="이름표 표시"
        hint="이름·상태·데모 표시를 캐릭터 아래에 보여줘요"
        checked={s.showNameplate}
        onChange={(v) => onChange({ showNameplate: v })}
      />

      <h2>말풍선</h2>
      <div className="bubble-preview" aria-hidden="true">
        <span className="bubble">옆에 앉아 있어요</span>
      </div>
      <Range
        label="표시 시간"
        value={s.bubbleSeconds}
        min={3}
        max={12}
        step={0.5}
        format={(v) => `${v}초`}
        onChange={(v) => onChange({ bubbleSeconds: v })}
      />
      <Range
        label="말풍선 크기"
        value={s.bubbleSize}
        min={0.85}
        max={1.3}
        step={0.05}
        format={(v) => `${Math.round(v * 100)}%`}
        onChange={(v) => onChange({ bubbleSize: v })}
      />
      <Range
        label="말풍선 투명도"
        value={s.bubbleOpacity}
        min={0.55}
        max={1}
        step={0.05}
        format={(v) => `${Math.round(v * 100)}%`}
        onChange={(v) => onChange({ bubbleOpacity: v })}
      />
      <div className="field">
        <span>말풍선 컬러</span>
        <div className="segmented" role="group" aria-label="말풍선 컬러">
          {BUBBLE_THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              className={s.bubbleTheme === t.id ? 'active' : ''}
              aria-pressed={s.bubbleTheme === t.id}
              onClick={() => onChange({ bubbleTheme: t.id })}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <h2>활동·음악 공유</h2>
      <Toggle
        label="활동 공유"
        hint="기본 꺼짐. 켜면 지금 쓰는 앱 카테고리가 호버 말풍선에 떠요"
        checked={activity.settings.sharing}
        onChange={(v) => onActivitySettings({ sharing: v })}
      />
      <Toggle
        label="앱 이름까지 표시"
        hint="허용 목록에 있는 앱만, 기본은 카테고리만"
        checked={activity.settings.allowAppName}
        disabled={!activity.settings.sharing}
        onChange={(v) => onActivitySettings({ allowAppName: v })}
      />
      <label className="field">
        <span>수동 상태 (감지가 안 될 때)</span>
        <select
          value={activity.settings.manualStatus ?? ''}
          onChange={(e) => onActivitySettings({ manualStatus: e.target.value || null })}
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
        {activity.label ?? activity.previewCategory ?? '말풍선 없음'}. 프로세스 이름만 읽고 창
        제목은 읽지 않으며, 활동 기록은 저장하지 않아요.
      </p>
      <Toggle
        label="음악 공유"
        hint="호버 말풍선에 지금 듣는 곡을 보여줘요 (수동 입력)"
        checked={s.musicSharing}
        onChange={(v) => onChange({ musicSharing: v })}
      />
      <label className="field">
        <span>지금 듣는 곡</span>
        <input
          value={s.musicTitle}
          maxLength={60}
          placeholder="예: 아이유 — 밤편지"
          disabled={!s.musicSharing}
          onChange={(e) => onChange({ musicTitle: e.target.value })}
        />
      </label>

      <h2>소리</h2>
      <Toggle
        label="효과음"
        hint="메시지·콕 찌르기·인사 소리"
        checked={s.soundOn}
        onChange={(v) => onChange({ soundOn: v })}
      />
      <Range
        label="볼륨"
        value={s.soundVolume}
        min={0}
        max={1}
        step={0.05}
        format={(v) => `${Math.round(v * 100)}%`}
        onChange={(v) => onChange({ soundVolume: v })}
      />
      <div className="row">
        <button type="button" onClick={() => playSound('receive', true, s.soundVolume)}>
          소리 테스트
        </button>
      </div>

      <h2>무대·창</h2>
      <div className="field">
        <span>무대 위치</span>
        <div className="segmented" role="group" aria-label="무대 위치">
          <button
            type="button"
            className={s.stageEdge === 'bottom' ? 'active' : ''}
            aria-pressed={s.stageEdge === 'bottom'}
            onClick={() => onChange({ stageEdge: 'bottom' })}
          >
            아래 가장자리
          </button>
          <button
            type="button"
            className={s.stageEdge === 'top' ? 'active' : ''}
            aria-pressed={s.stageEdge === 'top'}
            onClick={() => onChange({ stageEdge: 'top' })}
          >
            위 가장자리
          </button>
        </div>
      </div>
      <div className="field">
        <span>배경 테마</span>
        <div className="segmented" role="group" aria-label="배경 테마">
          {BG_THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              className={s.bgTheme === t.id ? 'active' : ''}
              aria-pressed={s.bgTheme === t.id}
              onClick={() => onChange({ bgTheme: t.id })}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <Range
        label="무대 배경 투명도"
        value={s.stageOpacity}
        min={0}
        max={1}
        step={0.05}
        format={(v) => `${Math.round(v * 100)}%`}
        onChange={(v) => onChange({ stageOpacity: v })}
      />
      <Toggle
        label="항상 위에 표시"
        checked={s.alwaysOnTop}
        onChange={(v) => onChange({ alwaysOnTop: v })}
      />
      <Toggle
        label="시작 시 자동 실행"
        hint="Windows 로그인 시 함께 켜져요"
        checked={s.launchAtLogin}
        onChange={(v) => onChange({ launchAtLogin: v })}
      />
      <Range
        label="자리 비움 전환"
        value={s.awayMinutes}
        min={0}
        max={30}
        step={1}
        format={(v) => (v === 0 ? '사용 안 함' : `${v}분 무입력`)}
        onChange={(v) => onChange({ awayMinutes: v })}
      />
      <Toggle
        label="조용히 모드"
        hint="말풍선·효과음을 끄고 캐릭터를 옅게 해요"
        checked={s.quiet}
        onChange={(v) => onChange({ quiet: v })}
      />
      <Toggle
        label="다크 모드"
        hint="패널·입력창·말풍선을 어둡게"
        checked={s.darkMode}
        onChange={(v) => onChange({ darkMode: v })}
      />
      <div className="row">
        <button type="button" onClick={onHide}>
          지금 가리기 (Ctrl+Alt+M으로 다시 보기)
        </button>
      </div>
      <p className="note">
        전체 화면 앱이 앞에 오면 자동으로 숨고 끝나면 돌아와요. 모니터가 여러 개면 트레이
        메뉴의 &lsquo;무대 모니터&rsquo;에서 어느 화면에 둘지 고를 수 있어요.
      </p>

      <h2>단축키</h2>
      <table className="shortcut-table">
        <tbody>
          {[
            ['Ctrl+Alt+M', '캐릭터 가리기 / 다시 보기'],
            ['Ctrl+Alt+I', '채팅 입력창 포커스'],
            ['Ctrl+Alt+H', '최근 기록 열기 / 닫기'],
            ['Ctrl+Alt+1~3', '그룹 전환'],
            ['캐릭터 더블클릭', '크게 인사'],
            ['캐릭터 끌기', '자리 옮기기'],
            ['친구 호버', '활동·음악 보기, 콕 찌르기·말랑공'],
          ].map(([key, desc]) => (
            <tr key={key}>
              <td>
                <kbd>{key}</kbd>
              </td>
              <td>{desc}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>기타</h2>
      <div className="row">
        <button type="button" onClick={onReplayOnboarding}>
          처음 안내 다시 보기
        </button>
        <button type="button" onClick={onQuit}>
          모락모락 종료
        </button>
      </div>
      <p className="note">
        서버가 없어 그룹·채팅·사진은 이 기기 안에서만 동작해요. 실제 친구와 실시간으로
        주고받으려면 계정·동기화 서버가 필요합니다.
      </p>
    </div>
  );
}
