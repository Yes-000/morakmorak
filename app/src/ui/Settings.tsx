// 설정 전면 화면. 모든 항목이 무대에 실제로 반영된다.
// 표시 설정은 prefs(localStorage 별도 키), 이름·방석 색·김·활동 공유·가림은
// 기존 AppState를 쓴다. 서버가 필요한 항목은 한계를 그대로 적는다.
import { Character } from './Character';
import {
  CHARACTER_COLORS,
  PRESENCE_LABEL,
  STATUS_EMOJIS,
  VARIANTS,
  playPop,
  type BubbleTheme,
  type DarkMode,
  type Prefs,
  type Presence,
  type StageTheme,
} from './prefs';

export interface SettingsProps {
  prefs: Prefs;
  onPrefs: (patch: Partial<Prefs>) => void;
  profileName: string;
  cushionColor: string;
  onSetProfile: (name: string, cushionColor: string) => void;
  swirl: boolean;
  onToggleSwirl: () => void;
  activityShare: boolean;
  onToggleActivityShare: () => void;
  onToggleHide: () => void;
  onReviewOnboarding: () => void;
  stitches: number;
}

function Toggle(props: {
  label: string;
  desc?: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <div className="setting-row">
      <span className="setting-text">
        {props.label}
        {props.desc && <span className="hint block">{props.desc}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={props.checked}
        aria-label={props.label}
        className={`switch${props.checked ? ' on' : ''}`}
        onClick={props.onChange}
      >
        <span className="switch-knob" />
      </button>
    </div>
  );
}

function Segmented<T extends string>(props: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="setting-block">
      <span className="cell-label">{props.label}</span>
      <div className="segmented" role="radiogroup" aria-label={props.label}>
        {props.options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={props.value === o.value}
            className={props.value === o.value ? 'segment picked' : 'segment'}
            onClick={() => props.onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function SliderRow(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <div className="setting-block">
      <div className="slider-head">
        <span className="cell-label">{props.label}</span>
        <span className="slider-value">{props.format(props.value)}</span>
      </div>
      <input
        type="range"
        className="slider"
        aria-label={props.label}
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
    </div>
  );
}

const BUBBLE_THEMES: { value: BubbleTheme; label: string }[] = [
  { value: 'paper', label: '종이' },
  { value: 'mint', label: '민트' },
  { value: 'cream', label: '크림' },
  { value: 'rose', label: '연분홍' },
  { value: 'night', label: '밤' },
];

const STAGE_THEMES: { value: StageTheme; label: string }[] = [
  { value: 'auto', label: '시간대 자동' },
  { value: 'cream', label: '크림 낮' },
  { value: 'mint', label: '민트' },
  { value: 'sky', label: '하늘' },
  { value: 'sunset', label: '노을' },
  { value: 'night', label: '밤' },
];

export function Settings(props: SettingsProps) {
  const { prefs, onPrefs } = props;
  const pct = (v: number) => `${Math.round(v * 100)}%`;

  return (
    <section className="screen settings-screen">
      <p className="core-line">무대와 캐릭터를 내 취향대로</p>
      <h1>설정</h1>

      {/* 미리보기: 캐릭터·말풍선 설정이 바로 보인다 */}
      <div
        className="settings-preview"
        data-bubble-theme={prefs.bubbleTheme}
        style={
          {
            '--bubble-scale': prefs.bubbleScale,
            '--bubble-opacity': prefs.bubbleOpacity,
          } as React.CSSProperties
        }
      >
        <span className="stage-bubble bubble-chat preview-bubble">
          {prefs.statusEmoji} {prefs.statusMessage || '옆자리를 지키는 중'}
          {prefs.musicShare && prefs.musicTitle.trim() && (
            <>
              <br />♪ {prefs.musicTitle.trim()}
            </>
          )}
        </span>
        <Character
          bare
          label={props.profileName || '나'}
          size={Math.round(104 * prefs.characterScale)}
          bodyColor={props.cushionColor}
          variant={prefs.variant}
          swirl={props.swirl}
          stitches={props.stitches}
          pose={prefs.presence === 'offline' ? 'sleep' : prefs.presence === 'away' ? 'doze' : 'idle'}
        />
        {prefs.showNameplate && (
          <span className="nameplate stage-nameplate">
            <span className={`presence-dot presence-${prefs.presence}`} aria-hidden="true" />
            {prefs.statusEmoji} {props.profileName.trim() || '나'}
          </span>
        )}
      </div>

      <h2>프로필</h2>
      <div className="card settings-card">
        <span className="cell-label">이름 (초대 링크에도 이 이름이 실려요)</span>
        <input
          className="text-input"
          value={props.profileName}
          maxLength={12}
          placeholder="예: 은상"
          onChange={(e) => props.onSetProfile(e.target.value, props.cushionColor)}
        />
        <span className="cell-label">상태 메시지</span>
        <input
          className="text-input"
          value={prefs.statusMessage}
          maxLength={30}
          placeholder="옆자리를 지키는 중"
          onChange={(e) => onPrefs({ statusMessage: e.target.value })}
        />
        <span className="cell-label">상태 이모지</span>
        <div className="emoji-row" role="radiogroup" aria-label="상태 이모지">
          {STATUS_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              role="radio"
              aria-checked={prefs.statusEmoji === emoji}
              className={prefs.statusEmoji === emoji ? 'emoji-btn picked' : 'emoji-btn'}
              onClick={() => onPrefs({ statusEmoji: emoji })}
            >
              {emoji}
            </button>
          ))}
        </div>
        <Segmented<Presence>
          label="내 상태"
          value={prefs.presence}
          options={(Object.keys(PRESENCE_LABEL) as Presence[]).map((p) => ({
            value: p,
            label: PRESENCE_LABEL[p],
          }))}
          onChange={(presence) => onPrefs({ presence })}
        />
        <p className="hint">
          자리 비움은 무대에서 졸고, 오프라인은 잠든 모습으로 보여요. 서버가 없어 실제 친구에게
          전달되지는 않아요.
        </p>
      </div>

      <h2>캐릭터</h2>
      <div className="card settings-card">
        <span className="cell-label">캐릭터 종류</span>
        <div className="variant-grid" role="radiogroup" aria-label="캐릭터 종류">
          {VARIANTS.map((v) => (
            <button
              key={v.id}
              type="button"
              role="radio"
              aria-checked={prefs.variant === v.id}
              className={prefs.variant === v.id ? 'variant-card picked' : 'variant-card'}
              onClick={() => onPrefs({ variant: v.id })}
            >
              <Character
                bare
                label={v.label}
                size={64}
                bodyColor={props.cushionColor}
                variant={v.id}
                swirl={false}
              />
              <span className="variant-label">{v.label}</span>
              <span className="hint">{v.desc}</span>
            </button>
          ))}
        </div>
        <span className="cell-label">캐릭터 색상</span>
        <div className="color-row" role="radiogroup" aria-label="캐릭터 색상">
          {CHARACTER_COLORS.map((c) => (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={props.cushionColor === c.color}
              aria-label={c.label}
              className={props.cushionColor === c.color ? 'color-swatch picked' : 'color-swatch'}
              style={{ background: c.color }}
              onClick={() => props.onSetProfile(props.profileName, c.color)}
            />
          ))}
        </div>
        <SliderRow
          label="캐릭터 크기"
          value={prefs.characterScale}
          min={0.7}
          max={1.3}
          step={0.05}
          format={pct}
          onChange={(characterScale) => onPrefs({ characterScale })}
        />
        <Toggle
          label="이름표 표시"
          desc="무대 캐릭터 아래 이름·상태 점을 보여줘요."
          checked={prefs.showNameplate}
          onChange={() => onPrefs({ showNameplate: !prefs.showNameplate })}
        />
        <Toggle
          label="머리 위 김 한 줄"
          desc="전원에게 똑같이 뜨는 소용돌이예요. 개수와 무관해요."
          checked={props.swirl}
          onChange={props.onToggleSwirl}
        />
      </div>

      <h2>공유</h2>
      <div className="card settings-card">
        <Toggle
          label="활동 공유"
          desc="기본 꺼짐. 켜면 내 캐릭터를 눌렀을 때 상태 메시지가 보여요. 서버가 없어 지금은 이 기기 안에서만 보여요."
          checked={props.activityShare}
          onChange={props.onToggleActivityShare}
        />
        <Toggle
          label="음악 공유"
          desc="듣는 곡을 직접 적으면 내 캐릭터를 눌렀을 때 함께 보여요. 자동 감지는 아직 없어요."
          checked={prefs.musicShare}
          onChange={() => onPrefs({ musicShare: !prefs.musicShare })}
        />
        {prefs.musicShare && (
          <>
            <span className="cell-label">지금 듣는 곡</span>
            <input
              className="text-input"
              value={prefs.musicTitle}
              maxLength={40}
              placeholder="예: 잔잔한 피아노 모음"
              onChange={(e) => onPrefs({ musicTitle: e.target.value })}
            />
          </>
        )}
      </div>

      <h2>알림·소리</h2>
      <div className="card settings-card">
        <Toggle
          label="말풍선 소리"
          desc="메시지를 주고받을 때 짧은 소리가 나요."
          checked={prefs.bubbleSound}
          onChange={() => onPrefs({ bubbleSound: !prefs.bubbleSound })}
        />
        <SliderRow
          label="소리 크기"
          value={prefs.soundVolume}
          min={0}
          max={1}
          step={0.05}
          format={pct}
          onChange={(soundVolume) => onPrefs({ soundVolume })}
        />
        <button
          type="button"
          className="sub-btn wide"
          onClick={() => playPop(prefs.soundVolume, 'receive')}
        >
          소리 들어보기
        </button>
      </div>

      <h2>말풍선</h2>
      <div className="card settings-card">
        <SliderRow
          label="표시 시간"
          value={prefs.bubbleDurationScale}
          min={0.5}
          max={2}
          step={0.1}
          format={(v) => `${v.toFixed(1)}배`}
          onChange={(bubbleDurationScale) => onPrefs({ bubbleDurationScale })}
        />
        <SliderRow
          label="말풍선 크기"
          value={prefs.bubbleScale}
          min={0.85}
          max={1.25}
          step={0.05}
          format={pct}
          onChange={(bubbleScale) => onPrefs({ bubbleScale })}
        />
        <SliderRow
          label="말풍선 투명도"
          value={prefs.bubbleOpacity}
          min={0.55}
          max={1}
          step={0.05}
          format={pct}
          onChange={(bubbleOpacity) => onPrefs({ bubbleOpacity })}
        />
        <Segmented<BubbleTheme>
          label="말풍선 컬러 테마"
          value={prefs.bubbleTheme}
          options={BUBBLE_THEMES}
          onChange={(bubbleTheme) => onPrefs({ bubbleTheme })}
        />
      </div>

      <h2>무대</h2>
      <div className="card settings-card">
        <Segmented<'bottom' | 'top'>
          label="무대 위치"
          value={prefs.stagePosition}
          options={[
            { value: 'bottom', label: '아래 (한 칸 아래)' },
            { value: 'top', label: '위 (한 칸 위)' },
          ]}
          onChange={(stagePosition) => onPrefs({ stagePosition })}
        />
        <SliderRow
          label="무대 투명도"
          value={prefs.stageOpacity}
          min={0.5}
          max={1}
          step={0.05}
          format={pct}
          onChange={(stageOpacity) => onPrefs({ stageOpacity })}
        />
        <Segmented<string>
          label="테마 배경"
          value={prefs.stageTheme}
          options={STAGE_THEMES}
          onChange={(v) => onPrefs({ stageTheme: v as StageTheme })}
        />
        <Segmented<string>
          label="자동 자리 비움"
          value={String(prefs.awayMinutes)}
          options={[
            { value: '0', label: '사용 안 함' },
            { value: '1', label: '1분' },
            { value: '3', label: '3분' },
            { value: '5', label: '5분' },
            { value: '10', label: '10분' },
          ]}
          onChange={(v) => onPrefs({ awayMinutes: Number(v) })}
        />
        <p className="hint">
          온라인 상태에서 이 시간 동안 무대를 만지지 않으면 내 캐릭터가 졸기 시작해요. 만지면
          바로 돌아와요.
        </p>
      </div>

      <h2>모드·테마</h2>
      <div className="card settings-card">
        <Toggle
          label="조용히 모드"
          desc="데모 친구의 자동 말풍선과 소리를 꺼요. 내가 보낸 메시지의 답장은 와요."
          checked={prefs.quietMode}
          onChange={() => onPrefs({ quietMode: !prefs.quietMode })}
        />
        <Segmented<DarkMode>
          label="다크 모드"
          value={prefs.darkMode}
          options={[
            { value: 'system', label: '시스템' },
            { value: 'light', label: '라이트' },
            { value: 'dark', label: '다크' },
          ]}
          onChange={(darkMode) => onPrefs({ darkMode })}
        />
        <button type="button" className="sub-btn wide" onClick={props.onReviewOnboarding}>
          처음 안내 다시 보기
        </button>
        <button type="button" className="sub-btn wide" onClick={props.onToggleHide}>
          가림 모드 켜기
        </button>
        <p className="hint">
          가림 모드는 화면을 점 하나로 가려요. 누가 볼 때 빠르게 숨기는 용도예요.
        </p>
      </div>

      <div className="card limit-card">
        <span className="cell-label">아직 안 되는 것 (서버 필요)</span>
        <p>
          실제 친구와의 실시간 채팅·사진 전송, 실제 그룹 초대, 활동·음악 자동 감지, 계정 동기화는
          서버가 있어야 해요. 지금은 데모 친구와 이 기기 안에서만 동작하고, 사진은 이 기기에서만
          미리보기로 보여요.
        </p>
      </div>
    </section>
  );
}
