import { useState } from 'react';
import {
  CUSHION_COLORS,
  INVITE_MESSAGE_PRESETS,
  canOpenCard,
  encodePayload,
  makeCardPayload,
  makeInvitePayload,
  type AppState,
  type ShareMode,
} from '../domain/model';
import { Character, pixelColor } from './Character';
import { buildLink, copyText } from './links';
import {
  DEMO_POOL,
  LOCAL_GROUPS,
  PRESENCE_LABEL,
  type Prefs,
  type Presence,
} from './prefs';

const SHARE_MODES: { mode: ShareMode; label: string; desc: string }[] = [
  {
    mode: 'never',
    label: '비공개',
    desc: '개수를 어떤 형태로도 공유하지 않아요. 기본값이에요.',
  },
  {
    mode: 'sealed',
    label: '봉인',
    desc: '오늘 개수를 카드로 맡기면, 받은 친구가 다음 날에야 열 수 있어요. 열람 여부는 알려지지 않아요.',
  },
  {
    mode: 'open',
    label: '공개',
    desc: '카드 링크를 받은 친구가 바로 열 수 있어요. 기록한 만큼만 담겨요(세지 않기로 한 건 빠져요).',
  },
];

export function Friends(props: {
  state: AppState;
  today: string;
  prefs: Prefs;
  onPrefs: (patch: Partial<Prefs>) => void;
  onSetProfile: (name: string, cushionColor: string) => void;
  onSetShareMode: (mode: ShareMode) => void;
  onOpenCard: (cardId: string) => void;
  showToast: (msg: string) => void;
}) {
  const { state, today } = props;
  const [name, setName] = useState(state.profile.name);
  const [message, setMessage] = useState<string>(INVITE_MESSAGE_PRESETS[0]);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [cardLink, setCardLink] = useState<string | null>(null);

  const mode = state.settings.shareMode;

  async function copy(link: string, label: string) {
    const ok = await copyText(link);
    props.showToast(ok ? `${label}를 복사했어요.` : '복사가 안 됐어요. 링크를 길게 눌러 복사해주세요.');
  }

  return (
    <section className="screen">
      <p className="core-line">친구는 증폭기예요. 혼자서도 하루는 완성돼요</p>
      <h1>친구</h1>

      <h2>내 상태</h2>
      <div className="card">
        <div className="segmented" role="radiogroup" aria-label="내 상태">
          {(Object.keys(PRESENCE_LABEL) as Presence[]).map((p) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={props.prefs.presence === p}
              className={props.prefs.presence === p ? 'segment picked' : 'segment'}
              onClick={() => props.onPrefs({ presence: p })}
            >
              <span className={`presence-dot presence-${p}`} aria-hidden="true" />{' '}
              {PRESENCE_LABEL[p]}
            </button>
          ))}
        </div>
        <p className="hint">
          {props.prefs.statusEmoji} {props.prefs.statusMessage || '옆자리를 지키는 중'}
          {props.prefs.musicShare && props.prefs.musicTitle.trim()
            ? ` · ♪ ${props.prefs.musicTitle.trim()}`
            : ''}
          {' '}— 무대 내 캐릭터에 바로 반영돼요. 상태 메시지와 음악은 설정에서 바꿔요.
        </p>
      </div>

      <h2>그룹</h2>
      <div className="group-list">
        {LOCAL_GROUPS.map((group) => {
          const active = props.prefs.activeGroupId === group.id;
          return (
            <div key={group.id} className={`group-card${active ? ' active' : ''}`}>
              <div className="group-head">
                <div>
                  <span className="friend-name">{group.name}</span>
                  {active && <em className="demo-badge group-active-badge">무대에 표시 중</em>}
                  <p className="hint block">{group.desc}</p>
                </div>
                <button
                  type="button"
                  className={active ? 'sub-btn group-switch picked' : 'sub-btn group-switch'}
                  disabled={active}
                  onClick={() => {
                    props.onPrefs({ activeGroupId: group.id });
                    props.showToast(`'${group.name}' 그룹으로 바꿨어요. 옆자리 무대를 확인해보세요.`);
                  }}
                >
                  {active ? '사용 중' : '전환'}
                </button>
              </div>
              <div className="group-members">
                {group.memberNames.map((name) => {
                  const f = DEMO_POOL.find((d) => d.name === name);
                  if (!f) return null;
                  return (
                    <span key={name} className="group-member">
                      <Character
                        bare
                        label={f.name}
                        size={56}
                        bodyColor={f.color}
                        variant={f.variant}
                        swirl={false}
                        pose={f.presence === 'offline' ? 'sleep' : f.presence === 'away' ? 'doze' : 'idle'}
                      />
                      {f.name}
                    </span>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      <p className="hint">
        그룹은 이 기기의 데모 그룹이에요. 실제 친구 초대·그룹 만들기는 서버가 필요해 아직 안 돼요.
      </p>

      <h2>친구 목록</h2>
      <ul className="friend-list">
        {DEMO_POOL.map((f) => (
          <li key={f.name} className="friend-row rich">
            <span className="friend-avatar">
              <Character
                bare
                label={f.name}
                size={56}
                bodyColor={f.color}
                variant={f.variant}
                swirl={state.settings.swirl}
                pose={f.presence === 'offline' ? 'sleep' : f.presence === 'away' ? 'doze' : 'idle'}
              />
              <span className={`presence-dot presence-${f.presence} avatar-dot`} aria-hidden="true" />
            </span>
            <div className="friend-meta">
              <span className="friend-name">
                {f.statusEmoji} {f.name} <span className="demo-badge">데모</span>
                <span className="hint"> {PRESENCE_LABEL[f.presence]}</span>
              </span>
              <span className="friend-status">{f.statusMessage}</span>
              <span className="hint">
                {f.activity}
                {f.music ? ` · ♪ ${f.music}` : ''}
              </span>
            </div>
          </li>
        ))}
        {state.friends.map((f) => (
          <li key={f.id} className="friend-row rich">
            <span className="friend-avatar">
              <Character
                bare
                label={f.name}
                size={56}
                bodyColor={f.cushionColor}
                swirl={state.settings.swirl}
              />
            </span>
            <div className="friend-meta">
              <span className="friend-name">{f.name}</span>
              {f.addedAt && <span className="hint">{f.addedAt}에 등록했어요</span>}
              {f.message && <span className="hint">“{f.message}”</span>}
              <span className="hint">실시간 상태는 서버가 없어 표시되지 않아요</span>
            </div>
          </li>
        ))}
      </ul>
      <p className="hint">
        데모 친구의 상태·활동·음악은 예시예요. 실제 사람이 아니고 실시간 데이터도 아니에요.
      </p>

      <h2>내 초대 링크 만들기</h2>
      <div className="card">
        <span className="cell-label">초대 링크에 보일 이름</span>
        <input
          className="text-input"
          value={name}
          maxLength={12}
          placeholder="예: 은상"
          onChange={(e) => setName(e.target.value)}
          onBlur={() => props.onSetProfile(name.trim(), state.profile.cushionColor)}
        />
        <span className="cell-label">내 방석 색</span>
        <div className="chips">
          {CUSHION_COLORS.map((c) => (
            <button
              key={c.id}
              className={pixelColor(state.profile.cushionColor) === pixelColor(c.color) ? 'chip picked' : 'chip'}
              onClick={() => props.onSetProfile(name.trim(), c.color)}
            >
              <span className="color-dot" style={{ background: pixelColor(c.color) }} aria-hidden="true" />
              {c.label}
            </button>
          ))}
        </div>
        <span className="cell-label">초대 메시지</span>
        <div className="chips">
          {INVITE_MESSAGE_PRESETS.map((m, i) => (
            <button
              key={m}
              className={message === m ? 'chip picked' : 'chip'}
              onClick={() => setMessage(m)}
            >
              {i === 0 ? '습관만 말하기' : '이미 아는 사람에게'}
            </button>
          ))}
        </div>
        <p className="entrusted">“{message}”</p>
        <button
          className="primary"
          onClick={() => {
            const withProfile = {
              ...state,
              profile: { name: name.trim(), cushionColor: state.profile.cushionColor },
            };
            props.onSetProfile(name.trim(), state.profile.cushionColor);
            setInviteLink(buildLink(`invite=${encodePayload(makeInvitePayload(withProfile, message))}`));
          }}
        >
          초대 링크 만들기
        </button>
        {inviteLink && (
          <>
            <input className="text-input link-input" readOnly value={inviteLink} onFocus={(e) => e.target.select()} />
            <button className="sub-btn wide" onClick={() => copy(inviteLink, '초대 링크')}>
              초대 링크 복사
            </button>
          </>
        )}
        <p className="hint">
          친구가 보는 것: 이름, 방석, 이 메시지. 보지 못하는 것: 개수와 기록. 링크는 72시간 뒤
          만료되고, 친구가 등록했는지는 나에게 알려지지 않아요.
        </p>
      </div>

      <h2>개수 공유</h2>
      <div className="card">
        <div className="chips" role="radiogroup" aria-label="개수 공유 모드">
          {SHARE_MODES.map((m) => (
            <button
              key={m.mode}
              role="radio"
              aria-checked={mode === m.mode}
              className={mode === m.mode ? 'chip picked' : 'chip'}
              onClick={() => {
                props.onSetShareMode(m.mode);
                setCardLink(null);
              }}
            >
              {m.label}
            </button>
          ))}
        </div>
        <p>{SHARE_MODES.find((m) => m.mode === mode)?.desc}</p>
        {mode !== 'never' && (
          <>
            <button
              className="primary"
              onClick={() => {
                const payload = makeCardPayload(state, today);
                if (payload) {
                  setCardLink(buildLink(`seal=${encodePayload(payload)}`));
                }
              }}
            >
              {mode === 'sealed' ? '오늘 개수 봉인해서 맡기기' : '오늘 개수 공개 카드 만들기'}
            </button>
            {cardLink && (
              <>
                <input className="text-input link-input" readOnly value={cardLink} onFocus={(e) => e.target.select()} />
                <button className="sub-btn wide" onClick={() => copy(cardLink, '카드 링크')}>
                  카드 링크 복사
                </button>
              </>
            )}
          </>
        )}
        <p className="hint">
          서버가 없어서 카드는 링크로 전달돼요. 봉인은 암호가 아니라 약속이에요 — 링크를 가진
          사람은 내용을 풀어볼 수 있으니, 믿는 친구에게만 보내주세요. 스크린샷도 막을 수 없어요.
        </p>
      </div>

      <h2>받은 카드 보관함</h2>
      {state.receivedCards.length === 0 ? (
        <p className="hint">아직 받은 카드가 없어요. 카드 링크를 열면 여기에 보관할 수 있어요.</p>
      ) : (
        <ul className="card-list">
          {state.receivedCards.map((card) => {
            const openable = canOpenCard(card, today);
            return (
              <li key={card.id} className="sealed-card">
                <span className="sealed-string" aria-hidden="true" />
                <p>
                  {card.fromName}님이 {card.date}에 맡긴 카드
                </p>
                {card.opened ? (
                  <p className="cell-sentence">
                    {card.count === null
                      ? '기록이 없는 날이었어요 (0개비와는 달라요)'
                      : `그날은 ${card.count}개비였어요`}
                  </p>
                ) : openable ? (
                  <>
                    <p className="hint">이제 열 수 있어요. 그대로 둬도 돼요.</p>
                    <button className="sub-btn wide" onClick={() => props.onOpenCard(card.id)}>
                      열어보기
                    </button>
                  </>
                ) : (
                  <p className="hint">봉인 중이에요. {card.openAfter}부터 열 수 있어요.</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="hint">카드를 열었는지, 그대로 뒀는지는 보낸 사람에게 알려지지 않아요.</p>
    </section>
  );
}
