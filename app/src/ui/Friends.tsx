import { useState } from 'react';
import {
  CUSHION_COLORS,
  DEMO_FRIENDS,
  INVITE_MESSAGE_PRESETS,
  canOpenCard,
  encodePayload,
  makeCardPayload,
  makeInvitePayload,
  type AppState,
  type ShareMode,
} from '../domain/model';
import { Character } from './Character';
import { buildLink, copyText } from './links';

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
              className={state.profile.cushionColor === c.color ? 'chip picked' : 'chip'}
              onClick={() => props.onSetProfile(name.trim(), c.color)}
            >
              <span className="color-dot" style={{ background: c.color }} aria-hidden="true" />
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

      <h2>친구 목록</h2>
      {state.friends.length === 0 ? (
        <p className="hint">아직 등록된 친구가 없어요. 초대 링크를 보내면 친구가 등록할 수 있어요.</p>
      ) : (
        <ul className="friend-list">
          {state.friends.map((f) => (
            <li key={f.id} className="friend-row">
              <Character label={f.name} size={72} bodyColor={f.cushionColor} swirl={state.settings.swirl} nameplate={false} />
              <div className="friend-meta">
                <span className="friend-name">{f.name}</span>
                {f.addedAt && <span className="hint">{f.addedAt}에 등록했어요</span>}
                {f.message && <span className="hint">“{f.message}”</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="card demo-card">
        <span className="cell-label">데모 친구 — 실제 사람이 아니에요</span>
        <ul className="record-list">
          {DEMO_FRIENDS.map((f) => (
            <li key={f.name} className="record-row">
              <span>
                <span className="color-dot" style={{ background: f.cushionColor }} aria-hidden="true" />
                {f.name} <span className="demo-badge">데모</span>
              </span>
              <span className="hint">{f.modeText}</span>
            </li>
          ))}
        </ul>
        <p className="hint">데모 친구의 표시에는 실시간 데이터가 없어요. 화면을 보여주기 위한 예시예요.</p>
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
