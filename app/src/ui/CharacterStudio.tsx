// 캐릭터 탭: 공유판(좋아요·즐겨찾기·신고) / 랭킹(좋아요순 1~10위) /
// 내 캐릭터(적용 중·즐겨찾기·내 복사본·내 등록 상태) / 만들기(도트 에디터).
// 개인 사용(만들기·내 복사본 저장·적용)은 심사 없이 바로 되고, 공유판
// 등록만 심사 대기를 거쳐 승인 뒤 공개된다. 비로그인이면 만들기는 이
// 기기에 저장·적용되고, 공유판은 로그인 안내를 보여준다.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Character } from './Character';
import { DotEditor, type EditorOrigin } from './DotEditor';
import { LineIcon } from './LineIcon';
import {
  api,
  errorMessage,
  type AuthUser,
} from '../application/api';
import {
  SHARED_STATUS_LABEL,
  cellsFromCharacter,
  emptyCells,
  normalizeAppliedCustomCharacter,
  type AppliedCustomCharacter,
  type CustomCharacterData,
  type EditorCell,
  type LocalCustomCharacter,
  type MyCustomCharacter,
  type SharedCharacter,
} from '../domain/customCharacter';
import {
  deleteLocalCopy,
  loadEditorDraft,
  loadLocalCopies,
  saveEditorDraft,
  saveLocalCopy,
} from './customCharacterLocal';

export type CharacterStudioTab = 'share' | 'ranking' | 'mine' | 'editor';

export interface CharacterStudioProps {
  initialTab?: CharacterStudioTab;
  loggedIn: boolean;
  authUser: AuthUser | null;
  appliedCustom: AppliedCustomCharacter | null;
  /** 적용 상태 변경을 App에 알린다(로컬/서버 저장 동기화는 App 담당). */
  onAppliedChange: (applied: AppliedCustomCharacter | null) => void;
  onOpenAccount: () => void;
  onNotice: (msg: string) => void;
  /** 지금 프리셋 이름(적용 중 카드 안내용). */
  presetLabel: string;
}

interface EditorSession {
  key: string;
  name: string;
  size: 14 | 28 | 56;
  cells: EditorCell[];
  origin: EditorOrigin;
}

const REPORT_REASONS = [
  '성적·부적절한 표현',
  '혐오·차별 표현',
  '잔혹·폭력 표현',
  '욕설·사칭·광고',
  '기타',
];

function dataOf(c: CustomCharacterData): CustomCharacterData {
  return { name: c.name, size: c.size, palette: c.palette, pixels: c.pixels };
}

export function CharacterStudio(props: CharacterStudioProps) {
  const [tab, setTab] = useState<CharacterStudioTab>(props.initialTab ?? 'share');
  const [sort, setSort] = useState<'latest' | 'likes'>('latest');
  const [shared, setShared] = useState<SharedCharacter[]>([]);
  const [ranking, setRanking] = useState<SharedCharacter[]>([]);
  const [sharedTotal, setSharedTotal] = useState(0);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [sharedLoading, setSharedLoading] = useState(false);
  const [sharedError, setSharedError] = useState<string | null>(null);
  const [favorites, setFavorites] = useState<SharedCharacter[]>([]);
  const [copies, setCopies] = useState<MyCustomCharacter[]>([]);
  const [myShared, setMyShared] = useState<SharedCharacter[]>([]);
  const [localCopies, setLocalCopies] = useState<LocalCustomCharacter[]>(() =>
    loadLocalCopies(),
  );
  const [mineLoading, setMineLoading] = useState(false);
  const [mineError, setMineError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<SharedCharacter | null>(null);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reportDetail, setReportDetail] = useState('');
  const sessionSeq = useRef(0);
  const [editor, setEditor] = useState<EditorSession>(() => {
    const draft = loadEditorDraft();
    if (draft) {
      const kind = (['new', 'mine', 'local', 'shared-copy', 'my-shared'].includes(
        draft.originKind ?? '',
      )
        ? draft.originKind
        : 'new') as EditorOrigin['kind'];
      return {
        key: 'draft',
        name: draft.name,
        size: draft.size,
        cells: draft.cells,
        origin: {
          kind,
          id: draft.originId ?? null,
          sourceSharedCharacterId: draft.sourceSharedCharacterId ?? null,
          canShare: kind !== 'shared-copy',
          note: '작업 중이던 그림을 이어서 열었어요.',
        },
      };
    }
    return {
      key: 'new-0',
      name: '',
      size: 28,
      cells: emptyCells(28),
      origin: { kind: 'new', canShare: true },
    };
  });

  const { loggedIn, onAppliedChange, onNotice } = props;
  const applied = props.appliedCustom;

  const openEditor = useCallback(
    (session: Omit<EditorSession, 'key'>) => {
      sessionSeq.current += 1;
      setEditor({ ...session, key: `session-${sessionSeq.current}` });
      setTab('editor');
    },
    [],
  );

  const loadShared = useCallback(
    async (nextSort: 'latest' | 'likes', offset = 0) => {
      if (!loggedIn) return;
      setSharedLoading(true);
      setSharedError(null);
      try {
        const r = await api.sharedCharacters(nextSort, offset);
        setRanking(r.ranking ?? []);
        setSharedTotal(r.total ?? 0);
        setNextOffset(r.nextOffset ?? null);
        setShared((prev) =>
          offset === 0 ? (r.characters ?? []) : [...prev, ...(r.characters ?? [])],
        );
      } catch (e) {
        setSharedError(errorMessage(e));
      } finally {
        setSharedLoading(false);
      }
    },
    [loggedIn],
  );

  const loadMine = useCallback(async () => {
    setLocalCopies(loadLocalCopies());
    if (!loggedIn) return;
    setMineLoading(true);
    setMineError(null);
    try {
      const [fav, mine, registered] = await Promise.all([
        api.favoriteCharacters(),
        api.myCustomCharacters(),
        api.mySharedCharacters(),
      ]);
      setFavorites(fav.characters ?? []);
      setCopies(mine.characters ?? []);
      setMyShared(registered.characters ?? []);
    } catch (e) {
      setMineError(errorMessage(e));
    } finally {
      setMineLoading(false);
    }
  }, [loggedIn]);

  /* 진입 시 서버 적용 상태를 맞춘다(숨김/삭제된 공유 캐릭터는 프리셋 폴백). */
  useEffect(() => {
    if (!loggedIn) return;
    let cancelled = false;
    api
      .me()
      .then((r) => {
        if (cancelled) return;
        const serverApplied = normalizeAppliedCustomCharacter(r.user?.customCharacter);
        if (serverApplied && applied?.source !== 'local') {
          // 이 기기에만 적용한 캐릭터가 있으면 그 선택을 존중한다.
          onAppliedChange(serverApplied);
        } else if (!serverApplied && applied && applied.source !== 'local') {
          onAppliedChange(null);
          onNotice('적용 중이던 캐릭터가 숨김·삭제돼 프리셋으로 돌아왔어요.');
        }
      })
      .catch(() => {
        /* 오프라인이면 현재 적용 상태를 유지한다 */
      });
    return () => {
      cancelled = true;
    };
    // 진입 1회만 맞춘다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loggedIn]);

  useEffect(() => {
    if (tab === 'share' || tab === 'ranking') void loadShared(sort);
    if (tab === 'mine') void loadMine();
    // sort 변경은 아래 핸들러가 직접 불러온다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, loggedIn]);

  function changeSort(next: 'latest' | 'likes') {
    setSort(next);
    void loadShared(next);
  }

  /** 목록·랭킹·즐겨찾기에 같은 캐릭터가 있으면 함께 갱신한다. */
  function patchShared(id: string, patch: Partial<SharedCharacter>) {
    const apply = (list: SharedCharacter[]) =>
      list.map((c) => (c.id === id ? { ...c, ...patch } : c));
    setShared(apply);
    setRanking(apply);
    setFavorites(apply);
    setMyShared(apply);
  }

  async function runBusy(id: string, fn: () => Promise<void>) {
    setBusyId(id);
    try {
      await fn();
    } catch (e) {
      onNotice(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  }

  function requireLogin(action: string): boolean {
    if (loggedIn) return true;
    onNotice(`${action}은 로그인해야 해요. 만들기는 로그인 없이도 바로 할 수 있어요.`);
    return false;
  }

  async function applyShared(c: SharedCharacter) {
    if (!requireLogin('공유 캐릭터 적용')) return;
    await runBusy(`apply:${c.id}`, async () => {
      await api.applyCustomCharacter('shared', c.id);
      onAppliedChange({ ...dataOf(c), source: 'shared', id: c.id });
      onNotice(`“${c.name}” 캐릭터를 적용했어요. 무대에서 만나요.`);
    });
  }

  async function applyCopy(c: MyCustomCharacter) {
    await runBusy(`apply:${c.id}`, async () => {
      await api.applyCustomCharacter('mine', c.id);
      onAppliedChange({ ...dataOf(c), source: 'mine', id: c.id });
      setCopies((prev) => prev.map((x) => ({ ...x, applied: x.id === c.id })));
      onNotice(`“${c.name}” 캐릭터를 적용했어요.`);
    });
  }

  function applyLocal(c: LocalCustomCharacter) {
    onAppliedChange({ ...dataOf(c), source: 'local', id: c.id });
    onNotice(
      loggedIn
        ? `“${c.name}”을 이 기기에 적용했어요. 그룹 친구에게 보이려면 서버에 저장해 주세요.`
        : `“${c.name}” 캐릭터를 적용했어요.`,
    );
  }

  async function clearApplied() {
    await runBusy('clear-applied', async () => {
      if (applied && applied.source !== 'local' && loggedIn) {
        await api.clearCustomCharacter();
      }
      onAppliedChange(null);
      setCopies((prev) => prev.map((x) => ({ ...x, applied: false })));
      onNotice(`프리셋 캐릭터(${props.presetLabel})로 돌아왔어요.`);
    });
  }

  async function toggleLike(c: SharedCharacter) {
    if (!requireLogin('좋아요')) return;
    const nextLiked = !c.liked;
    patchShared(c.id, {
      liked: nextLiked,
      likeCount: Math.max(0, c.likeCount + (nextLiked ? 1 : -1)),
    });
    try {
      const r = await api.likeSharedCharacter(c.id);
      patchShared(c.id, { liked: r.liked, likeCount: r.likeCount });
    } catch (e) {
      patchShared(c.id, { liked: c.liked, likeCount: c.likeCount });
      onNotice(errorMessage(e));
    }
  }

  async function toggleFavorite(c: SharedCharacter) {
    if (!requireLogin('즐겨찾기')) return;
    const nextFavorited = !c.favorited;
    patchShared(c.id, {
      favorited: nextFavorited,
      favoriteCount: Math.max(0, c.favoriteCount + (nextFavorited ? 1 : -1)),
    });
    if (!nextFavorited) {
      setFavorites((prev) => prev.filter((x) => x.id !== c.id));
    }
    try {
      const r = await api.favoriteSharedCharacter(c.id);
      patchShared(c.id, { favorited: r.favorited, favoriteCount: r.favoriteCount });
      if (r.favorited) {
        setFavorites((prev) =>
          prev.some((x) => x.id === c.id) ? prev : [{ ...c, favorited: true }, ...prev],
        );
      }
      onNotice(r.favorited ? '즐겨찾기에 넣었어요. 내 캐릭터 탭에서 볼 수 있어요.' : '즐겨찾기를 풀었어요.');
    } catch (e) {
      patchShared(c.id, { favorited: c.favorited, favoriteCount: c.favoriteCount });
      onNotice(errorMessage(e));
    }
  }

  async function submitReport() {
    if (!reportTarget) return;
    const target = reportTarget;
    const detail = reportDetail.replace(/[<>\u0000-\u001f\u007f]/g, '').trim();
    const reason = detail
      ? `${reportReason} — ${detail}`.slice(0, 200)
      : reportReason;
    await runBusy(`report:${target.id}`, async () => {
      const r = await api.reportSharedCharacter(target.id, reason);
      setReportTarget(null);
      setReportDetail('');
      if (r.alreadyReported) {
        onNotice('이미 신고한 캐릭터예요. 관리자 확인을 기다려 주세요.');
      } else if (r.hidden) {
        setShared((prev) => prev.filter((x) => x.id !== target.id));
        setRanking((prev) => prev.filter((x) => x.id !== target.id));
        onNotice('신고가 접수됐고, 누적으로 캐릭터가 숨김 처리됐어요.');
      } else {
        onNotice('신고가 접수됐어요. 관리자가 확인해요.');
      }
    });
  }

  /* ── 에디터 저장/공유 ── */
  async function handleEditorSave(data: CustomCharacterData, apply: boolean) {
    const origin = editor.origin;
    if (origin.kind === 'mine' && origin.id && loggedIn) {
      const r = await api.updateMyCustomCharacter(origin.id, data);
      if (apply) {
        await api.applyCustomCharacter('mine', origin.id);
        onAppliedChange({ ...dataOf(r.character), source: 'mine', id: origin.id });
      } else if (applied?.source === 'mine' && applied.id === origin.id) {
        onAppliedChange({ ...dataOf(r.character), source: 'mine', id: origin.id });
      }
      onNotice(apply ? `“${data.name}” 수정본을 적용했어요.` : `“${data.name}” 수정본을 저장했어요.`);
      void loadMine();
      return;
    }
    if (!loggedIn || origin.kind === 'local') {
      const saved = saveLocalCopy(data, origin.kind === 'local' ? origin.id : null);
      setLocalCopies(loadLocalCopies());
      if (apply) {
        onAppliedChange({ ...dataOf(saved), source: 'local', id: saved.id });
      } else if (applied?.source === 'local' && applied.id === saved.id) {
        onAppliedChange({ ...dataOf(saved), source: 'local', id: saved.id });
      }
      setEditor((prev) => ({
        ...prev,
        origin: { ...prev.origin, kind: 'local', id: saved.id },
      }));
      onNotice(
        apply
          ? `“${data.name}”을 이 기기에 저장하고 적용했어요.`
          : `“${data.name}”을 이 기기에 저장했어요.`,
      );
      return;
    }
    // new / shared-copy / my-shared → 내 복사본으로 저장(심사 없음)
    const r = await api.createMyCustomCharacter(data, {
      sourceSharedCharacterId: origin.sourceSharedCharacterId ?? null,
      apply,
    });
    if (apply) {
      onAppliedChange({ ...dataOf(r.character), source: 'mine', id: r.character.id });
    }
    setEditor((prev) => ({
      ...prev,
      origin: { ...prev.origin, kind: 'mine', id: r.character.id },
    }));
    onNotice(
      apply
        ? `“${data.name}”을 내 복사본으로 저장하고 적용했어요.`
        : `“${data.name}”을 내 복사본으로 저장했어요.`,
    );
    void loadMine();
  }

  async function handleEditorShare(data: CustomCharacterData) {
    if (!loggedIn) {
      throw new Error('공유판 등록은 로그인해야 해요. 아래 로그인 버튼으로 먼저 로그인해 주세요.');
    }
    const r = await api.createSharedCharacter(data);
    const status = r.character.status ?? 'pending_review';
    onNotice(
      r.duplicate
        ? `이미 등록한 그림이에요. 지금 상태는 “${SHARED_STATUS_LABEL[status]}”예요.`
        : '심사 대기로 등록했어요. 통과 전에는 다른 사람에게 보이지 않아요.',
    );
    await loadMine();
    setTab('mine');
  }

  async function shareExisting(data: CustomCharacterData, busyKey: string) {
    if (!requireLogin('공유판 등록')) return;
    await runBusy(busyKey, async () => {
      const r = await api.createSharedCharacter(data);
      const status = r.character.status ?? 'pending_review';
      onNotice(
        r.duplicate
          ? `이미 등록한 그림이에요. 지금 상태는 “${SHARED_STATUS_LABEL[status]}”예요.`
          : `“${data.name}”을 심사 대기로 등록했어요. 통과 전에는 비노출이에요.`,
      );
      await loadMine();
    });
  }

  function editSharedCopy(c: SharedCharacter) {
    openEditor({
      name: c.name,
      size: c.size,
      cells: cellsFromCharacter(c),
      origin: {
        kind: 'shared-copy',
        id: c.id,
        sourceSharedCharacterId: c.id,
        canShare: false,
        note: `“${c.name}”을 고쳐서 내 복사본으로 저장해요. 원본과 다른 사람에게는 영향이 없어요.`,
      },
    });
  }

  function editMyShared(c: SharedCharacter) {
    openEditor({
      name: c.name,
      size: c.size,
      cells: cellsFromCharacter(c),
      origin: {
        kind: 'my-shared',
        id: c.id,
        sourceSharedCharacterId: c.id,
        canShare: true,
        note: '고친 그림은 내 복사본으로 저장·적용하거나, 공유판에 다시 등록해 심사를 받을 수 있어요.',
      },
    });
  }

  const isAppliedShared = (id: string) => applied?.source === 'shared' && applied.id === id;
  const isAppliedMine = (id: string) => applied?.source === 'mine' && applied.id === id;
  const isAppliedLocal = (id: string) => applied?.source === 'local' && applied.id === id;

  function sharedCardActions(c: SharedCharacter) {
    return (
      <div className="studio-card-actions">
        <button
          type="button"
          className={`studio-action-btn${c.liked ? ' picked' : ''}`}
          aria-pressed={c.liked}
          aria-label={`${c.name} 좋아요 ${c.likeCount}개`}
          onClick={() => void toggleLike(c)}
        >
          <LineIcon name="heart" size={17} /> {c.likeCount}
        </button>
        <button
          type="button"
          className={`studio-action-btn${c.favorited ? ' picked' : ''}`}
          aria-pressed={c.favorited}
          aria-label={`${c.name} 즐겨찾기`}
          onClick={() => void toggleFavorite(c)}
        >
          <LineIcon name="star" size={17} /> {c.favoriteCount}
        </button>
        <button
          type="button"
          className="studio-action-btn primary-action"
          disabled={busyId === `apply:${c.id}` || isAppliedShared(c.id)}
          onClick={() => void applyShared(c)}
        >
          {isAppliedShared(c.id) ? '적용 중' : '적용'}
        </button>
        <button
          type="button"
          className="studio-action-btn"
          aria-label={`${c.name} 수정해서 내 복사본으로 저장`}
          onClick={() => editSharedCopy(c)}
        >
          <LineIcon name="pencil" size={16} /> 수정
        </button>
        {!c.mine && (
          <button
            type="button"
            className="studio-action-btn"
            aria-label={`${c.name} 신고`}
            onClick={() => {
              setReportTarget(c);
              setReportReason(REPORT_REASONS[0]);
              setReportDetail('');
            }}
          >
            <LineIcon name="flag" size={16} /> 신고
          </button>
        )}
      </div>
    );
  }

  /** rankOverride: 랭킹 탭에서 순위를 직접 지정할 때(포디엄 1·2·3위).
   *  없으면 목록 배지용 c.rank(1·2·3위만)를 쓴다. */
  function sharedCard(c: SharedCharacter, rankOverride?: number) {
    const rank = rankOverride ?? c.rank;
    const podium = rankOverride != null && rankOverride <= 3;
    return (
      <article
        key={c.id}
        className={`card studio-card${podium ? ` podium podium-${rankOverride}` : ''}`}
      >
        <div className="studio-card-preview">
          <Character
            bare
            label={c.name}
            size={rankOverride === 1 ? 112 : 84}
            custom={dataOf(c)}
            swirl={false}
          />
          {rank != null && (
            <span className={`studio-rank-badge rank-${rank}`}>
              <LineIcon name="trophy" size={13} /> {rank}위
            </span>
          )}
          {c.mine && <span className="studio-mine-badge">내 캐릭터</span>}
          {isAppliedShared(c.id) && <span className="studio-applied-badge">적용 중</span>}
        </div>
        <strong className="studio-card-name">{c.name}</strong>
        <span className="hint">
          {c.author.name} · {c.size}×{c.size}
        </span>
        {rankOverride != null && (
          <span className="hint studio-ranking-counts">
            <span>좋아요 {c.likeCount} ·</span>
            <span>공유 {c.shareCount ?? 0}</span>
          </span>
        )}
        {sharedCardActions(c)}
      </article>
    );
  }

  /** 랭킹 4~10위 한 줄: 순위 배지·미리보기·이름/작성자/좋아요·공유 수 + 기존 액션. */
  function rankingRow(c: SharedCharacter, rank: number) {
    return (
      <article key={c.id} className="card studio-ranking-row">
        <div className="studio-ranking-head">
          <span className={`studio-ranking-rank rank-${rank}`}>
            <LineIcon name="trophy" size={13} /> {rank}위
          </span>
          <span className="studio-ranking-preview">
            <Character bare label={c.name} size={56} custom={dataOf(c)} swirl={false} />
          </span>
          <span className="studio-ranking-main">
            <strong className="studio-card-name">{c.name}</strong>
            <span className="hint block">
              {c.author.name} · {c.size}×{c.size}
            </span>
            <span className="hint block studio-ranking-likes">
              좋아요 {c.likeCount} · 공유 {c.shareCount ?? 0}
            </span>
            {(c.mine || isAppliedShared(c.id)) && (
              <span className="studio-ranking-tags">
                {c.mine && <span className="studio-ranking-tag">내 캐릭터</span>}
                {isAppliedShared(c.id) && (
                  <span className="studio-ranking-tag applied">적용 중</span>
                )}
              </span>
            )}
          </span>
        </div>
        {sharedCardActions(c)}
      </article>
    );
  }

  return (
    <section className="screen studio-screen">
      <h1 className="settings-title">캐릭터</h1>
      <p className="settings-desc">
        직접 도트를 찍어 내 캐릭터로 쓰거나, 공유판·랭킹에서 마음에 드는 캐릭터를 골라요.
      </p>

      <div className="segmented studio-tabs" role="tablist" aria-label="캐릭터 화면">
        {(
          [
            ['share', '공유판'],
            ['ranking', '랭킹'],
            ['mine', '내 캐릭터'],
            ['editor', '만들기'],
          ] as [CharacterStudioTab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`segment${tab === id ? ' picked' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {!loggedIn && tab !== 'editor' && (
        <div className="card studio-login-card">
          <p>
            공유판·랭킹 보기와 좋아요·즐겨찾기·등록은 로그인해야 해요. 만들기는 로그인
            없이도 바로 할 수 있고, 이 기기에 저장·적용돼요.
          </p>
          <div className="sub-row">
            <button type="button" className="primary" onClick={props.onOpenAccount}>
              로그인하기
            </button>
            <button type="button" className="sub-btn" onClick={() => setTab('editor')}>
              먼저 만들어 보기
            </button>
          </div>
        </div>
      )}

      {tab === 'share' && loggedIn && (
        <>
          <div className="studio-share-head">
            <div className="segmented" role="radiogroup" aria-label="공유판 정렬">
              {(
                [
                  ['latest', '최신순'],
                  ['likes', '좋아요순'],
                ] as ['latest' | 'likes', string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={sort === id}
                  className={`segment${sort === id ? ' picked' : ''}`}
                  onClick={() => changeSort(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="text-btn"
              disabled={sharedLoading}
              onClick={() => void loadShared(sort)}
            >
              <LineIcon name="refresh" size={15} /> 새로고침
            </button>
          </div>
          <p className="hint block">
            심사를 통과해 공개된 캐릭터만 보여요. 좋아요가 많은 캐릭터는 랭킹 탭에서
            1위부터 10위까지 볼 수 있어요.
          </p>

          {sharedError && (
            <div className="card studio-empty">
              <p>{sharedError}</p>
              <button type="button" className="sub-btn wide" onClick={() => void loadShared(sort)}>
                다시 불러오기
              </button>
            </div>
          )}

          <h2 className="settings-subhead">
            {sort === 'likes' ? '좋아요순' : '최신순'} · {sharedTotal}개
          </h2>
          {sharedLoading && shared.length === 0 ? (
            <p className="hint block">불러오는 중이에요…</p>
          ) : shared.length === 0 && !sharedError ? (
            <div className="card studio-empty">
              <p>아직 공개된 캐릭터가 없어요. 첫 캐릭터를 만들어 공유판에 올려 보세요.</p>
              <button type="button" className="primary wide" onClick={() => setTab('editor')}>
                캐릭터 만들기
              </button>
            </div>
          ) : (
            <div className="studio-grid">{shared.map((c) => sharedCard(c))}</div>
          )}
          {nextOffset !== null && (
            <button
              type="button"
              className="sub-btn wide"
              disabled={sharedLoading}
              onClick={() => void loadShared(sort, nextOffset)}
            >
              {sharedLoading ? '불러오는 중…' : '더 보기'}
            </button>
          )}
        </>
      )}

      {tab === 'ranking' && loggedIn && (
        <>
          <div className="studio-share-head">
            <h2 className="settings-subhead studio-ranking-title">
              <LineIcon name="trophy" size={18} /> 좋아요 랭킹
            </h2>
            <button
              type="button"
              className="text-btn"
              disabled={sharedLoading}
              onClick={() => void loadShared(sort)}
            >
              <LineIcon name="refresh" size={15} /> 새로고침
            </button>
          </div>
          <p className="hint block">
            심사를 통과해 공개된 캐릭터 중 좋아요가 많은 순서로 1위부터 10위까지
            보여줘요. 좋아요가 같으면 공유 수가 많은 순, 그것도 같으면 먼저 기록에
            도달한 순이에요.
          </p>

          {sharedError && (
            <div className="card studio-empty">
              <p>{sharedError}</p>
              <button type="button" className="sub-btn wide" onClick={() => void loadShared(sort)}>
                다시 불러오기
              </button>
            </div>
          )}

          {sharedLoading && ranking.length === 0 ? (
            <p className="hint block">불러오는 중이에요…</p>
          ) : ranking.length === 0 && !sharedError ? (
            <div className="card studio-empty">
              <p>
                아직 공개된 캐릭터가 없어서 랭킹이 비어 있어요. 첫 캐릭터를 만들어
                공유판에 올려 보세요.
              </p>
              <button type="button" className="primary wide" onClick={() => setTab('editor')}>
                캐릭터 만들기
              </button>
            </div>
          ) : (
            <>
              <div className="studio-podium">
                {ranking[1] && sharedCard(ranking[1], 2)}
                {ranking[0] && sharedCard(ranking[0], 1)}
                {ranking[2] && sharedCard(ranking[2], 3)}
              </div>
              {ranking.length > 3 && (
                <div className="studio-ranking-list">
                  {ranking.slice(3, 10).map((c, i) => rankingRow(c, i + 4))}
                </div>
              )}
            </>
          )}
        </>
      )}

      {tab === 'mine' && (
        <>
          <div className="card studio-applied-card">
            {applied ? (
              <>
                <Character bare label={applied.name} size={84} custom={dataOf(applied)} swirl />
                <span className="studio-applied-text">
                  <span className="cell-label">지금 적용 중</span>
                  <strong>{applied.name}</strong>
                  <span className="hint block">
                    {applied.source === 'shared'
                      ? '공유판 캐릭터'
                      : applied.source === 'mine'
                        ? '내 복사본 · 그룹 친구에게도 보여요'
                        : '이 기기에만 적용됨'}
                  </span>
                </span>
                <button
                  type="button"
                  className="sub-btn studio-applied-btn"
                  disabled={busyId === 'clear-applied'}
                  onClick={() => void clearApplied()}
                >
                  프리셋으로 돌아가기
                </button>
              </>
            ) : (
              <>
                <span className="studio-applied-text">
                  <span className="cell-label">지금 적용 중</span>
                  <strong>프리셋 · {props.presetLabel}</strong>
                  <span className="hint block">
                    직접 만든 캐릭터를 적용하면 무대·그룹·페이스메이커까지 함께 바뀌어요.
                  </span>
                </span>
                <button
                  type="button"
                  className="primary studio-applied-btn"
                  onClick={() => setTab('editor')}
                >
                  만들기
                </button>
              </>
            )}
          </div>

          {mineError && (
            <div className="card studio-empty">
              <p>{mineError}</p>
              <button type="button" className="sub-btn wide" onClick={() => void loadMine()}>
                다시 불러오기
              </button>
            </div>
          )}
          {mineLoading && <p className="hint block">불러오는 중이에요…</p>}

          {loggedIn && (
            <>
              <h2 className="settings-subhead">
                <LineIcon name="star" size={17} /> 즐겨찾기
              </h2>
              {favorites.length === 0 ? (
                <p className="hint block">
                  아직 즐겨찾기가 없어요. 공유판에서 별을 눌러 모아 보세요.
                </p>
              ) : (
                <div className="studio-grid">{favorites.map((c) => sharedCard(c))}</div>
              )}
            </>
          )}

          <h2 className="settings-subhead">내 복사본</h2>
          <p className="hint block">
            내가 만든 캐릭터와, 즐겨찾기·공유 캐릭터를 고친 수정본이에요. 수정본은 원본에
            영향을 주지 않아요.
          </p>
          {copies.length === 0 && localCopies.length === 0 ? (
            <div className="card studio-empty">
              <p>아직 내 복사본이 없어요.</p>
              <button type="button" className="primary wide" onClick={() => setTab('editor')}>
                캐릭터 만들기
              </button>
            </div>
          ) : (
            <div className="studio-grid">
              {copies.map((c) => (
                <article key={c.id} className="card studio-card">
                  <div className="studio-card-preview">
                    <Character bare label={c.name} size={84} custom={dataOf(c)} swirl={false} />
                    {isAppliedMine(c.id) && (
                      <span className="studio-applied-badge">적용 중</span>
                    )}
                  </div>
                  <strong className="studio-card-name">{c.name}</strong>
                  <span className="hint">
                    {c.size}×{c.size}
                    {c.sourceSharedCharacterId ? ' · 공유 캐릭터 수정본' : ' · 내가 만든 캐릭터'}
                  </span>
                  <div className="studio-card-actions">
                    <button
                      type="button"
                      className="studio-action-btn primary-action"
                      disabled={busyId === `apply:${c.id}` || isAppliedMine(c.id)}
                      onClick={() => void applyCopy(c)}
                    >
                      {isAppliedMine(c.id) ? '적용 중' : '적용'}
                    </button>
                    <button
                      type="button"
                      className="studio-action-btn"
                      onClick={() =>
                        openEditor({
                          name: c.name,
                          size: c.size,
                          cells: cellsFromCharacter(c),
                          origin: {
                            kind: 'mine',
                            id: c.id,
                            sourceSharedCharacterId: c.sourceSharedCharacterId,
                            canShare: !c.sourceSharedCharacterId,
                            note: isAppliedMine(c.id)
                              ? '적용 중인 캐릭터예요. 수정하면 무대에도 바로 반영돼요.'
                              : undefined,
                          },
                        })
                      }
                    >
                      <LineIcon name="pencil" size={16} /> 수정
                    </button>
                    {!c.sourceSharedCharacterId && (
                      <button
                        type="button"
                        className="studio-action-btn"
                        disabled={busyId === `share:${c.id}`}
                        onClick={() => void shareExisting(dataOf(c), `share:${c.id}`)}
                      >
                        <LineIcon name="share" size={16} /> 공유 등록
                      </button>
                    )}
                    <button
                      type="button"
                      className="studio-action-btn danger-action"
                      disabled={busyId === `delete:${c.id}`}
                      onClick={() => {
                        if (!window.confirm(`“${c.name}” 복사본을 지울까요?`)) return;
                        void runBusy(`delete:${c.id}`, async () => {
                          await api.deleteMyCustomCharacter(c.id);
                          setCopies((prev) => prev.filter((x) => x.id !== c.id));
                          if (isAppliedMine(c.id)) onAppliedChange(null);
                          onNotice('복사본을 지웠어요.');
                        });
                      }}
                    >
                      <LineIcon name="trash" size={16} /> 삭제
                    </button>
                  </div>
                </article>
              ))}
              {localCopies.map((c) => (
                <article key={c.id} className="card studio-card">
                  <div className="studio-card-preview">
                    <Character bare label={c.name} size={84} custom={dataOf(c)} swirl={false} />
                    <span className="studio-mine-badge">이 기기에만</span>
                    {isAppliedLocal(c.id) && (
                      <span className="studio-applied-badge">적용 중</span>
                    )}
                  </div>
                  <strong className="studio-card-name">{c.name}</strong>
                  <span className="hint">{c.size}×{c.size} · 로그인하면 서버로 옮길 수 있어요</span>
                  <div className="studio-card-actions">
                    <button
                      type="button"
                      className="studio-action-btn primary-action"
                      disabled={isAppliedLocal(c.id)}
                      onClick={() => applyLocal(c)}
                    >
                      {isAppliedLocal(c.id) ? '적용 중' : '적용'}
                    </button>
                    <button
                      type="button"
                      className="studio-action-btn"
                      onClick={() =>
                        openEditor({
                          name: c.name,
                          size: c.size,
                          cells: cellsFromCharacter(c),
                          origin: { kind: 'local', id: c.id, canShare: true },
                        })
                      }
                    >
                      <LineIcon name="pencil" size={16} /> 수정
                    </button>
                    {loggedIn && (
                      <button
                        type="button"
                        className="studio-action-btn"
                        disabled={busyId === `upload:${c.id}`}
                        onClick={() =>
                          void runBusy(`upload:${c.id}`, async () => {
                            const r = await api.createMyCustomCharacter(dataOf(c), {
                              apply: isAppliedLocal(c.id),
                            });
                            deleteLocalCopy(c.id);
                            setLocalCopies(loadLocalCopies());
                            if (isAppliedLocal(c.id)) {
                              onAppliedChange({
                                ...dataOf(r.character),
                                source: 'mine',
                                id: r.character.id,
                              });
                            }
                            onNotice('서버에 저장했어요. 이제 그룹 친구에게도 보여요.');
                            await loadMine();
                          })
                        }
                      >
                        서버에 저장
                      </button>
                    )}
                    <button
                      type="button"
                      className="studio-action-btn danger-action"
                      onClick={() => {
                        if (!window.confirm(`“${c.name}”을 이 기기에서 지울까요?`)) return;
                        setLocalCopies(deleteLocalCopy(c.id));
                        if (isAppliedLocal(c.id)) onAppliedChange(null);
                        onNotice('지웠어요.');
                      }}
                    >
                      <LineIcon name="trash" size={16} /> 삭제
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}

          {loggedIn && (
            <>
              <h2 className="settings-subhead">내 등록</h2>
              <p className="hint block">
                공유판에 올린 캐릭터의 심사 상태예요. 심사 대기·거절·숨김 상태에서는 다른
                사람에게 보이지 않아요.
              </p>
              {myShared.length === 0 ? (
                <p className="hint block">아직 공유판에 등록한 캐릭터가 없어요.</p>
              ) : (
                <div className="studio-grid">
                  {myShared.map((c) => {
                    const status = c.status ?? 'pending_review';
                    return (
                      <article key={c.id} className="card studio-card">
                        <div className="studio-card-preview">
                          <Character bare label={c.name} size={84} custom={dataOf(c)} swirl={false} />
                          <span className={`studio-status-badge status-${status}`}>
                            {SHARED_STATUS_LABEL[status]}
                          </span>
                          {isAppliedShared(c.id) && (
                            <span className="studio-applied-badge">적용 중</span>
                          )}
                        </div>
                        <strong className="studio-card-name">{c.name}</strong>
                        <span className="hint">
                          좋아요 {c.likeCount} · 즐겨찾기 {c.favoriteCount}
                          {status === 'visible' && c.openReportCount
                            ? ` · 신고 ${c.openReportCount}건 확인 중`
                            : ''}
                        </span>
                        {c.moderationNote && (
                          <p className="hint block studio-moderation-note">{c.moderationNote}</p>
                        )}
                        <div className="studio-card-actions">
                          {status === 'visible' ? (
                            <button
                              type="button"
                              className="studio-action-btn primary-action"
                              disabled={busyId === `apply:${c.id}` || isAppliedShared(c.id)}
                              onClick={() => void applyShared(c)}
                            >
                              {isAppliedShared(c.id) ? '적용 중' : '적용'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="studio-action-btn primary-action"
                              disabled={busyId === `copy-apply:${c.id}`}
                              onClick={() =>
                                void runBusy(`copy-apply:${c.id}`, async () => {
                                  const r = await api.createMyCustomCharacter(dataOf(c), {
                                    sourceSharedCharacterId: c.id,
                                    apply: true,
                                  });
                                  onAppliedChange({
                                    ...dataOf(r.character),
                                    source: 'mine',
                                    id: r.character.id,
                                  });
                                  onNotice('내 복사본으로 저장하고 적용했어요. 심사와 무관하게 쓸 수 있어요.');
                                  await loadMine();
                                })
                              }
                            >
                              복사본으로 적용
                            </button>
                          )}
                          <button
                            type="button"
                            className="studio-action-btn"
                            onClick={() => editMyShared(c)}
                          >
                            <LineIcon name="pencil" size={16} /> 수정
                          </button>
                          <button
                            type="button"
                            className="studio-action-btn danger-action"
                            disabled={busyId === `delete-shared:${c.id}`}
                            onClick={() => {
                              if (
                                !window.confirm(
                                  `“${c.name}” 등록을 지울까요? 적용 중인 사람은 프리셋으로 돌아가요.`,
                                )
                              ) {
                                return;
                              }
                              void runBusy(`delete-shared:${c.id}`, async () => {
                                await api.deleteSharedCharacter(c.id);
                                setMyShared((prev) => prev.filter((x) => x.id !== c.id));
                                setShared((prev) => prev.filter((x) => x.id !== c.id));
                                setRanking((prev) => prev.filter((x) => x.id !== c.id));
                                if (isAppliedShared(c.id)) onAppliedChange(null);
                                onNotice('등록을 지웠어요.');
                              });
                            }}
                          >
                            <LineIcon name="trash" size={16} /> 삭제
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </>
      )}

      {tab === 'editor' && (
        <>
          {!loggedIn && (
            <div className="card studio-login-card">
              <p>
                로그인 없이 만들 수 있어요. 저장·적용은 이 기기에만 남고, 공유판 등록은
                로그인해야 해요.
              </p>
              <button type="button" className="sub-btn wide" onClick={props.onOpenAccount}>
                로그인하기
              </button>
            </div>
          )}
          <div className="studio-editor-head">
            <button
              type="button"
              className="text-btn"
              onClick={() => {
                saveEditorDraft(null);
                openEditor({
                  name: '',
                  size: 28,
                  cells: emptyCells(28),
                  origin: { kind: 'new', canShare: true },
                });
              }}
            >
              <LineIcon name="plus" size={15} /> 새 그림으로 시작
            </button>
          </div>
          <DotEditor
            key={editor.key}
            sessionKey={editor.key}
            initialName={editor.name}
            initialSize={editor.size}
            initialCells={editor.cells}
            origin={editor.origin}
            loggedIn={loggedIn}
            onSave={handleEditorSave}
            onShare={handleEditorShare}
            onNotice={onNotice}
          />
        </>
      )}

      {reportTarget && (
        <div className="studio-report-backdrop" role="presentation">
          <div
            className="card studio-report"
            role="dialog"
            aria-modal="true"
            aria-label={`${reportTarget.name} 신고`}
          >
            <div className="studio-report-head">
              <Character
                bare
                label={reportTarget.name}
                size={56}
                custom={dataOf(reportTarget)}
                swirl={false}
              />
              <span>
                <strong>“{reportTarget.name}” 신고</strong>
                <span className="hint block">
                  성적·혐오·잔혹 표현 등 공개 기준에 맞지 않으면 신고해 주세요.
                  신고가 누적되면 자동으로 숨겨지고 관리자가 확인해요.
                </span>
              </span>
            </div>
            <div className="chips" role="radiogroup" aria-label="신고 사유">
              {REPORT_REASONS.map((reason) => (
                <button
                  key={reason}
                  type="button"
                  role="radio"
                  aria-checked={reportReason === reason}
                  className={`chip${reportReason === reason ? ' picked' : ''}`}
                  onClick={() => setReportReason(reason)}
                >
                  {reason}
                </button>
              ))}
            </div>
            <input
              className="text-input"
              value={reportDetail}
              maxLength={120}
              placeholder="자세한 내용 (선택)"
              aria-label="신고 자세한 내용"
              onChange={(e) => setReportDetail(e.target.value)}
            />
            <div className="sub-row">
              <button
                type="button"
                className="sub-btn"
                onClick={() => setReportTarget(null)}
              >
                취소
              </button>
              <button
                type="button"
                className="primary"
                disabled={busyId === `report:${reportTarget.id}`}
                onClick={() => void submitReport()}
              >
                {busyId === `report:${reportTarget.id}` ? '접수 중…' : '신고 접수'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
