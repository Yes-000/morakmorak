// 서버 그룹 관리: 만들기·그룹코드 가입·나가기·삭제·화면 표시·그룹코드를
// 데스크톱 창 안에서 끝낸다(웹으로 보내지 않는다). 그룹 탭과 설정 그룹
// 카테고리가 같은 컴포넌트를 쓴다.
//
// 낙관적 업데이트: 만들기/나가기/삭제/표시 토글은 화면에 먼저 반영하고
// 실패하면 되돌린다. 만들기는 멱등 키(clientRequestId)와 중복 클릭 방지로
// 여러 번 눌러도 그룹이 하나만 생긴다.
// 그룹코드 평문은 생성/재발급 응답에서만 오므로 이 기기에만 보관하고
// 카드에는 마스킹해서 보여준다(복사·보기 토글).
import { useEffect, useRef, useState } from 'react';
import { Character, CustomPixelArt } from './Character';
import {
  CHARACTER_KINDS,
  type CharacterKind,
} from '../shared/desktopSettings';
import type { AppliedCustomCharacter } from '../shared/customCharacter';
import {
  AUTH_CHANGED_EVENT,
  USER_KEY,
  createServerGroup,
  deleteServerGroup,
  joinServerGroup,
  leaveServerGroup,
  openExternal,
  revokeGroupInvite,
  rotateGroupInvite,
  setServerGroupVisibility,
  type ServerGroup,
} from './serverApi';
import {
  GROUP_CAPACITY,
  GROUP_VISIBLE_LIMIT,
  formatGroupCode,
  groupErrorMessage,
  inviteExpiryLabel,
  isGroupCodeFormat,
  maskGroupCode,
} from '../shared/groupCode';
import { LineIcon } from './LineIcon';

export type ServerGroupsState = 'logged-out' | 'loading' | 'ready' | 'error';

/** 첫 사용자 안내: 그룹이 없을 때 그룹코드를 보내기까지의 흐름. */
export function GroupStartGuide(props: { loggedIn: boolean }) {
  const steps = [
    {
      title: '로그인하기',
      body: '카카오·구글·이메일 중 하나로 로그인해요.',
      done: props.loggedIn,
    },
    {
      title: '그룹 만들기 또는 코드 입력하기',
      body: '새 그룹을 만들거나, 친구에게 받은 그룹코드를 입력해요.',
      done: false,
    },
    {
      title: '그룹코드 보내기',
      body: '그룹을 만들면 그룹코드가 나와요. 복사해 친구에게 보내면, 친구가 코드를 입력해 가입하고 무대에서 함께 앉아요.',
      done: false,
    },
  ];
  return (
    <ol className="group-start-guide" aria-label="그룹 시작 안내">
      {steps.map((step, i) => (
        <li key={step.title} className={step.done ? 'done' : undefined}>
          <span className="guide-step-num" aria-hidden="true">
            {step.done ? '✓' : i + 1}
          </span>
          <span className="guide-step-text">
            <strong>{step.title}</strong>
            <span>{step.body}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

interface Props {
  groups: ServerGroup[];
  state: ServerGroupsState;
  /** 파일 첨부·커졌다 작아지기를 보낼 그룹 */
  selectedId: string;
  onSelect: (id: string) => void;
  onGroupsChange: (groups: ServerGroup[]) => void;
  onRefresh: () => void;
  /** 로그인하러 가기(그룹 탭: 프로필 계정 카테고리, 설정: 계정 카테고리) */
  onNeedLogin: () => void;
  /** 내 캐릭터. 서버 멤버 정보에 캐릭터가 없을 때 내 행 폴백으로 쓴다 */
  myCharacter?: {
    kind: CharacterKind;
    color: string;
    custom: AppliedCustomCharacter | null;
  };
  /** 내 사용자 id(테스트·명시 전달용). 없으면 저장된 로그인 사용자를 본다 */
  myUserId?: string;
}

/** 서버가 준 캐릭터 종류를 알려진 프리셋으로만 좁힌다 */
function memberKind(variant: string | undefined): CharacterKind {
  return CHARACTER_KINDS.some((k) => k.id === variant)
    ? (variant as CharacterKind)
    : 'cushion';
}

function memberColor(color: string | undefined): string {
  return color && /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#F3E5C8';
}

const KNOWN_CODES_KEY = 'morakmorak:group-codes';

interface KnownCode {
  code: string;
  expiresAt: number | null;
}

function loadKnownCodes(): Record<string, KnownCode> {
  try {
    const raw = JSON.parse(localStorage.getItem(KNOWN_CODES_KEY) ?? '{}') as Record<
      string,
      KnownCode
    >;
    const out: Record<string, KnownCode> = {};
    for (const [id, v] of Object.entries(raw)) {
      if (v && typeof v.code === 'string') {
        out[id] = { code: v.code, expiresAt: typeof v.expiresAt === 'number' ? v.expiresAt : null };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function loadMyUser(): { id: string; name: string } | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    if (!raw) return null;
    const user = JSON.parse(raw) as { id?: unknown; name?: unknown };
    return {
      id: typeof user.id === 'string' ? user.id : '',
      name: typeof user.name === 'string' ? user.name : '나',
    };
  } catch {
    return null;
  }
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

function newRequestId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

type ConfirmKind = 'leave' | 'delete' | 'rotate' | 'revoke';

export function ServerGroups({
  groups,
  state,
  selectedId,
  onSelect,
  onGroupsChange,
  onRefresh,
  onNeedLogin,
  myCharacter,
  myUserId,
}: Props) {
  const [createName, setCreateName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const [message, setMessage] = useState('');
  const [knownCodes, setKnownCodes] = useState<Record<string, KnownCode>>(loadKnownCodes);
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [confirm, setConfirm] = useState<{ groupId: string; kind: ConfirmKind } | null>(null);
  const [busyGroupId, setBusyGroupId] = useState<string | null>(null);
  const [me, setMe] = useState(loadMyUser);
  // 같은 이름으로 재시도하면 같은 멱등 키를 써서 중복 생성을 막는다
  const createKeyRef = useRef<{ name: string; key: string } | null>(null);
  const groupsRef = useRef(groups);
  groupsRef.current = groups;

  useEffect(() => {
    const sync = () => setMe(loadMyUser());
    window.addEventListener(AUTH_CHANGED_EVENT, sync);
    return () => window.removeEventListener(AUTH_CHANGED_EVENT, sync);
  }, []);

  const saveKnownCode = (groupId: string, known: KnownCode | null) => {
    setKnownCodes((prev) => {
      const next = { ...prev };
      if (known) next[groupId] = known;
      else delete next[groupId];
      try {
        localStorage.setItem(KNOWN_CODES_KEY, JSON.stringify(next));
      } catch {
        /* 저장 실패해도 이번 화면에서는 보인다 */
      }
      return next;
    });
  };

  const replaceGroup = (id: string, next: ServerGroup | null) => {
    const list = groupsRef.current;
    onGroupsChange(
      next === null
        ? list.filter((g) => g.id !== id)
        : list.map((g) => (g.id === id ? next : g)),
    );
  };

  const create = async () => {
    const name = createName.trim();
    if (!name || creating) return;
    if (createKeyRef.current?.name !== name) {
      createKeyRef.current = { name, key: newRequestId() };
    }
    const key = createKeyRef.current.key;
    const tempId = `temp-${key}`;
    const temp: ServerGroup = {
      id: tempId,
      name,
      role: 'owner',
      memberCount: 1,
      capacity: GROUP_CAPACITY,
      visible: groupsRef.current.filter((g) => g.visible).length < GROUP_VISIBLE_LIMIT,
      inviteExpiresAt: null,
      members: [
        {
          id: me?.id ?? '',
          name: me?.name ?? '나',
          role: 'owner',
          characterVariant: myCharacter?.kind,
          characterColor: myCharacter?.color,
          customCharacter: myCharacter?.custom ?? null,
        },
      ],
    };
    setCreating(true);
    setMessage('');
    onGroupsChange([...groupsRef.current, temp]);
    try {
      const { group, inviteCode } = await createServerGroup(name, key);
      createKeyRef.current = null;
      const list = groupsRef.current.filter((g) => g.id !== tempId && g.id !== group.id);
      onGroupsChange([...list, group]);
      if (inviteCode) {
        saveKnownCode(group.id, { code: inviteCode, expiresAt: group.inviteExpiresAt });
        setRevealed((r) => ({ ...r, [group.id]: true }));
        setMessage('그룹을 만들었어요. 그룹코드를 친구에게 보내 주세요.');
      } else {
        setMessage('그룹을 만들었어요. 그룹코드는 카드에서 새로 만들 수 있어요.');
      }
      onSelect(group.id);
      setCreateName('');
    } catch (e) {
      replaceGroup(tempId, null);
      setMessage(groupErrorMessage((e as Error).message));
    } finally {
      setCreating(false);
    }
  };

  const join = async () => {
    const code = joinCode.trim();
    if (!code || joining) return;
    if (!isGroupCodeFormat(code)) {
      setMessage('그룹코드는 영문·숫자 12자예요. 받은 코드를 그대로 붙여넣어 주세요.');
      return;
    }
    setJoining(true);
    setMessage('');
    try {
      const group = await joinServerGroup(code);
      const list = groupsRef.current.filter((g) => g.id !== group.id);
      onGroupsChange([...list, group]);
      onSelect(group.id);
      setJoinCode('');
      setMessage(`‘${group.name}’ 그룹에 참여했어요.`);
    } catch (e) {
      setMessage(groupErrorMessage((e as Error).message));
    } finally {
      setJoining(false);
    }
  };

  const toggleVisible = async (group: ServerGroup, visible: boolean) => {
    replaceGroup(group.id, { ...group, visible });
    try {
      await setServerGroupVisibility(group.id, visible);
    } catch (e) {
      replaceGroup(group.id, group);
      setMessage(groupErrorMessage((e as Error).message));
    }
  };

  const removeGroup = async (group: ServerGroup, kind: 'leave' | 'delete') => {
    const index = groupsRef.current.findIndex((g) => g.id === group.id);
    setConfirm(null);
    setBusyGroupId(group.id);
    replaceGroup(group.id, null);
    try {
      if (kind === 'delete') await deleteServerGroup(group.id);
      else await leaveServerGroup(group.id);
      saveKnownCode(group.id, null);
      setMessage(kind === 'delete' ? '그룹을 삭제했어요.' : '그룹에서 나왔어요.');
    } catch (e) {
      const list = [...groupsRef.current];
      list.splice(Math.max(0, index), 0, group);
      onGroupsChange(list);
      setMessage(groupErrorMessage((e as Error).message));
    } finally {
      setBusyGroupId(null);
    }
  };

  const rotate = async (group: ServerGroup) => {
    setConfirm(null);
    setBusyGroupId(group.id);
    try {
      const { inviteCode, inviteExpiresAt } = await rotateGroupInvite(group.id);
      saveKnownCode(group.id, { code: inviteCode, expiresAt: inviteExpiresAt });
      replaceGroup(group.id, { ...group, inviteExpiresAt });
      setRevealed((r) => ({ ...r, [group.id]: true }));
      setMessage('새 그룹코드를 만들었어요. 기존 코드는 쓸 수 없어요.');
    } catch (e) {
      setMessage(groupErrorMessage((e as Error).message));
    } finally {
      setBusyGroupId(null);
    }
  };

  const revoke = async (group: ServerGroup) => {
    setConfirm(null);
    setBusyGroupId(group.id);
    try {
      await revokeGroupInvite(group.id);
      saveKnownCode(group.id, null);
      replaceGroup(group.id, { ...group, inviteExpiresAt: null });
      setMessage('그룹코드를 폐기했어요. 그 코드로는 더 가입할 수 없어요.');
    } catch (e) {
      setMessage(groupErrorMessage((e as Error).message));
    } finally {
      setBusyGroupId(null);
    }
  };

  if (state === 'logged-out') {
    return (
      <div className="card-row">
        <span className="card-row-icon" aria-hidden="true"><LineIcon name="users" size={21} /></span>
        <div className="card-row-body">
          <strong>로그인하면 그룹을 만들 수 있어요</strong>
          <p>그룹 만들기·그룹코드 가입·멤버 확인을 이 창에서 바로 해요.</p>
          <GroupStartGuide loggedIn={false} />
          <div className="row">
            <button type="button" className="primary-inline" onClick={onNeedLogin}>
              로그인하러 가기
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (state === 'loading' && groups.length === 0) {
    return <p className="note">그룹을 불러오는 중이에요…</p>;
  }

  if (state === 'error' && groups.length === 0) {
    return (
      <div className="card-row">
        <span className="card-row-icon" aria-hidden="true"><LineIcon name="users" size={21} /></span>
        <div className="card-row-body">
          <strong>그룹을 불러오지 못했어요</strong>
          <p>연결을 확인하고 다시 불러와 주세요.</p>
          <div className="row">
            <button type="button" onClick={onRefresh}>다시 불러오기</button>
          </div>
        </div>
      </div>
    );
  }

  const nowMs = Date.now();

  return (
    <div className="server-groups">
      <p className="note group-rules">
        정원 {GROUP_CAPACITY}명 · 화면 표시는 최대 {GROUP_VISIBLE_LIMIT}개까지예요. 보낼 그룹을
        고르면 파일 첨부와 내 캐릭터 커졌다 작아지기가 그 그룹으로 전송돼요.
      </p>

      {groups.length === 0 && !creating ? (
        <>
          <p className="note">아직 그룹이 없어요. 아래 순서로 시작해 보세요.</p>
          <GroupStartGuide loggedIn />
        </>
      ) : (
        <ul className="group-card-list">
          {groups.map((group) => {
            const isTemp = group.id.startsWith('temp-');
            const isOwner = group.role === 'owner';
            const known = knownCodes[group.id];
            const expiry = inviteExpiryLabel(group.inviteExpiresAt, nowMs);
            const busy = busyGroupId === group.id || isTemp;
            return (
              <li key={group.id} className="group-card">
                <div className="group-card-head">
                  <div className="group-card-title">
                    <strong>{group.name}</strong>
                    <span>
                      {group.memberCount}/{group.capacity}명
                      {isOwner ? ' · 방장' : ''}
                      {isTemp ? ' · 만드는 중…' : ''}
                    </span>
                  </div>
                  <label className="check toggle-row group-visible-toggle">
                    <span className="toggle-text">
                      화면 표시
                      <small>{group.visible ? '무대에 보여요' : '무대에서 숨겨요'}</small>
                    </span>
                    <input
                      type="checkbox"
                      className="switch"
                      checked={group.visible}
                      disabled={busy}
                      aria-label={`${group.name} 화면 표시`}
                      onChange={(e) => void toggleVisible(group, e.target.checked)}
                    />
                  </label>
                </div>

                <div className="group-code-row">
                  <span className="group-code-label">그룹코드</span>
                  {known ? (
                    <>
                      <code className="group-code">
                        {revealed[group.id]
                          ? formatGroupCode(known.code)
                          : maskGroupCode(known.code)}
                      </code>
                      <button
                        type="button"
                        className="ghost"
                        aria-pressed={Boolean(revealed[group.id])}
                        onClick={() =>
                          setRevealed((r) => ({ ...r, [group.id]: !r[group.id] }))
                        }
                      >
                        {revealed[group.id] ? '가리기' : '보기'}
                      </button>
                      <button
                        type="button"
                        className="ghost"
                        onClick={async () =>
                          setMessage(
                            (await copyText(
                              `UnM '${group.name}' 그룹코드: ${formatGroupCode(known.code)}\n` +
                                'UnM에서 로그인한 뒤 그룹 화면의 "그룹코드로 참여"에 이 코드를 입력해 주세요. ' +
                                '가입하면 옆자리 무대에서 함께 앉을 수 있어요.',
                            ))
                              ? '그룹코드와 안내 문구를 복사했어요. 친구에게 붙여넣어 보내 주세요.'
                              : '복사가 안 됐어요. 보기를 눌러 코드를 직접 복사해 주세요.',
                          )
                        }
                      >
                        코드 복사해 보내기
                      </button>
                    </>
                  ) : (
                    <span className="group-code-unknown">
                      {expiry && expiry !== '만료됨'
                        ? `이 기기에서는 코드를 볼 수 없어요 · ${expiry}`
                        : expiry === '만료됨'
                          ? '그룹코드가 만료됐어요'
                          : '그룹코드가 없어요'}
                    </span>
                  )}
                  {expiry && known ? <span className="group-code-expiry">{expiry}</span> : null}
                </div>

                {group.members.length > 0 && (
                  <ul className="group-member-list" aria-label={`${group.name} 멤버`}>
                    {group.members.map((m) => {
                      const isMe = Boolean(
                        (myUserId && m.id === myUserId) ||
                          (me && m.id && m.id === me.id),
                      );
                      const custom =
                        m.customCharacter ?? (isMe ? myCharacter?.custom : null);
                      const presence =
                        m.presence === 'online' || m.presence === 'away'
                          ? m.presence
                          : 'offline';
                      return (
                        <li key={m.id || m.name} className={isMe ? 'is-me' : undefined}>
                          <span className="group-member-character" aria-hidden="true">
                            {custom ? (
                              <CustomPixelArt
                                character={custom}
                                pixelSize={36 / custom.size}
                              />
                            ) : (
                              <Character
                                name={m.name}
                                bodyColor={memberColor(
                                  m.characterColor ??
                                    (isMe ? myCharacter?.color : undefined),
                                )}
                                kind={memberKind(
                                  m.characterVariant ??
                                    (isMe ? myCharacter?.kind : undefined),
                                )}
                                presence={presence}
                                bubble={null}
                                mini
                                onHoverChange={() => undefined}
                                onClick={() => undefined}
                              />
                            )}
                          </span>
                          <span className="group-member-name">
                            <span
                              className={`dot dot-${presence}`}
                              role="img"
                              aria-label={
                                presence === 'online'
                                  ? '활동중'
                                  : presence === 'away'
                                    ? '자리비움'
                                    : '오프라인'
                              }
                            />
                            <strong>{m.name}</strong>
                            {isMe ? <span className="member-tag member-tag-me">나</span> : null}
                            {m.role === 'owner' ? (
                              <span className="member-tag">방장</span>
                            ) : null}
                          </span>
                          {m.activity ? (
                            m.activityLink ? (
                              <button
                                type="button"
                                className="member-activity member-activity-link"
                                title="세부 링크 열기"
                                onClick={() => openExternal(m.activityLink!)}
                              >
                                {m.activity} 🔗
                              </button>
                            ) : (
                              <span className="member-activity" role="status">
                                {m.activity}
                              </span>
                            )
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}

                <div className="row group-card-actions">
                  {selectedId === group.id ? (
                    <span className="selected-chip">보낼 그룹으로 선택됨</span>
                  ) : (
                    <button type="button" disabled={busy} onClick={() => onSelect(group.id)}>
                      이 그룹으로 보내기
                    </button>
                  )}
                  {isOwner && !isTemp && (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          expiry && expiry !== '만료됨'
                            ? setConfirm({ groupId: group.id, kind: 'rotate' })
                            : void rotate(group)
                        }
                      >
                        {expiry ? '그룹코드 재발급' : '그룹코드 만들기'}
                      </button>
                      {expiry && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirm({ groupId: group.id, kind: 'revoke' })}
                        >
                          코드 폐기
                        </button>
                      )}
                    </>
                  )}
                  {!isTemp && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirm({ groupId: group.id, kind: 'leave' })}
                    >
                      나가기
                    </button>
                  )}
                  {isOwner && !isTemp && (
                    <button
                      type="button"
                      className="danger-text"
                      disabled={busy}
                      onClick={() => setConfirm({ groupId: group.id, kind: 'delete' })}
                    >
                      그룹 삭제
                    </button>
                  )}
                </div>

                {confirm?.groupId === group.id && (
                  <div className="group-confirm" role="alertdialog" aria-label="확인">
                    <p>
                      {confirm.kind === 'delete'
                        ? `‘${group.name}’ 그룹을 삭제할까요? 멤버 전원이 나가게 되고 되돌릴 수 없어요.`
                        : confirm.kind === 'leave'
                          ? isOwner
                            ? '방장이 나가면 다음 멤버에게 방장이 넘어가요. 혼자면 그룹이 삭제돼요. 나갈까요?'
                            : `‘${group.name}’ 그룹에서 나갈까요?`
                          : confirm.kind === 'rotate'
                            ? '그룹코드를 재발급하면 기존 코드는 쓸 수 없게 돼요. 계속할까요?'
                            : '그룹코드를 폐기하면 그 코드로는 더 가입할 수 없어요. 폐기할까요?'}
                    </p>
                    <div className="row">
                      <button
                        type="button"
                        className={confirm.kind === 'delete' ? 'danger-text' : 'primary-inline'}
                        onClick={() => {
                          if (confirm.kind === 'delete' || confirm.kind === 'leave') {
                            void removeGroup(group, confirm.kind);
                          } else if (confirm.kind === 'rotate') {
                            void rotate(group);
                          } else {
                            void revoke(group);
                          }
                        }}
                      >
                        {confirm.kind === 'delete'
                          ? '정말 삭제'
                          : confirm.kind === 'leave'
                            ? '나가기'
                            : confirm.kind === 'rotate'
                              ? '재발급'
                              : '폐기'}
                      </button>
                      <button type="button" onClick={() => setConfirm(null)}>
                        취소
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {joining && <p className="note">그룹코드로 가입하는 중이에요…</p>}

      <div className="card-row">
        <span className="card-row-icon" aria-hidden="true"><LineIcon name="plus" size={21} /></span>
        <div className="card-row-body">
          <strong>그룹 만들기</strong>
          <p>만들면 그룹코드가 바로 나와요. 카드의 "코드 복사해 보내기"로 친구에게 보내면, 친구가 코드를 입력해 가입해요.</p>
          <div className="row group-form-row">
            <input
              value={createName}
              maxLength={30}
              placeholder="그룹 이름"
              aria-label="새 그룹 이름"
              onChange={(e) => setCreateName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) void create();
              }}
            />
            <button
              type="button"
              className="primary-inline"
              disabled={creating || !createName.trim()}
              onClick={() => void create()}
            >
              {creating ? '만드는 중…' : '그룹 만들기'}
            </button>
          </div>
        </div>
      </div>

      <div className="card-row">
        <span className="card-row-icon" aria-hidden="true"><LineIcon name="key" size={21} /></span>
        <div className="card-row-body">
          <strong>그룹코드로 참여</strong>
          <p>친구에게 받은 그룹코드를 입력하면 바로 참여해요.</p>
          <div className="row group-form-row">
            <input
              value={joinCode}
              maxLength={20}
              placeholder="XXXX-XXXX-XXXX"
              aria-label="그룹코드"
              autoCapitalize="characters"
              onChange={(e) => setJoinCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) void join();
              }}
            />
            <button
              type="button"
              className="primary-inline"
              disabled={joining || !joinCode.trim()}
              onClick={() => void join()}
            >
              {joining ? '참여하는 중…' : '참여하기'}
            </button>
          </div>
        </div>
      </div>

      <div className="row">
        <button type="button" className="icon-text-btn" onClick={onRefresh}>
          <LineIcon name="refresh" size={15} /> 새로고침
        </button>
        {message && (
          <span className="note group-message" role="status">
            {message}
          </span>
        )}
      </div>
    </div>
  );
}
