// 실제 친구 그룹: 서버 그룹(정원 5명, 표시 최대 2개)의 생성·가입·관리 UI.
// 그룹 카드는 이름·인원·멤버·표시 토글만 보여준다. 재발급/폐기/이름변경/
// 나가기/삭제/내보내기/코드 복사·공유 같은 나머지 액션은 ⋯ 메뉴 안에 둔다.
// 그룹코드는 생성/재발급 직후에만 알 수 있어 그 자리에서 복사/공유하게 한다.
// 모든 변경 액션은 낙관적 업데이트다: 클릭 즉시 App의 groups 상태에
// 반영하고(생성은 임시 카드), 서버 응답으로 교체하거나 백그라운드로만
// 재조회한다. 실패하면 역연산으로 되돌리고 오류를 알린다.
import { useEffect, useRef, useState } from 'react';
import {
  ApiError,
  api,
  errorMessage,
  type AuthUser,
  type ServerGroup,
} from '../application/api';
import { Character } from './Character';
import { LineIcon } from './LineIcon';
import { normalizeAppliedCustomCharacter } from '../domain/customCharacter';
import {
  MAX_GROUP_MEMBERS,
  MAX_VISIBLE_GROUPS,
  TEMP_GROUP_PREFIX,
  appendGroup,
  canEnableVisible,
  formatInviteExpiry,
  inviteExpiryMs,
  isGroupVisible,
  isTempGroupId,
  maskGroupCode,
  normalizeColor,
  normalizePresence,
  normalizeVariant,
  patchGroup,
  remainingInviteSlots,
  removeGroup,
  removeGroupMemberLocal,
  replaceGroup,
  restoreGroup,
  restoreGroupMember,
  visibleGroupCount,
} from './groupLogic';
import { copyText } from './links';
import { PRESENCE_LABEL } from './prefs';

interface LatestInvite {
  groupId: string;
  groupName: string;
  code: string;
}

function newClientRequestId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  // 구형 웹뷰 폴백: UUID 형태의 무작위 문자열.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/** App이 든 그룹 목록을 낙관적으로 바꿀 때 쓰는 업데이터. */
export type GroupsChange = (
  updater: (prev: ServerGroup[]) => ServerGroup[],
) => void;

/**
 * 첫 사용자 안내: 그룹이 없을 때 그룹코드를 보내기까지의 흐름.
 * loggedIn이면 1단계(로그인)는 끝난 것으로 표시한다.
 */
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
      body: '그룹을 만들면 그룹코드가 나와요. 복사·공유로 친구에게 보내면, 친구가 코드를 입력해 가입하고 무대에서 함께 앉아요.',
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

export function Groups(props: {
  /** 설정 카테고리 안에 인라인으로 들어갈 때 제목을 숨긴다(설정 헤더가 대신한다). */
  embedded?: boolean;
  user: AuthUser | null;
  groups: ServerGroup[];
  loading: boolean;
  error: string | null;
  /** silent면 로딩 표시 없이 백그라운드로만 맞춘다. */
  onRefresh: (opts?: { silent?: boolean }) => Promise<boolean>;
  /** 낙관적 업데이트: 클릭 즉시 목록에 반영하고 실패 시 되돌린다. */
  onGroupsChange: GroupsChange;
  onOpenAccount: () => void;
  showToast: (msg: string) => void;
}) {
  const { user, groups } = props;
  const [createName, setCreateName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [latestInvite, setLatestInvite] = useState<LatestInvite | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  // 그룹코드는 기본 마스킹. 방금 받은 코드만 보기 버튼으로 펼친다.
  const [showInviteCode, setShowInviteCode] = useState(false);
  const visibleCount = visibleGroupCount(groups);
  // 상태(busyKey)는 다음 렌더에야 반영되므로, 같은 틱의 중복 클릭은
  // ref로 즉시 막는다. 그룹 만들기 중복 생성 방지의 1차 방어선.
  const busyRef = useRef(false);
  // 멱등키: 같은 이름으로 실패 후 재시도하면 같은 키를 다시 보내고,
  // 성공하거나 이름이 바뀌면 새 키를 만든다.
  const createRequestRef = useRef<{ name: string; id: string } | null>(null);
  const creating = busyKey === 'create';

  // ⋯ 메뉴: 바깥을 누르거나 Escape를 누르면 닫는다.
  useEffect(() => {
    if (!openMenuId) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('.group-menu-wrap')) setOpenMenuId(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuId(null);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [openMenuId]);

  function fail(e: unknown, context?: 'create' | 'join' | 'rename') {
    let msg = errorMessage(e);
    if (e instanceof ApiError) {
      if (context === 'join' && (e.code === 'not_found' || e.code === 'invalid_input')) {
        msg = '그룹코드를 확인해 주세요. 만료됐거나 폐기된 코드일 수 있어요.';
      } else if (
        (context === 'create' || context === 'rename') &&
        e.code === 'invalid_input'
      ) {
        msg = '그룹 이름을 확인해 주세요.';
      }
    }
    setNotice(msg);
    props.showToast(msg);
  }

  /**
   * 낙관적 실행: optimistic()으로 클릭 즉시 화면을 바꾸고 서버를 부른다.
   * 성공하면 토스트만 띄우고, 목록 재조회는 기다리지 않고 백그라운드
   * (silent)로만 맞춘다. 응답 데이터로 직접 교체한 액션은
   * refreshAfter: false로 재조회 자체를 생략한다.
   * 실패하면 rollback()으로 화면을 되돌리고, 서버와 어긋났을 수 있어
   * 백그라운드 재조회로 최종 상태를 맞춘다.
   */
  async function run(
    key: string,
    action: () => Promise<void>,
    opts: {
      successMsg?: string;
      context?: 'create' | 'join' | 'rename';
      optimistic?: () => void;
      rollback?: () => void;
      refreshAfter?: boolean;
    } = {},
  ) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyKey(key);
    setNotice(null);
    opts.optimistic?.();
    try {
      await action();
      if (opts.successMsg) props.showToast(opts.successMsg);
      if (opts.refreshAfter !== false) {
        void props.onRefresh({ silent: true });
      }
    } catch (e) {
      opts.rollback?.();
      fail(e, opts.context);
      void props.onRefresh({ silent: true });
    } finally {
      busyRef.current = false;
      setBusyKey(null);
    }
  }

  /** 카드 하나를 지우는 액션(삭제/나가기)의 낙관 반영+롤백 쌍. */
  function removalOf(group: ServerGroup) {
    const index = groups.findIndex((g) => g.id === group.id);
    const prevInvite = latestInvite;
    return {
      optimistic: () => {
        props.onGroupsChange((prev) => removeGroup(prev, group.id));
        if (latestInvite?.groupId === group.id) setLatestInvite(null);
      },
      rollback: () => {
        props.onGroupsChange((prev) => restoreGroup(prev, group, index));
        setLatestInvite(prevInvite);
      },
    };
  }

  function createGroup() {
    const name = createName.trim();
    if (!name || busyRef.current) return;
    if (createRequestRef.current?.name !== name) {
      createRequestRef.current = { name, id: newClientRequestId() };
    }
    const clientRequestId = createRequestRef.current.id;
    // 임시 카드: 서버 응답이 오면 실제 그룹으로 그 자리에서 교체된다.
    // 표시 기본값은 서버와 같다(표시 2개 미만이면 켜짐).
    const temp: ServerGroup = {
      id: `${TEMP_GROUP_PREFIX}${clientRequestId}`,
      name,
      ownerId: user?.id ?? '',
      role: 'owner',
      memberCount: 1,
      capacity: MAX_GROUP_MEMBERS,
      visible: visibleCount < MAX_VISIBLE_GROUPS,
      inviteExpiresAt: null,
      members: user
        ? [
            {
              id: user.id,
              name: user.name,
              role: 'owner',
              characterVariant: null,
              characterColor: null,
              presence: 'online',
            },
          ]
        : [],
    };
    void run(
      'create',
      async () => {
        const r = await api.createGroup(name, clientRequestId);
        // 성공했으니 다음 그룹 만들기는 새 멱등키를 쓴다.
        createRequestRef.current = null;
        props.onGroupsChange((prev) => replaceGroup(prev, temp.id, r.group));
        // 멱등 재요청이면 코드가 null이다. 그때는 ⋯ 메뉴 재발급으로 받는다.
        if (r.inviteCode) {
          setShowInviteCode(false);
          setLatestInvite({
            groupId: r.group.id,
            groupName: r.group.name || name,
            code: r.inviteCode,
          });
        }
      },
      {
        successMsg: '그룹을 만들었어요. 그룹코드를 친구에게 보내 주세요.',
        context: 'create',
        // 응답 그룹으로 직접 교체했으니 재조회는 필요 없다.
        refreshAfter: false,
        optimistic: () => {
          props.onGroupsChange((prev) => appendGroup(prev, temp));
          setCreateName('');
        },
        rollback: () => {
          props.onGroupsChange((prev) => removeGroup(prev, temp.id));
          setCreateName(name);
        },
      },
    );
  }

  async function shareGroupCode(invite: LatestInvite) {
    const text =
    `UnM '${invite.groupName}' 그룹코드: ${invite.code}\n` +
    'UnM에서 로그인한 뒤 그룹 화면의 "그룹코드로 가입하기"에 이 코드를 입력해 주세요. ' +
    '가입하면 옆자리 무대에서 함께 앉을 수 있어요.';
    if (navigator.share) {
      try {
        await navigator.share({ title: 'UnM 그룹코드', text });
        return;
      } catch {
        /* 공유를 취소했거나 실패하면 복사로 넘긴다 */
      }
    }
    const ok = await copyText(invite.code);
    props.showToast(
      ok ? '그룹코드를 복사했어요.' : '복사가 안 됐어요. 코드를 길게 눌러 복사해 주세요.',
    );
  }

  function toggleVisible(group: ServerGroup) {
    const next = !isGroupVisible(group);
    if (next && !canEnableVisible(groups, group.id)) {
      const msg = `표시 그룹은 최대 ${MAX_VISIBLE_GROUPS}개예요. 다른 그룹 표시를 먼저 꺼 주세요.`;
      setNotice(msg);
      props.showToast(msg);
      return;
    }
    void run(
      `visible:${group.id}`,
      async () => {
        await api.setGroupVisibility(group.id, next);
      },
      {
        successMsg: next
          ? `'${group.name}' 멤버를 무대에 표시해요.`
          : `'${group.name}' 표시를 껐어요.`,
        optimistic: () =>
          props.onGroupsChange((prev) =>
            patchGroup(prev, group.id, { visible: next }),
          ),
        rollback: () =>
          props.onGroupsChange((prev) =>
            patchGroup(prev, group.id, { visible: !next }),
          ),
      },
    );
  }

  /** 그룹코드 재발급/만들기. 카드 행과 ⋯ 메뉴가 함께 쓴다. */
  function rotateInvite(group: ServerGroup, inviteAlive: boolean) {
    if (
      inviteAlive &&
      !window.confirm(
        '그룹코드를 재발급하면 기존 코드는 쓸 수 없게 돼요. 계속할까요?',
      )
    ) {
      return;
    }
    void run(
      `invite:${group.id}`,
      async () => {
        const r = await api.rotateGroupInvite(group.id);
        if (r.inviteExpiresAt !== undefined) {
          props.onGroupsChange((prev) =>
            patchGroup(prev, group.id, {
              inviteExpiresAt: r.inviteExpiresAt,
            }),
          );
        }
        setShowInviteCode(false);
        setLatestInvite({
          groupId: group.id,
          groupName: group.name,
          code: r.inviteCode,
        });
      },
      {
        successMsg: '새 그룹코드를 만들었어요.',
        refreshAfter: false,
      },
    );
  }

  /** 그룹 나가기. 카드 행과 ⋯ 메뉴가 함께 쓴다(낙관 반영+롤백 포함). */
  function leaveGroup(group: ServerGroup, isOwner: boolean, memberCount: number) {
    if (
      !window.confirm(
        isOwner
          ? memberCount > 1
            ? `'${group.name}' 그룹에서 나갈까요? 가장 오래된 멤버가 새 방장이 돼요.`
            : `'${group.name}' 그룹에서 나가면 혼자라 그룹이 삭제돼요. 나갈까요?`
          : `'${group.name}' 그룹에서 나갈까요?`,
      )
    ) {
      return;
    }
    void run(
      `leave:${group.id}`,
      async () => {
        await api.leaveGroup(group.id);
      },
      {
        successMsg: '그룹에서 나왔어요.',
        ...removalOf(group),
      },
    );
  }

  if (!user) {
    return (
      <>
        {!props.embedded && <h2>실제 친구 그룹</h2>}
        <div className="card">
          <p>
            로그인하면 실제 친구와 그룹을 만들어 무대에서 공 던지기·커지기·채팅·파일을
            주고받을 수 있어요. 그룹은 정원 {MAX_GROUP_MEMBERS}명이라 본인 외
            최대 4명까지 초대할 수 있고, 무대에 표시하는 그룹은 최대{' '}
            {MAX_VISIBLE_GROUPS}개예요.
          </p>
          <GroupStartGuide loggedIn={false} />
          <p className="hint block">
            로그인 없이도 주민 모임과 기록은 그대로 쓸 수 있어요.
          </p>
          <button type="button" className="sub-btn wide" onClick={props.onOpenAccount}>
            계정 열기
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <div
        className="row-gap"
        style={{
          justifyContent: props.embedded ? 'flex-end' : 'space-between',
          alignItems: 'flex-end',
        }}
      >
        {!props.embedded && <h2>실제 친구 그룹</h2>}
        <button
          type="button"
          className="sub-btn group-switch"
          disabled={props.loading}
          onClick={() => void props.onRefresh()}
        >
          <LineIcon name="refresh" size={15} /> 새로고침
        </button>
      </div>
      <p className="hint block">
        그룹 정원 {MAX_GROUP_MEMBERS}명(본인 외 초대 최대 4명) · 무대 표시{' '}
        {visibleCount}/{MAX_VISIBLE_GROUPS}개. 표시를 켠 그룹 멤버가 옆자리
        무대에 실제 캐릭터로 서요.
      </p>

      {notice && (
        <div className="card" role="alert">
          <p>{notice}</p>
        </div>
      )}
      {props.error && (
        <div className="card" role="alert">
          <p>그룹을 불러오지 못했어요. {props.error}</p>
          <button
            type="button"
            className="sub-btn wide"
            disabled={props.loading}
            onClick={() => void props.onRefresh()}
          >
            다시 불러오기
          </button>
        </div>
      )}

      {latestInvite && (
        <div className="card group-form-card">
          <span className="cell-label">
            3단계 · ‘{latestInvite.groupName}’ 그룹코드를 친구에게 보내요
          </span>
          <input
            className="text-input link-input"
            readOnly
            value={showInviteCode ? latestInvite.code : maskGroupCode(latestInvite.code)}
            aria-label="그룹코드"
            onFocus={(e) => e.target.select()}
          />
          <p className="hint block">
            코드는 지금만 볼 수 있고 옆 사람이 볼 수 있어 기본은 가려 둬요.
            아래 버튼으로 복사·공유해 친구에게 보내면, 친구가 로그인한 뒤
            그룹 화면에서 코드를 입력해 가입해요. 가입한 친구는 표시를 켠
            그룹에서 무대에 함께 앉아요.
          </p>
          <div className="sub-row">
            <button
              type="button"
              className="sub-btn"
              aria-pressed={showInviteCode}
              onClick={() => setShowInviteCode((v) => !v)}
            >
              {showInviteCode ? '코드 가리기' : '코드 보기'}
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => void shareGroupCode(latestInvite)}
            >
              그룹코드 복사·공유해서 보내기
            </button>
            <button
              type="button"
              className="sub-btn"
              onClick={() => setLatestInvite(null)}
            >
              닫기
            </button>
          </div>
        </div>
      )}

      <div className="card group-form-card">
        <span className="cell-label icon-label"><LineIcon name="plus" size={15} /> 새 그룹 만들기</span>
        <input
          className="text-input"
          value={createName}
          maxLength={30}
          placeholder="예: 점심 옆자리"
          aria-label="새 그룹 이름"
          disabled={creating}
          onChange={(e) => setCreateName(e.target.value)}
        />
        <button
          type="button"
          className="primary"
          disabled={busyKey !== null || !createName.trim()}
          aria-busy={creating}
          onClick={createGroup}
        >
          {creating ? (
            <>
              <span className="btn-spinner" aria-hidden="true" />
              그룹 만드는 중…
            </>
          ) : (
            '그룹 만들고 그룹코드 받기'
          )}
        </button>
        <span className="cell-label icon-label"><LineIcon name="key" size={15} /> 그룹코드로 가입하기</span>
        <input
          className="text-input"
          value={joinCode}
          maxLength={40}
          placeholder="예: ABCD-EFGH-JKLM"
          aria-label="그룹코드"
          autoCapitalize="characters"
          onChange={(e) => setJoinCode(e.target.value)}
        />
        <button
          type="button"
          className="sub-btn wide"
          disabled={busyKey !== null || !joinCode.trim()}
          onClick={() =>
            void run(
              'join',
              async () => {
                const r = await api.joinGroup(joinCode.trim());
                setJoinCode('');
                if (r.group) {
                  const joined = r.group;
                  props.onGroupsChange((prev) => appendGroup(prev, joined));
                } else {
                  void props.onRefresh({ silent: true });
                }
              },
              {
                successMsg: '그룹에 가입했어요. 표시를 켜면 무대에서 만나요.',
                context: 'join',
                refreshAfter: false,
              },
            )
          }
        >
          그룹코드로 가입
        </button>
      </div>

      {props.loading && groups.length === 0 ? (
        <p className="hint block">그룹을 불러오는 중이에요…</p>
      ) : groups.length === 0 ? (
        <>
          <p className="hint block">
            아직 실제 친구 그룹이 없어요. 아래 순서로 시작해 보세요.
          </p>
          <GroupStartGuide loggedIn />
        </>
      ) : (
        <div className="group-list">
          {groups.map((group) => {
            const isOwner = group.role === 'owner' || group.ownerId === user.id;
            const visible = isGroupVisible(group);
            const memberCount = Math.max(
              group.memberCount || 0,
              group.members?.length ?? 0,
            );
            const capacity = group.capacity || MAX_GROUP_MEMBERS;
            const slots = remainingInviteSlots(group);
            const expiry = formatInviteExpiry(group.inviteExpiresAt);
            const expiryAt = inviteExpiryMs(group.inviteExpiresAt);
            const inviteAlive = expiryAt !== null && expiryAt > Date.now();
            const busy = busyKey !== null;
            // 생성 중인 임시 카드: 메뉴·토글은 서버 그룹으로 교체된 뒤에만.
            const pending = isTempGroupId(group.id);
            const menuOpen = openMenuId === group.id;
            const knownInvite =
              latestInvite?.groupId === group.id ? latestInvite : null;
            const closeMenu = () => setOpenMenuId(null);
            return (
              <div
                key={group.id}
                aria-busy={pending}
                className={`group-card${visible ? ' active' : ''}${menuOpen ? ' menu-open' : ''}${pending ? ' pending' : ''}`}
              >
                <div className="group-head">
                  <div className="group-title">
                    <span className="friend-name">{group.name}</span>
                    {pending ? (
                      <em className="demo-badge group-active-badge">만드는 중…</em>
                    ) : (
                      isOwner && (
                        <em className="demo-badge group-active-badge">방장</em>
                      )
                    )}
                    <p className="hint block">
                      {memberCount}/{capacity}명
                      {slots > 0 ? ` · ${slots}자리 남았어요` : ' · 정원이 찼어요'}
                    </p>
                  </div>
                  <div className="group-menu-wrap">
                    <button
                      type="button"
                      className="group-menu-btn"
                      aria-label={`${group.name} 그룹 메뉴`}
                      aria-haspopup="menu"
                      aria-expanded={menuOpen}
                      disabled={pending}
                      onClick={() => setOpenMenuId(menuOpen ? null : group.id)}
                    >
                      <LineIcon name="more" size={22} />
                    </button>
                    {menuOpen && (
                      <div className="group-menu" role="menu" aria-label={`${group.name} 액션`}>
                        {isOwner && (
                          <p className="group-menu-info">
                            {inviteAlive
                              ? `그룹코드 · ${expiry}`
                              : expiry
                                ? `그룹코드 만료됨 · ${expiry.replace('까지', '')}`
                                : '그룹코드 없음'}
                          </p>
                        )}
                        {knownInvite && (
                          <button
                            type="button"
                            role="menuitem"
                            className="group-menu-item"
                            onClick={() => {
                              closeMenu();
                              void shareGroupCode(knownInvite);
                            }}
                          >
                            그룹코드 복사·공유
                          </button>
                        )}
                        {isOwner && (
                          <>
                            <button
                              type="button"
                              role="menuitem"
                              className="group-menu-item"
                              disabled={busy}
                              onClick={() => {
                                closeMenu();
                                rotateInvite(group, inviteAlive);
                              }}
                            >
                              {expiry ? '그룹코드 재발급' : '그룹코드 만들기'}
                            </button>
                            {inviteAlive && (
                              <button
                                type="button"
                                role="menuitem"
                                className="group-menu-item danger"
                                disabled={busy}
                                onClick={() => {
                                  closeMenu();
                                  if (
                                    !window.confirm(
                                      '그룹코드를 폐기하면 그 코드로는 더 가입할 수 없어요. 폐기할까요?',
                                    )
                                  ) {
                                    return;
                                  }
                                  const prevInvite = latestInvite;
                                  void run(
                                    `invite-delete:${group.id}`,
                                    async () => {
                                      await api.deleteGroupInvite(group.id);
                                    },
                                    {
                                      successMsg: '그룹코드를 폐기했어요.',
                                      optimistic: () => {
                                        props.onGroupsChange((prev) =>
                                          patchGroup(prev, group.id, {
                                            inviteExpiresAt: null,
                                          }),
                                        );
                                        if (latestInvite?.groupId === group.id) {
                                          setLatestInvite(null);
                                        }
                                      },
                                      rollback: () => {
                                        props.onGroupsChange((prev) =>
                                          patchGroup(prev, group.id, {
                                            inviteExpiresAt: group.inviteExpiresAt,
                                          }),
                                        );
                                        setLatestInvite(prevInvite);
                                      },
                                    },
                                  );
                                }}
                              >
                                그룹코드 폐기
                              </button>
                            )}
                            <button
                              type="button"
                              role="menuitem"
                              className="group-menu-item"
                              disabled={busy}
                              onClick={() => {
                                closeMenu();
                                setRenaming({ id: group.id, name: group.name });
                              }}
                            >
                              이름 변경
                            </button>
                            {(group.members ?? [])
                              .filter((member) => member.id !== user.id)
                              .map((member) => (
                                <button
                                  key={member.id}
                                  type="button"
                                  role="menuitem"
                                  className="group-menu-item danger"
                                  disabled={busy}
                                  onClick={() => {
                                    closeMenu();
                                    if (
                                      !window.confirm(
                                        `${member.name}님을 '${group.name}' 그룹에서 내보낼까요?`,
                                      )
                                    ) {
                                      return;
                                    }
                                    const memberIndex = (group.members ?? []).findIndex(
                                      (m) => m.id === member.id,
                                    );
                                    void run(
                                      `remove:${group.id}:${member.id}`,
                                      async () => {
                                        await api.removeGroupMember(group.id, member.id);
                                      },
                                      {
                                        successMsg: `${member.name}님을 내보냈어요.`,
                                        optimistic: () =>
                                          props.onGroupsChange((prev) =>
                                            removeGroupMemberLocal(prev, group.id, member.id),
                                          ),
                                        rollback: () =>
                                          props.onGroupsChange((prev) =>
                                            restoreGroupMember(
                                              prev,
                                              group.id,
                                              member,
                                              memberIndex,
                                            ),
                                          ),
                                      },
                                    );
                                  }}
                                >
                                  {member.name} 내보내기
                                </button>
                              ))}
                          </>
                        )}
                        <button
                          type="button"
                          role="menuitem"
                          className="group-menu-item"
                          disabled={busy}
                          onClick={() => {
                            closeMenu();
                            leaveGroup(group, isOwner, memberCount);
                          }}
                        >
                          그룹 나가기
                        </button>
                        {isOwner && (
                          <button
                            type="button"
                            role="menuitem"
                            className="group-menu-item danger"
                            disabled={busy}
                            onClick={() => {
                              closeMenu();
                              if (
                                !window.confirm(
                                  `'${group.name}' 그룹을 삭제할까요? 멤버 전원이 그룹에서 빠져요. 되돌릴 수 없어요.`,
                                )
                              ) {
                                return;
                              }
                              void run(
                                `delete:${group.id}`,
                                async () => {
                                  await api.deleteGroup(group.id);
                                },
                                {
                                  successMsg: '그룹을 삭제했어요.',
                                  ...removalOf(group),
                                },
                              );
                            }}
                          >
                            그룹 삭제
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* 멤버 목록: 각 멤버의 실제 캐릭터(프리셋/자체 도트)와
                    닉네임을 함께 보여준다. 내 행은 맨 위에서 강조한다. */}
                <ul className="friend-list group-members-list">
                  {(group.members ?? []).length === 0 && (
                    <li className="hint block">멤버 정보를 불러오는 중이에요.</li>
                  )}
                  {[...(group.members ?? [])]
                    .sort((x, y) =>
                      x.id === user.id ? -1 : y.id === user.id ? 1 : 0,
                    )
                    .map((member) => {
                    const presence = normalizePresence(member.presence);
                    const isMe = member.id === user.id;
                    return (
                      <li
                        key={member.id}
                        className={`friend-row rich group-member-row${isMe ? ' is-me' : ''}`}
                      >
                        <span className="friend-avatar group-member-avatar">
                          <Character
                            bare
                            label={member.name}
                            size={46}
                            bodyColor={normalizeColor(member.characterColor)}
                            variant={normalizeVariant(member.characterVariant)}
                            custom={normalizeAppliedCustomCharacter(member.customCharacter)}
                            swirl={false}
                            pose={
                              presence === 'offline'
                                ? 'sleep'
                                : presence === 'away'
                                  ? 'doze'
                                  : 'idle'
                            }
                          />
                          <span
                            className={`presence-dot presence-${presence} avatar-dot`}
                            aria-hidden="true"
                          />
                        </span>
                        <div className="friend-meta" style={{ flex: 1 }}>
                          <span className="friend-name">
                            {member.name}
                            {isMe && (
                              <em className="demo-badge group-active-badge">나</em>
                            )}
                            {member.role === 'owner' && (
                              <em className="demo-badge group-active-badge">방장</em>
                            )}
                          </span>
                          <span className="hint group-member-presence">
                            <span
                              className={`presence-dot presence-${presence}`}
                              aria-hidden="true"
                            />
                            {PRESENCE_LABEL[presence]}
                            {isMe ? ' · 내 캐릭터' : ''}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>

                {isOwner && renaming?.id === group.id && (
                  <>
                    <input
                      className="text-input"
                      value={renaming.name}
                      maxLength={30}
                      aria-label="그룹 이름"
                      autoFocus
                      onChange={(e) =>
                        setRenaming({ id: group.id, name: e.target.value })
                      }
                    />
                    <div className="sub-row">
                      <button
                        type="button"
                        className="sub-btn"
                        disabled={busy || !renaming.name.trim()}
                        onClick={() => {
                          const oldName = group.name;
                          const newName = renaming.name.trim();
                          void run(
                            `rename:${group.id}`,
                            async () => {
                              const r = await api.renameGroup(group.id, newName);
                              if (r.group) {
                                const renamed = r.group;
                                props.onGroupsChange((prev) =>
                                  replaceGroup(prev, group.id, renamed),
                                );
                              } else {
                                void props.onRefresh({ silent: true });
                              }
                            },
                            {
                              successMsg: '그룹 이름을 바꿨어요.',
                              context: 'rename',
                              refreshAfter: false,
                              optimistic: () => {
                                props.onGroupsChange((prev) =>
                                  patchGroup(prev, group.id, { name: newName }),
                                );
                                setRenaming(null);
                              },
                              rollback: () => {
                                props.onGroupsChange((prev) =>
                                  patchGroup(prev, group.id, { name: oldName }),
                                );
                                setRenaming({ id: group.id, name: newName });
                              },
                            },
                          );
                        }}
                      >
                        이름 저장
                      </button>
                      <button
                        type="button"
                        className="sub-btn"
                        disabled={busy}
                        onClick={() => setRenaming(null)}
                      >
                        취소
                      </button>
                    </div>
                  </>
                )}

                {isOwner && !pending && (
                  <div className="group-code-row">
                    <span className="group-code-text">
                      <span className="friend-name icon-label"><LineIcon name="key" size={17} /> 그룹코드</span>
                      <span className="hint block">
                        {knownInvite
                          ? `${maskGroupCode(knownInvite.code)}${expiry ? ` · ${expiry}` : ''}`
                          : inviteAlive
                            ? `••••-••••-••••${expiry ? ` · ${expiry}` : ''} · 코드는 만들 때만 보여요`
                            : expiry
                              ? `만료됨 · ${expiry.replace('까지', '')}`
                              : '아직 없어요'}
                      </span>
                    </span>
                    {knownInvite ? (
                      <button
                        type="button"
                        className="sub-btn group-code-btn"
                        onClick={() => void shareGroupCode(knownInvite)}
                      >
                        코드 복사
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="sub-btn group-code-btn"
                        disabled={busy}
                        onClick={() => rotateInvite(group, inviteAlive)}
                      >
                        {expiry ? '새 코드 받기' : '코드 만들기'}
                      </button>
                    )}
                  </div>
                )}

                <div className="group-visible-row">
                  <span className="group-visible-label">
                    <span className="friend-name">화면에 표시</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={visible}
                      aria-label={`${group.name} 화면 표시`}
                      className={`switch${visible ? ' on' : ''}`}
                      disabled={busy || pending}
                      onClick={() => toggleVisible(group)}
                    >
                      <span className="switch-knob" />
                    </button>
                  </span>
                  {!pending && (
                    <button
                      type="button"
                      className="text-btn danger-text group-leave-btn"
                      disabled={busy}
                      onClick={() => leaveGroup(group, isOwner, memberCount)}
                    >
                      나가기
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
