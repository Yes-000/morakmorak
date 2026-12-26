// 서버 그룹 관리: 만들기·그룹코드 가입·나가기·삭제·화면 표시·그룹코드를
// 데스크톱 창 안에서 끝낸다(웹으로 보내지 않는다). 그룹 탭과 설정 그룹
// 카테고리가 같은 컴포넌트를 쓴다. 항목·이름·순서·표시는 모바일 웹
// 그룹 설정(app/src/ui/Groups.tsx)과 통일한다: 새로고침 → 정원·표시 현황
// → 만들기/가입 한 카드 → 그룹 카드(⋯ 메뉴·멤버·그룹코드·표시 토글·나가기).
// 데스크톱 전용 "이 그룹으로 보내기"만 카드 하단 액션 영역에 덧붙인다.
//
// 낙관적 업데이트: 만들기/나가기/삭제/표시 토글/이름 변경/내보내기는
// 화면에 먼저 반영하고 실패하면 되돌린다. 만들기는 멱등 키
// (clientRequestId)와 중복 클릭 방지로 여러 번 눌러도 그룹이 하나만 생긴다.
// 그룹코드는 그룹마다 고정된 평문으로 그룹 목록 응답(group.inviteCode)에
// 실려 온다(만료·재발급·폐기 없음). 카드에는 앞2자·뒤2자만 보이는
// 마스킹(AB**-****-**YZ)과 옆의 복사 버튼만 보여주고, 코드는 이 기기에
// 따로 보관하지 않는다.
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
  removeServerGroupMember,
  renameServerGroup,
  setServerGroupVisibility,
  type ServerGroup,
  type ServerGroupMember,
} from './serverApi';
import {
  GROUP_CAPACITY,
  GROUP_VISIBLE_LIMIT,
  formatGroupCode,
  groupErrorMessage,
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
      body: '그룹을 만들면 고정 그룹코드가 카드에 나와요. 복사해서 친구에게 보내면, 친구가 코드를 입력해 가입하고 무대에서 함께 앉아요.',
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

/** 구버전이 이 기기에 보관하던 그룹코드 평문 키. 이제 서버 inviteCode만 쓴다 */
const LEGACY_KNOWN_CODES_KEY = 'morakmorak:group-codes';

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

type ConfirmKind = 'leave' | 'delete' | 'kick';

interface ConfirmState {
  groupId: string;
  kind: ConfirmKind;
  /** kick일 때 내보낼 멤버 */
  member?: ServerGroupMember;
}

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
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [busyGroupId, setBusyGroupId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [me, setMe] = useState(loadMyUser);
  // 같은 이름으로 재시도하면 같은 멱등 키를 써서 중복 생성을 막는다
  const createKeyRef = useRef<{ name: string; key: string } | null>(null);
  const groupsRef = useRef(groups);
  groupsRef.current = groups;

  const visibleCount = groups.filter((g) => g.visible).length;
  const myId = myUserId || me?.id || '';

  useEffect(() => {
    const sync = () => setMe(loadMyUser());
    window.addEventListener(AUTH_CHANGED_EVENT, sync);
    return () => window.removeEventListener(AUTH_CHANGED_EVENT, sync);
  }, []);

  // 구버전이 로컬에 보관하던 그룹코드 평문은 지운다(서버 inviteCode만 쓴다).
  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_KNOWN_CODES_KEY);
    } catch {
      /* 무시 */
    }
  }, []);

  // ⋯ 메뉴: 바깥을 누르거나 Escape를 누르면 닫는다(모바일과 동일).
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

  const replaceGroup = (id: string, next: ServerGroup | null) => {
    const list = groupsRef.current;
    onGroupsChange(
      next === null
        ? list.filter((g) => g.id !== id)
        : list.map((g) => (g.id === id ? next : g)),
    );
  };

  /** 맥락별 오류 문구(모바일과 동일): 가입 코드/그룹 이름 오류를 좁혀 알린다. */
  const errorText = (e: unknown, context?: 'create' | 'join' | 'rename') => {
    const code = (e as Error).message;
    if (context === 'join' && (code === 'not_found' || code === 'invalid_input')) {
      return '그룹코드를 확인해 주세요.';
    }
    if ((context === 'create' || context === 'rename') && code === 'invalid_input') {
      return '그룹 이름을 확인해 주세요.';
    }
    return groupErrorMessage(code);
  };

  const create = async () => {
    const name = createName.trim();
    if (!name || creating || joining) return;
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
      inviteCode: null,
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
    setCreateName('');
    onGroupsChange([...groupsRef.current, temp]);
    try {
      const group = await createServerGroup(name, key);
      createKeyRef.current = null;
      const list = groupsRef.current.filter((g) => g.id !== tempId && g.id !== group.id);
      onGroupsChange([...list, group]);
      setMessage('그룹을 만들었어요. 카드의 그룹코드를 복사해 친구에게 보내 주세요.');
      onSelect(group.id);
    } catch (e) {
      replaceGroup(tempId, null);
      setCreateName(name);
      setMessage(errorText(e, 'create'));
    } finally {
      setCreating(false);
    }
  };

  const join = async () => {
    const code = joinCode.trim();
    if (!code || joining || creating) return;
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
      setMessage('그룹에 가입했어요. 표시를 켜면 무대에서 만나요.');
    } catch (e) {
      setMessage(errorText(e, 'join'));
    } finally {
      setJoining(false);
    }
  };

  /** ⋯ 메뉴 "그룹코드 복사·공유": 전체 코드+가입 안내를 공유하거나 복사로 폴백. */
  const shareGroupCode = async (group: ServerGroup) => {
    if (!group.inviteCode) return;
    const code = formatGroupCode(group.inviteCode);
    const text =
      `UnM에서 함께 앉아요! '${group.name}' 그룹코드: ${code}\n` +
      '앱 받기: https://morakmorak.pages.dev/download (Android·Windows·Mac·웹)\n' +
      '로그인한 뒤 그룹 화면의 "그룹코드로 가입하기"에 이 코드를 입력해 주세요. ' +
      '가입하면 화면 가장자리에서 캐릭터로 채팅하고 응원할 수 있어요.';
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title: 'UnM 그룹코드', text });
        return;
      } catch {
        /* 공유를 취소했거나 실패하면 복사로 넘긴다 */
      }
    }
    setMessage(
      (await copyText(text))
        ? '그룹코드와 가입 안내를 복사했어요.'
        : '복사가 안 됐어요. 잠시 뒤에 다시 해 주세요.',
    );
  };

  /** 카드 행 복사 버튼: 마스킹 표기와 무관하게 전체 고정 코드를 복사한다. */
  const copyGroupCode = async (group: ServerGroup) => {
    if (!group.inviteCode) return;
    setMessage(
      (await copyText(formatGroupCode(group.inviteCode)))
        ? '그룹코드를 복사했어요.'
        : '복사가 안 됐어요. 잠시 뒤에 다시 해 주세요.',
    );
  };

  const toggleVisible = async (group: ServerGroup, visible: boolean) => {
    if (
      visible &&
      groupsRef.current.filter((g) => g.visible && g.id !== group.id).length >=
        GROUP_VISIBLE_LIMIT
    ) {
      setMessage(
        `표시 그룹은 최대 ${GROUP_VISIBLE_LIMIT}개예요. 다른 그룹 표시를 먼저 꺼 주세요.`,
      );
      return;
    }
    replaceGroup(group.id, { ...group, visible });
    try {
      await setServerGroupVisibility(group.id, visible);
      setMessage(
        visible
          ? `'${group.name}' 멤버를 무대에 표시해요.`
          : `'${group.name}' 표시를 껐어요.`,
      );
    } catch (e) {
      replaceGroup(group.id, group);
      setMessage(errorText(e));
    }
  };

  const rename = async (group: ServerGroup) => {
    const newName = renaming?.name.trim() ?? '';
    if (!newName || busyGroupId) return;
    const oldName = group.name;
    setBusyGroupId(group.id);
    setRenaming(null);
    replaceGroup(group.id, { ...group, name: newName });
    try {
      const renamed = await renameServerGroup(group.id, newName);
      if (renamed) {
        // 응답 그룹으로 교체하되 표시 상태·코드는 응답이 비면 기존 값을 지킨다.
        const current = groupsRef.current.find((g) => g.id === group.id);
        replaceGroup(group.id, {
          ...renamed,
          visible: current?.visible ?? renamed.visible,
          inviteCode: renamed.inviteCode ?? current?.inviteCode ?? null,
        });
      }
      setMessage('그룹 이름을 바꿨어요.');
    } catch (e) {
      const current = groupsRef.current.find((g) => g.id === group.id);
      if (current) replaceGroup(group.id, { ...current, name: oldName });
      setRenaming({ id: group.id, name: newName });
      setMessage(errorText(e, 'rename'));
    } finally {
      setBusyGroupId(null);
    }
  };

  const kickMember = async (group: ServerGroup, member: ServerGroupMember) => {
    const index = group.members.findIndex((m) => m.id === member.id);
    setConfirm(null);
    setBusyGroupId(group.id);
    replaceGroup(group.id, {
      ...group,
      members: group.members.filter((m) => m.id !== member.id),
      memberCount: Math.max(0, group.memberCount - 1),
    });
    try {
      await removeServerGroupMember(group.id, member.id);
      setMessage(`${member.name}님을 내보냈어요.`);
    } catch (e) {
      const current = groupsRef.current.find((g) => g.id === group.id);
      if (current && !current.members.some((m) => m.id === member.id)) {
        const members = [...current.members];
        members.splice(Math.max(0, index), 0, member);
        replaceGroup(group.id, {
          ...current,
          members,
          memberCount: current.memberCount + 1,
        });
      }
      setMessage(errorText(e));
    } finally {
      setBusyGroupId(null);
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
      setMessage(kind === 'delete' ? '그룹을 삭제했어요.' : '그룹에서 나왔어요.');
    } catch (e) {
      const list = [...groupsRef.current];
      list.splice(Math.max(0, index), 0, group);
      onGroupsChange(list);
      setMessage(errorText(e));
    } finally {
      setBusyGroupId(null);
    }
  };

  if (state === 'logged-out') {
    return (
      <div className="card-row">
        <span className="card-row-icon" aria-hidden="true"><LineIcon name="users" size={21} /></span>
        <div className="card-row-body">
          <p>
            로그인하면 실제 친구와 그룹을 만들어 무대에서 공 던지기·커지기·채팅·파일을
            주고받을 수 있어요. 그룹은 정원 {GROUP_CAPACITY}명이라 본인 외
            최대 4명까지 초대할 수 있고, 무대에 표시하는 그룹은 최대{' '}
            {GROUP_VISIBLE_LIMIT}개예요.
          </p>
          <GroupStartGuide loggedIn={false} />
          <p>로그인 없이도 주민 모임과 기록은 그대로 쓸 수 있어요.</p>
          <div className="row">
            <button type="button" className="primary-inline" onClick={onNeedLogin}>
              로그인
            </button>
            <button type="button" onClick={onNeedLogin}>
              회원가입
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="server-groups">
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 0 }}>
        <button
          type="button"
          className="icon-text-btn"
          disabled={state === 'loading'}
          onClick={onRefresh}
        >
          <LineIcon name="refresh" size={15} /> 새로고침
        </button>
      </div>
      <p className="note group-rules">
        그룹 정원 {GROUP_CAPACITY}명(본인 외 초대 최대 4명) · 무대 표시{' '}
        {visibleCount}/{GROUP_VISIBLE_LIMIT}개. 표시를 켠 그룹 멤버가 옆자리
        무대에 실제 캐릭터로 서요. 보낼 그룹을 고르면 파일 첨부와 내 캐릭터
        커졌다 작아지기가 그 그룹으로 전송돼요.
      </p>

      <div className="card-row">
        <div className="card-row-body">
          <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <LineIcon name="plus" size={15} /> 그룹 만들기
          </strong>
          <div className="row group-form-row">
            <input
              value={createName}
              maxLength={30}
              placeholder="예: 점심 옆자리"
              aria-label="새 그룹 이름"
              disabled={creating}
              onChange={(e) => setCreateName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) void create();
              }}
            />
            <button
              type="button"
              className="primary-inline"
              disabled={creating || joining || !createName.trim()}
              aria-busy={creating}
              onClick={() => void create()}
            >
              {creating ? '그룹 만드는 중…' : '그룹 만들기'}
            </button>
          </div>
          <strong
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              marginTop: 14,
            }}
          >
            <LineIcon name="key" size={15} /> 그룹코드로 가입하기
          </strong>
          <div className="row group-form-row">
            <input
              value={joinCode}
              maxLength={40}
              placeholder="예: ABCD-EFGH-JKLM"
              aria-label="그룹코드"
              autoCapitalize="characters"
              onChange={(e) => setJoinCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) void join();
              }}
            />
            <button
              type="button"
              disabled={creating || joining || !joinCode.trim()}
              onClick={() => void join()}
            >
              그룹코드로 가입
            </button>
          </div>
        </div>
      </div>

      {message && (
        <p className="note group-message" role="status">
          {message}
        </p>
      )}

      {state === 'error' && groups.length === 0 ? (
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
      ) : state === 'loading' && groups.length === 0 ? (
        <p className="note">그룹을 불러오는 중이에요…</p>
      ) : groups.length === 0 && !creating ? (
        <>
          <p className="note">아직 실제 친구 그룹이 없어요. 아래 순서로 시작해 보세요.</p>
          <GroupStartGuide loggedIn />
        </>
      ) : (
        <ul className="group-card-list">
          {groups.map((group) => {
            const isTemp = group.id.startsWith('temp-');
            const isOwner = group.role === 'owner';
            const busy = busyGroupId === group.id || isTemp;
            const memberCount = Math.max(group.memberCount || 0, group.members.length);
            const capacity = group.capacity || GROUP_CAPACITY;
            const slots = capacity - memberCount;
            const menuOpen = openMenuId === group.id;
            const closeMenu = () => setOpenMenuId(null);
            const sortedMembers = [...group.members].sort((x, y) =>
              x.id === myId ? -1 : y.id === myId ? 1 : 0,
            );
            return (
              <li key={group.id} className="group-card" aria-busy={isTemp}>
                <div className="group-card-head">
                  <div className="group-card-title">
                    <strong>
                      {group.name}{' '}
                      {isTemp ? (
                        <span className="member-tag">만드는 중…</span>
                      ) : isOwner ? (
                        <span className="member-tag">방장</span>
                      ) : null}
                    </strong>
                    <span>
                      {memberCount}/{capacity}명
                      {slots > 0 ? ` · ${slots}자리 남았어요` : ' · 정원이 찼어요'}
                    </span>
                  </div>
                  <div
                    className="group-menu-wrap"
                    style={{ position: 'relative', flex: 'none' }}
                  >
                    <button
                      type="button"
                      className="group-menu-btn group-code-copy"
                      aria-label={`${group.name} 그룹 메뉴`}
                      aria-haspopup="menu"
                      aria-expanded={menuOpen}
                      disabled={isTemp}
                      style={{ fontSize: '1.125rem', lineHeight: 1, padding: '4px 12px' }}
                      onClick={() => setOpenMenuId(menuOpen ? null : group.id)}
                    >
                      ⋯
                    </button>
                    {menuOpen && (
                      <div
                        className="group-menu group-card-actions"
                        role="menu"
                        aria-label={`${group.name} 액션`}
                        style={{
                          position: 'absolute',
                          right: 0,
                          top: 'calc(100% + 6px)',
                          zIndex: 30,
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'stretch',
                          gap: 4,
                          marginTop: 0,
                          minWidth: 190,
                          padding: 8,
                          background: 'var(--card-bg)',
                          border: '1px solid var(--card-border)',
                          borderRadius: 14,
                          boxShadow: 'var(--card-shadow)',
                        }}
                      >
                        {group.inviteCode && (
                          <button
                            type="button"
                            role="menuitem"
                            className="group-menu-item"
                            style={{ textAlign: 'left' }}
                            onClick={() => {
                              closeMenu();
                              void shareGroupCode(group);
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
                              style={{ textAlign: 'left' }}
                              onClick={() => {
                                closeMenu();
                                setRenaming({ id: group.id, name: group.name });
                              }}
                            >
                              이름 변경
                            </button>
                            {group.members
                              .filter((member) => member.id && member.id !== myId)
                              .map((member) => (
                                <button
                                  key={member.id}
                                  type="button"
                                  role="menuitem"
                                  className="group-menu-item danger-text"
                                  disabled={busy}
                                  style={{ textAlign: 'left' }}
                                  onClick={() => {
                                    closeMenu();
                                    setConfirm({ groupId: group.id, kind: 'kick', member });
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
                          style={{ textAlign: 'left' }}
                          onClick={() => {
                            closeMenu();
                            setConfirm({ groupId: group.id, kind: 'leave' });
                          }}
                        >
                          그룹 나가기
                        </button>
                        {isOwner && (
                          <button
                            type="button"
                            role="menuitem"
                            className="group-menu-item danger-text"
                            disabled={busy}
                            style={{ textAlign: 'left' }}
                            onClick={() => {
                              closeMenu();
                              setConfirm({ groupId: group.id, kind: 'delete' });
                            }}
                          >
                            그룹 삭제
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {sortedMembers.length > 0 ? (
                  <ul className="group-member-list" aria-label={`${group.name} 멤버`}>
                    {sortedMembers.map((m) => {
                      const isMe = Boolean(myId && m.id === myId);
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
                ) : (
                  <p className="note">멤버 정보를 불러오는 중이에요.</p>
                )}

                {isOwner && renaming?.id === group.id && (
                  <>
                    <div className="row group-form-row">
                      <input
                        value={renaming.name}
                        maxLength={30}
                        aria-label="그룹 이름"
                        autoFocus
                        onChange={(e) =>
                          setRenaming({ id: group.id, name: e.target.value })
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                            void rename(group);
                          }
                        }}
                      />
                    </div>
                    <div className="row">
                      <button
                        type="button"
                        disabled={busy || !renaming.name.trim()}
                        onClick={() => void rename(group)}
                      >
                        이름 저장
                      </button>
                      <button type="button" disabled={busy} onClick={() => setRenaming(null)}>
                        취소
                      </button>
                    </div>
                  </>
                )}

                <div className="group-code-row">
                  <span
                    className="group-code-label"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                  >
                    <LineIcon name="key" size={15} /> 그룹코드
                  </span>
                  {group.inviteCode ? (
                    <code
                      className="group-code"
                      aria-label="그룹코드 (일부 가림)"
                    >
                      {maskGroupCode(formatGroupCode(group.inviteCode))}
                    </code>
                  ) : (
                    <span className="group-code-unknown">
                      {isTemp ? '**-****-**' : '불러오는 중…'}
                    </span>
                  )}
                  <button
                    type="button"
                    className="group-code-copy"
                    disabled={!group.inviteCode}
                    aria-label={`${group.name} 그룹코드 복사`}
                    onClick={() => void copyGroupCode(group)}
                  >
                    복사
                  </button>
                </div>

                <div
                  className="row group-card-actions"
                  style={{ justifyContent: 'space-between' }}
                >
                  <label className="check toggle-row group-visible-toggle" style={{ marginLeft: 0 }}>
                    <span className="toggle-text">화면에 표시</span>
                    <input
                      type="checkbox"
                      className="switch"
                      checked={group.visible}
                      disabled={busy}
                      aria-label={`${group.name} 화면 표시`}
                      onChange={(e) => void toggleVisible(group, e.target.checked)}
                    />
                  </label>
                  {!isTemp && (
                    <button
                      type="button"
                      className="danger-text"
                      disabled={busy}
                      onClick={() => setConfirm({ groupId: group.id, kind: 'leave' })}
                    >
                      나가기
                    </button>
                  )}
                </div>

                <div className="row group-card-actions">
                  {selectedId === group.id ? (
                    <span className="selected-chip">보낼 그룹으로 선택됨</span>
                  ) : (
                    <button type="button" disabled={busy} onClick={() => onSelect(group.id)}>
                      이 그룹으로 보내기
                    </button>
                  )}
                </div>

                {confirm?.groupId === group.id && (
                  <div className="group-confirm" role="alertdialog" aria-label="확인">
                    <p>
                      {confirm.kind === 'delete'
                        ? `'${group.name}' 그룹을 삭제할까요? 멤버 전원이 그룹에서 빠져요. 되돌릴 수 없어요.`
                        : confirm.kind === 'kick'
                          ? `${confirm.member?.name}님을 '${group.name}' 그룹에서 내보낼까요?`
                          : isOwner
                            ? memberCount > 1
                              ? `'${group.name}' 그룹에서 나갈까요? 가장 오래된 멤버가 새 방장이 돼요.`
                              : `'${group.name}' 그룹에서 나가면 혼자라 그룹이 삭제돼요. 나갈까요?`
                            : `'${group.name}' 그룹에서 나갈까요?`}
                    </p>
                    <div className="row">
                      <button
                        type="button"
                        className={
                          confirm.kind === 'leave' ? 'primary-inline' : 'danger-text'
                        }
                        onClick={() => {
                          if (confirm.kind === 'kick' && confirm.member) {
                            void kickMember(group, confirm.member);
                          } else if (confirm.kind !== 'kick') {
                            void removeGroup(group, confirm.kind);
                          }
                        }}
                      >
                        {confirm.kind === 'delete'
                          ? '정말 삭제'
                          : confirm.kind === 'kick'
                            ? '내보내기'
                            : '나가기'}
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
    </div>
  );
}
