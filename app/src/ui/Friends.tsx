import { useEffect, useRef, useState } from 'react';
import {
  CUSHION_COLORS,
  INVITE_MESSAGE_PRESETS,
  encodePayload,
  makeInvitePayload,
  type AppState,
} from '../domain/model';
import { Character, pixelColor } from './Character';
import { LineIcon } from './LineIcon';
import { validateNickname } from './stageRules';
import { buildLink, copyText } from './links';
import {
  LOCAL_GROUPS,
  PRESENCE_LABEL,
  RESIDENTS,
  type Prefs,
  type Presence,
} from './prefs';
import type { AuthUser, ServerGroup } from '../application/api';
import { Groups, type GroupsChange } from './Groups';
import {
  GUEST_MESSAGE_MAX,
  guestArrivalLabel,
  makeGuestCardCode,
  parseGuestCard,
  type GuestCard,
  type GuestStay,
} from '../domain/guest';

export function Friends(props: {
  state: AppState;
  prefs: Prefs;
  /** 내 상태 유효값(자동 판정 또는 수동 고정). */
  effectivePresence: Presence;
  onPrefs: (patch: Partial<Prefs>) => void;
  onSetProfile: (name: string, cushionColor: string) => void;
  showToast: (msg: string) => void;
  guest: GuestStay | null;
  onAcceptGuest: (card: GuestCard) => void;
  /** 실제 친구 그룹(서버). 로그인·목록 상태는 App이 들고 무대와 공유한다. */
  authUser: AuthUser | null;
  groups: ServerGroup[];
  groupsLoading: boolean;
  groupsError: string | null;
  onRefreshGroups: (opts?: { silent?: boolean }) => Promise<boolean>;
  /** 낙관적 업데이트용 그룹 목록 업데이터(App 상태). */
  onGroupsChange: GroupsChange;
  onOpenAccount: () => void;
  /** 그룹 진입점 클릭 신호. 바뀌면 그룹 섹션으로 스크롤하고 강조한다. */
  groupsFocusNonce?: number;
  /** 닉네임 저장(검증+서버 동기화). */
  onSaveNickname: (name: string) => Promise<string>;
}) {
  const { state } = props;
  const [name, setName] = useState(state.profile.name);
  const [message, setMessage] = useState<string>(INVITE_MESSAGE_PRESETS[0]);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [guestMessage, setGuestMessage] = useState('옆자리에 잠깐 앉아 있어요');
  const [guestLink, setGuestLink] = useState<string | null>(null);
  const [guestCodeInput, setGuestCodeInput] = useState('');
  const [pendingGuest, setPendingGuest] = useState<GuestCard | null>(null);
  const groupsSectionRef = useRef<HTMLDivElement>(null);
  const [groupsHighlight, setGroupsHighlight] = useState(false);

  function scrollToGroups() {
    groupsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setGroupsHighlight(true);
    window.setTimeout(() => setGroupsHighlight(false), 1800);
  }

  // 메인 상단/설정 그룹 진입점에서 오면 그룹 섹션으로 바로 이동한다.
  useEffect(() => {
    if (!props.groupsFocusNonce) return;
    const t = window.setTimeout(scrollToGroups, 60);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.groupsFocusNonce]);

  // 프로필 닉네임이 바뀌면 초대 이름 입력도 맞춘다.
  useEffect(() => {
    setName(state.profile.name);
  }, [state.profile.name]);

  async function copy(link: string, label: string) {
    const ok = await copyText(link);
    props.showToast(ok ? `${label}를 복사했어요.` : '복사가 안 됐어요. 링크를 길게 눌러 복사해주세요.');
  }

  return (
    <section className="screen">
      <h1 className="settings-title">그룹</h1>

      <button type="button" className="group-entry-card group-entry-big" onClick={scrollToGroups}>
        <span className="group-entry-icon" aria-hidden="true"><LineIcon name="users" size={26} /></span>
        <span className="group-entry-text">
          <strong>실제 친구 그룹</strong>
          <span>
            {props.authUser
              ? props.groups.length > 0
                ? `내 그룹 ${props.groups.length}개 · 표시를 켜면 무대에서 만나요`
                : '그룹을 만들거나 그룹코드로 가입해 무대에서 만나요'
              : '로그인하면 실제 친구와 그룹을 만들어 무대에서 만나요'}
          </span>
        </span>
        <span className="group-entry-arrow" aria-hidden="true"><LineIcon name="chevronRight" size={22} /></span>
      </button>

      <h2>내 상태</h2>
      <div className="card">
        <div className="segmented" role="radiogroup" aria-label="내 상태">
          <button
            type="button"
            role="radio"
            aria-checked={props.prefs.presenceMode === 'auto'}
            className={props.prefs.presenceMode === 'auto' ? 'segment picked' : 'segment'}
            onClick={() => props.onPrefs({ presenceMode: 'auto' })}
          >
            자동
          </button>
          {(Object.keys(PRESENCE_LABEL) as Presence[]).map((p) => {
            const picked =
              props.prefs.presenceMode === 'manual' && props.prefs.presence === p;
            return (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={picked}
                className={picked ? 'segment picked' : 'segment'}
                onClick={() => props.onPrefs({ presenceMode: 'manual', presence: p })}
              >
                <span className={`presence-dot presence-${p}`} aria-hidden="true" />{' '}
                {PRESENCE_LABEL[p]}
              </button>
            );
          })}
        </div>
        <p className="hint">
          {props.prefs.statusEmoji} {props.prefs.statusMessage || '옆자리를 지키는 중'}
          {state.settings.activityShare &&
          state.settings.activityDetailShare &&
          props.prefs.musicShare && props.prefs.musicTitle.trim()
            ? ` · ♪ ${props.prefs.musicTitle.trim()}`
            : ''}
          {' '}—{' '}
          {props.prefs.presenceMode === 'auto' ? `자동 · 지금 ${PRESENCE_LABEL[props.effectivePresence]}` : `${PRESENCE_LABEL[props.prefs.presence]} 고정`}
        </p>
      </div>

      <h2>주민과 친구</h2>
      <ul className="friend-list">
        {RESIDENTS.map((f) => (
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
                {f.statusEmoji} {f.name} <span className="resident-badge">주민</span>
                <span className="hint"> {PRESENCE_LABEL[f.presence]}</span>
              </span>
              <span className="friend-status">{f.personality}</span>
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
            </div>
          </li>
        ))}
      </ul>
      <p className="hint">주민은 실제 사람이 아니에요.</p>

      <h2>내 초대 링크 만들기</h2>
      <div className="card">
        <span className="cell-label">초대 링크에 보일 이름</span>
        <input
          className="text-input"
          value={name}
          maxLength={20}
          placeholder="예: 은상 (1~20자)"
          onChange={(e) => setName(e.target.value)}
          onBlur={() => {
            const checked = validateNickname(name);
            if (!checked.ok) {
              if (name.trim()) props.showToast(checked.reason);
              setName(state.profile.name);
              return;
            }
            if (checked.value !== state.profile.name) {
              void props
                .onSaveNickname(checked.value)
                .then((msg) => props.showToast(msg))
                .catch(() => props.showToast('닉네임을 저장하지 못했어요. 연결을 확인해 주세요.'));
            }
          }}
        />
        <span className="cell-label">내 방석 색</span>
        <div className="chips">
          {CUSHION_COLORS.map((c) => (
            <button
              key={c.id}
              className={pixelColor(state.profile.cushionColor) === pixelColor(c.color) ? 'chip picked' : 'chip'}
              onClick={() => props.onSetProfile(state.profile.name, c.color)}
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
              {i === 0 ? '응원만 부탁하기' : '메신저만 같이 켜기'}
            </button>
          ))}
        </div>
        <p className="entrusted">“{message}”</p>
        <button
          className="primary"
          onClick={() => {
            const checked = validateNickname(name);
            if (!checked.ok) {
              props.showToast(checked.reason);
              return;
            }
            const withProfile = {
              ...state,
              profile: { name: checked.value, cushionColor: state.profile.cushionColor },
            };
            void props.onSaveNickname(checked.value).catch(() => {});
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
          친구가 보는 것: 이름, 방석, 이 메시지. 보지 못하는 것: 내 기록. 링크는 72시간 뒤
          만료되고, 친구가 등록했는지는 나에게 알려지지 않아요.
        </p>
      </div>

      {state.settings.quitCampaign && (
        <>
        <h2>개수 공유</h2>
        <div className="card">
          <p>
            개수는 기본 비공개예요. 설정의 오늘 기록 탭에서 &ldquo;친구에게 오늘 개수
            보이기&rdquo;를 켜면 내 이름표 아래에 오늘 개수 칩이 떠요. 서버가 없어
            실제 친구 화면에는 아직 전달되지 않아요.
          </p>
          <p className="hint">
            친구에게 보이는 것은 켰을 때 오늘 개수 숫자 하나뿐이에요. 기록 시각과 간격,
            요즘의 나 페이스는 어떤 경우에도 보이지 않아요.
          </p>
        </div>
        </>
      )}
      <h2>손님 캐릭터 카드</h2>
      <div className="card">
        <p>
          내 캐릭터 종류·색·이름·한마디만 담긴 카드를 보내면, 받은 사람
          무대에 손님으로 하루 머물러요. 기록·활동 정보는 절대
          들어가지 않아요.
        </p>
        {props.guest && (
          <p className="hint block">
            지금 무대에는 {props.guest.name}님이 {guestArrivalLabel(props.guest)}으로
            머무는 중이에요.
          </p>
        )}
        <span className="cell-label">한마디 (최대 {GUEST_MESSAGE_MAX}자)</span>
        <input
          className="text-input"
          value={guestMessage}
          maxLength={GUEST_MESSAGE_MAX}
          onChange={(e) => setGuestMessage(e.target.value)}
        />
        <button
          className="primary"
          onClick={() => {
            const code = makeGuestCardCode({
              variant: props.prefs.variant,
              color: state.profile.cushionColor,
              name: name.trim() || state.profile.name.trim() || '옆자리 친구',
              message: guestMessage,
            });
            if (!code) {
              props.showToast('카드를 만들지 못했어요. 이름과 색을 확인해주세요.');
              return;
            }
            setGuestLink(buildLink(`guest=${encodeURIComponent(code)}`));
          }}
        >
          손님 카드 링크 만들기
        </button>
        {guestLink && (
          <>
            <input
              className="text-input link-input"
              readOnly
              value={guestLink}
              onFocus={(e) => e.target.select()}
            />
            <button className="sub-btn wide" onClick={() => copy(guestLink, '손님 카드 링크')}>
              손님 카드 링크 복사
            </button>
          </>
        )}
        <span className="cell-label">받은 손님 카드 코드 붙여넣기</span>
        <textarea
          className="text-input code-input"
          value={guestCodeInput}
          rows={2}
          placeholder="MORAK-GUEST.…"
          onChange={(e) => setGuestCodeInput(e.target.value)}
        />
        <button
          className="sub-btn wide"
          onClick={() => {
            const card = parseGuestCard(guestCodeInput);
            if (!card) {
              props.showToast('손님 카드를 읽지 못했어요. 코드 전체를 붙여넣었는지 확인해주세요.');
              return;
            }
            setPendingGuest(card);
          }}
        >
          카드 확인하기
        </button>
        {pendingGuest && (
          <div className="guest-confirm">
            <Character
              bare
              label={pendingGuest.name}
              size={56}
              bodyColor={pendingGuest.color}
              variant={pendingGuest.variant}
              swirl={false}
            />
            <p>
              {pendingGuest.name}님 · “{pendingGuest.message || '옆자리에 잠깐 앉아 있어요'}”
            </p>
            <p className="hint block">
              무대에 앉히기 전에 확인하는 화면이에요. 받아들이면 하루 동안 머물러요.
            </p>
            <div className="sub-row">
              <button
                className="sub-btn"
                onClick={() => {
                  props.onAcceptGuest(pendingGuest);
                  setPendingGuest(null);
                  setGuestCodeInput('');
                }}
              >
                무대에 앉히기
              </button>
              <button className="sub-btn" onClick={() => setPendingGuest(null)}>
                받지 않기
              </button>
            </div>
          </div>
        )}
      </div>

      <div
        ref={groupsSectionRef}
        id="real-groups"
        className={groupsHighlight ? 'groups-anchor highlight' : 'groups-anchor'}
      >
      <Groups
        user={props.authUser}
        groups={props.groups}
        loading={props.groupsLoading}
        error={props.groupsError}
        onRefresh={props.onRefreshGroups}
        onGroupsChange={props.onGroupsChange}
        onOpenAccount={props.onOpenAccount}
        showToast={props.showToast}
      />
      </div>

      <h2>주민 모임</h2>
      <p className="hint block">
        주민 모임은 무대에 사는 주민들의 모임이에요. 실제 친구와는 위의 실제
        친구 그룹에서 만나요.
      </p>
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
                    props.showToast(`'${group.name}' 주민 모임으로 바꿨어요. 옆자리 무대를 확인해보세요.`);
                  }}
                >
                  {active ? '사용 중' : '전환'}
                </button>
              </div>
              <div className="group-members">
                {group.memberNames.map((name) => {
                  const f = RESIDENTS.find((d) => d.name === name);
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
        주민 모임을 전환하면 무대의 주민 구성이 바뀌어요. 표시를 켠 실제 친구
        그룹 멤버는 주민 모임과 함께 무대에 서요.
      </p>

    </section>
  );
}
