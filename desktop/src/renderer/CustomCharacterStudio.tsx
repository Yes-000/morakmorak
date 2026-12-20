// 도트 에디터 + 캐릭터 공유 스튜디오(프로필 꾸미기 안).
// - 에디터: 찍기/지우개/채우기, 색상 팔레트(최대 36색), 도트 크기
//   14/28/56, 확대/축소, 되돌리기. 개인 사용은 심사 없이 내 복사본으로 저장.
// - 공유 탭: 최신/좋아요순 목록, 좋아요·즐겨찾기·신고·적용.
// - 랭킹 탭: 좋아요 상위 10개(서버가 3개만 내려줘도 그대로 표시),
//   1~3위 강조 + 4~10위 목록. 액션은 공유 카드와 같다.
// - 즐겨찾기/공유 캐릭터 수정은 복사본으로만 저장돼 원본은 바뀌지 않는다.
// - 공유 등록은 심사 대기(pending_review)라 승인 전에는 목록에 안 뜬다.
import { useCallback, useEffect, useRef, useState } from 'react';
import { CustomPixelArt } from './Character';
import { LineIcon } from './LineIcon';
import {
  CUSTOM_CHARACTER_SIZES,
  CUSTOM_NAME_MAX,
  CUSTOM_PALETTE_MAX,
  addPaletteColor,
  blankPixelCharacter,
  compactPalette,
  fillPixels,
  normalizePixelCharacter,
  paintPixel,
  resizePixels,
  sharedStatusLabel,
  type AppliedCustomCharacter,
  type CustomCharacterSize,
  type PixelCharacter,
} from '../shared/customCharacter';
import {
  AUTH_CHANGED_EVENT,
  applyCustomCharacter,
  clearCustomCharacter,
  createMyCustomCharacter,
  deleteMyCustomCharacter,
  deleteSharedCharacter,
  fetchFavoriteCharacters,
  fetchMyCustomCharacters,
  fetchMySharedCharacters,
  fetchSharedCharacters,
  isLoggedIn,
  postSharedCharacter,
  reportSharedCharacter,
  toggleSharedFavorite,
  toggleSharedLike,
  updateMyCustomCharacter,
  type MyCustomCharacter,
  type SharedCharacter,
  type SharedCharacterSort,
} from './serverApi';

type StudioTab = 'mine' | 'shared' | 'ranking' | 'favorites' | 'myShared';
type Tool = 'paint' | 'erase' | 'fill';

const TABS: { id: StudioTab; label: string }[] = [
  { id: 'mine', label: '내 캐릭터' },
  { id: 'shared', label: '공유' },
  { id: 'ranking', label: '랭킹' },
  { id: 'favorites', label: '즐겨찾기' },
  { id: 'myShared', label: '내 공유' },
];

function errorMessage(error: unknown): string {
  const code = error instanceof Error ? error.message : '';
  switch (code) {
    case 'unauthorized':
      return '로그인이 필요해요. 계정에서 로그인한 뒤 다시 해주세요.';
    case 'invalid_input':
      return '이름(1–20자)과 그림을 확인해주세요. 빈 그림은 저장할 수 없어요.';
    case 'daily_character_limit':
      return '오늘 공유 등록 한도(하루 5개)에 닿았어요. 내일 다시 올려주세요.';
    case 'character_limit':
      return '보관 한도에 닿았어요. 안 쓰는 캐릭터를 지우고 다시 해주세요.';
    case 'favorite_limit':
      return '즐겨찾기 한도에 닿았어요.';
    case 'not_found':
    case 'source_not_found':
      return '캐릭터를 찾을 수 없어요. 숨김·삭제됐을 수 있어요.';
    default:
      return '서버와 연결하지 못했어요. 잠시 뒤 다시 해주세요.';
  }
}

function defaultCell(size: CustomCharacterSize): number {
  return size === 14 ? 18 : size === 28 ? 10 : 5;
}

interface Props {
  applied: AppliedCustomCharacter | null;
  onAppliedChange: (applied: AppliedCustomCharacter | null) => void;
  onNeedLogin: () => void;
}

export function CustomCharacterStudio({ applied, onAppliedChange, onNeedLogin }: Props) {
  const [tab, setTab] = useState<StudioTab>('mine');
  const [loggedIn, setLoggedIn] = useState(() => isLoggedIn());
  const [editor, setEditor] = useState<PixelCharacter>(() => blankPixelCharacter(28));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [sourceSharedId, setSourceSharedId] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>('paint');
  const [colorIndex, setColorIndex] = useState(0);
  const [cell, setCell] = useState(() => defaultCell(28));
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [sort, setSort] = useState<SharedCharacterSort>('latest');
  const [shared, setShared] = useState<SharedCharacter[]>([]);
  const [sharedNextOffset, setSharedNextOffset] = useState<number | null>(null);
  const [pendingColor, setPendingColor] = useState('#E86A6A');
  const [ranking, setRanking] = useState<SharedCharacter[]>([]);
  const [favorites, setFavorites] = useState<SharedCharacter[]>([]);
  const [myShared, setMyShared] = useState<SharedCharacter[]>([]);
  const [myCopies, setMyCopies] = useState<MyCustomCharacter[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const strokeRef = useRef(false);

  const reload = useCallback(async () => {
    if (!isLoggedIn()) {
      setShared([]);
      setRanking([]);
      setFavorites([]);
      setMyShared([]);
      setMyCopies([]);
      return;
    }
    setLoading(true);
    const [sharedPage, favs, mine, copies] = await Promise.allSettled([
      fetchSharedCharacters(sort),
      fetchFavoriteCharacters(),
      fetchMySharedCharacters(),
      fetchMyCustomCharacters(),
    ]);
    if (sharedPage.status === 'fulfilled') {
      setShared(sharedPage.value.characters);
      setRanking(sharedPage.value.ranking);
      setSharedNextOffset(sharedPage.value.nextOffset);
    }
    if (favs.status === 'fulfilled') setFavorites(favs.value);
    if (mine.status === 'fulfilled') setMyShared(mine.value);
    if (copies.status === 'fulfilled') setMyCopies(copies.value);
    if ([sharedPage, favs, mine, copies].every((r) => r.status === 'rejected')) {
      setMessage('캐릭터 목록을 불러오지 못했어요. 연결을 확인해주세요.');
    }
    setLoading(false);
  }, [sort]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    const sync = () => {
      setLoggedIn(isLoggedIn());
      void reload();
    };
    window.addEventListener(AUTH_CHANGED_EVENT, sync);
    return () => window.removeEventListener(AUTH_CHANGED_EVENT, sync);
  }, [reload]);

  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    if (!isLoggedIn()) {
      setMessage('로그인하면 저장·공유·적용할 수 있어요. 그림은 지금 그려둘 수 있어요.');
      onNeedLogin();
      return;
    }
    setBusy(true);
    try {
      await action();
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  // ---------- 에디터 ----------
  const pushUndo = () =>
    setUndoStack((stack) => [...stack.slice(-49), editor.pixels]);

  const paintAt = (x: number, y: number, erase: boolean) => {
    setEditor((prev) => ({
      ...prev,
      pixels:
        tool === 'fill' && !erase
          ? fillPixels(prev.pixels, prev.size, x, y, colorIndex)
          : paintPixel(prev.pixels, prev.size, x, y, erase || tool === 'erase' ? null : colorIndex),
    }));
  };

  const cellFromEvent = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * editor.size);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * editor.size);
    return { x, y };
  };

  const changeSize = (size: CustomCharacterSize) => {
    if (size === editor.size) return;
    pushUndo();
    setEditor((prev) => ({
      ...prev,
      size,
      pixels: resizePixels(prev.pixels, prev.size, size),
    }));
    setCell(defaultCell(size));
  };

  const pickColor = (color: string) => {
    const added = addPaletteColor(editor.palette, color);
    if (!added) {
      setMessage(`색상은 최대 ${CUSTOM_PALETTE_MAX}개까지 쓸 수 있어요.`);
      return;
    }
    setEditor((prev) => ({ ...prev, palette: added.palette }));
    setColorIndex(added.index);
    setTool('paint');
  };

  const validatedEditor = (): PixelCharacter | null => {
    const compact = compactPalette({ ...editor, name: editor.name.trim() });
    const valid = normalizePixelCharacter(compact);
    if (!valid) {
      setMessage('이름(1–20자)을 적고 한 칸 이상 칠해주세요. 빈 그림은 저장할 수 없어요.');
      return null;
    }
    return valid;
  };

  const startNew = () => {
    setEditor(blankPixelCharacter(editor.size));
    setEditingId(null);
    setSourceSharedId(null);
    setUndoStack([]);
    setColorIndex(0);
    setMessage('새 캔버스예요. 도트를 찍어 캐릭터를 만들어보세요.');
  };

  const editCopy = (character: MyCustomCharacter) => {
    setEditor({
      name: character.name,
      size: character.size,
      palette: [...character.palette],
      pixels: character.pixels,
    });
    setEditingId(character.id);
    setSourceSharedId(null);
    setCell(defaultCell(character.size));
    setUndoStack([]);
    setColorIndex(0);
    setTab('mine');
    setMessage(`'${character.name}' 복사본을 수정 중이에요.`);
  };

  /** 공유/즐겨찾기 수정은 복사본으로: 원본은 그대로 두고 에디터에 불러온다. */
  const copyToEdit = (character: SharedCharacter) => {
    setEditor({
      name: character.name,
      size: character.size,
      palette: [...character.palette],
      pixels: character.pixels,
    });
    setEditingId(null);
    setSourceSharedId(character.id);
    setCell(defaultCell(character.size));
    setUndoStack([]);
    setColorIndex(0);
    setTab('mine');
    setMessage(
      `'${character.name}'을(를) 복사해 수정해요. 저장하면 내 복사본으로만 남고 원본은 바뀌지 않아요.`,
    );
  };

  const saveCopy = (apply: boolean) =>
    void run(async () => {
      const valid = validatedEditor();
      if (!valid) return;
      if (editingId) {
        const saved = await updateMyCustomCharacter(editingId, valid);
        setEditor({ name: saved.name, size: saved.size, palette: saved.palette, pixels: saved.pixels });
        if (apply) {
          onAppliedChange(await applyCustomCharacter('mine', saved.id));
          setMessage(`'${saved.name}'을(를) 내 캐릭터로 적용했어요.`);
        } else {
          if (applied?.source === 'mine' && applied.id === saved.id) {
            onAppliedChange({ ...saved, source: 'mine' });
          }
          setMessage(`'${saved.name}' 복사본을 저장했어요.`);
        }
      } else {
        const saved = await createMyCustomCharacter(valid, {
          sourceSharedCharacterId: sourceSharedId,
          apply,
        });
        setEditingId(saved.id);
        setSourceSharedId(null);
        setEditor({ name: saved.name, size: saved.size, palette: saved.palette, pixels: saved.pixels });
        if (apply) {
          onAppliedChange({ ...saved, source: 'mine' });
          setMessage(`'${saved.name}'을(를) 내 캐릭터로 적용했어요.`);
        } else {
          setMessage(`'${saved.name}'을(를) 내 복사본으로 저장했어요.`);
        }
      }
      await reload();
    });

  const shareEditor = () =>
    void run(async () => {
      const valid = validatedEditor();
      if (!valid) return;
      const posted = await postSharedCharacter(valid);
      setMessage(
        `'${posted.name}' 공유 등록이 접수됐어요. 심사(관리자 승인) 뒤에 공유판에 공개돼요. 지금은 '내 공유'에서 ${sharedStatusLabel(posted.status)} 상태로 보여요.`,
      );
      await reload();
    });

  // ---------- 목록 액션 ----------
  const patchSharedLists = (id: string, patch: Partial<SharedCharacter>) => {
    const applyPatch = (list: SharedCharacter[]) =>
      list.map((c) => (c.id === id ? { ...c, ...patch } : c));
    setShared(applyPatch);
    setRanking(applyPatch);
    setFavorites(applyPatch);
    setMyShared(applyPatch);
  };

  const toggleLike = (character: SharedCharacter) =>
    void run(async () => {
      const result = await toggleSharedLike(character.id);
      patchSharedLists(character.id, result);
    });

  const toggleFavorite = (character: SharedCharacter) =>
    void run(async () => {
      const result = await toggleSharedFavorite(character.id);
      patchSharedLists(character.id, result);
      setMessage(
        result.favorited
          ? `'${character.name}'을(를) 즐겨찾기에 넣었어요.`
          : `'${character.name}' 즐겨찾기를 해제했어요.`,
      );
      await reload();
    });

  const report = (character: SharedCharacter) => {
    const reason = window.prompt(
      `'${character.name}'을(를) 신고할까요? 사유를 적어주세요(선택, 200자까지).`,
      '',
    );
    if (reason === null) return;
    void run(async () => {
      const result = await reportSharedCharacter(character.id, reason);
      setMessage(
        result.alreadyReported
          ? '이미 신고한 캐릭터예요.'
          : result.hidden
            ? '신고가 접수됐고, 누적으로 숨김 처리됐어요.'
            : '신고가 접수됐어요. 관리자가 확인할게요.',
      );
      if (result.hidden) await reload();
    });
  };

  const applyShared = (character: SharedCharacter) =>
    void run(async () => {
      onAppliedChange(await applyCustomCharacter('shared', character.id));
      setMessage(`'${character.name}'을(를) 내 캐릭터로 적용했어요.`);
    });

  const applyMine = (character: MyCustomCharacter) =>
    void run(async () => {
      onAppliedChange(await applyCustomCharacter('mine', character.id));
      setMessage(`'${character.name}'을(를) 내 캐릭터로 적용했어요.`);
    });

  const clearApplied = () =>
    void run(async () => {
      await clearCustomCharacter();
      onAppliedChange(null);
      setMessage('도트 캐릭터 적용을 해제했어요. 프리셋 캐릭터로 돌아가요.');
    });

  const shareCopy = (character: MyCustomCharacter) =>
    void run(async () => {
      const posted = await postSharedCharacter({
        name: character.name,
        size: character.size,
        palette: character.palette,
        pixels: character.pixels,
      });
      setMessage(
        `'${posted.name}' 공유 등록이 접수됐어요. 심사 뒤에 공유판에 공개돼요.`,
      );
      await reload();
    });

  const deleteCopy = (character: MyCustomCharacter) => {
    if (!window.confirm(`'${character.name}' 복사본을 지울까요?`)) return;
    void run(async () => {
      await deleteMyCustomCharacter(character.id);
      if (applied?.source === 'mine' && applied.id === character.id) onAppliedChange(null);
      if (editingId === character.id) startNew();
      setMessage(`'${character.name}' 복사본을 지웠어요.`);
      await reload();
    });
  };

  const deleteShared = (character: SharedCharacter) => {
    if (!window.confirm(`공유 캐릭터 '${character.name}'을(를) 지울까요? 적용 중인 사람에게도 프리셋으로 돌아가요.`)) return;
    void run(async () => {
      await deleteSharedCharacter(character.id);
      if (applied?.source === 'shared' && applied.id === character.id) onAppliedChange(null);
      setMessage(`'${character.name}' 공유 캐릭터를 지웠어요.`);
      await reload();
    });
  };

  const loadMoreShared = () =>
    void run(async () => {
      if (sharedNextOffset === null) return;
      const page = await fetchSharedCharacters(sort, sharedNextOffset);
      setShared((prev) => [
        ...prev,
        ...page.characters.filter((c) => !prev.some((p) => p.id === c.id)),
      ]);
      setRanking(page.ranking);
      setSharedNextOffset(page.nextOffset);
    });

  const isAppliedShared = (id: string) => applied?.source === 'shared' && applied.id === id;
  const isAppliedMine = (id: string) => applied?.source === 'mine' && applied.id === id;

  const sharedCard = (
    character: SharedCharacter,
    options: { showStatus?: boolean; rank?: number; podium?: boolean } = {},
  ) => {
    // 랭킹 탭에서는 목록 순서로 정한 순위를 쓰고(서버 rank가 없어도 배지 표시),
    // 그 밖의 목록에서는 서버가 붙여준 rank(1~10위)만 배지로 보여준다.
    const rank = options.rank ?? character.rank;
    return (
    <li
      key={character.id}
      className={
        options.podium
          ? `cc-card cc-card--podium${rank === 1 ? ' cc-card--rank-1' : ''}`
          : 'cc-card'
      }
    >
      <div className="cc-card-preview">
        <CustomPixelArt
          character={character}
          pixelSize={(options.podium ? 68 : 56) / character.size}
        />
        {rank ? <span className="cc-rank">{rank}위</span> : null}
      </div>
      <div className="cc-card-body">
        <strong>{character.name}</strong>
        <span className="cc-card-meta">
          {character.author.name} · {character.size}×{character.size}
          {options.rank
            ? ` · 좋아요 ${character.likeCount} · 공유 ${character.shareCount}`
            : ''}
          {options.showStatus ? ` · ${sharedStatusLabel(character.status)}` : ''}
        </span>
        {options.showStatus && character.moderationNote ? (
          <span className="cc-card-meta">{character.moderationNote}</span>
        ) : null}
        <div className="cc-card-actions">
          {(!options.showStatus || character.status === 'visible') && (
            <>
          <button
            type="button"
            aria-pressed={character.liked}
            aria-label={`${character.name} 좋아요`}
            disabled={busy}
            onClick={() => toggleLike(character)}
          >
            <LineIcon name="heart" size={14} /> {character.likeCount}
          </button>
          <button
            type="button"
            aria-pressed={character.favorited}
            aria-label={`${character.name} 즐겨찾기`}
            disabled={busy}
            onClick={() => toggleFavorite(character)}
          >
            <LineIcon name="star" size={14} /> {character.favoriteCount}
          </button>
          <button
            type="button"
            disabled={busy || isAppliedShared(character.id)}
            onClick={() => applyShared(character)}
          >
            {isAppliedShared(character.id) ? '적용 중' : '적용'}
          </button>
            </>
          )}
          <button type="button" disabled={busy} onClick={() => copyToEdit(character)}>
            복사해 수정
          </button>
          {character.mine ? (
            <button type="button" className="danger-text" disabled={busy} onClick={() => deleteShared(character)}>
              삭제
            </button>
          ) : (
            <button type="button" aria-label={`${character.name} 신고`} disabled={busy} onClick={() => report(character)}>
              <LineIcon name="flag" size={14} /> 신고
            </button>
          )}
        </div>
      </div>
    </li>
    );
  };

  // 랭킹은 좋아요순 상위 10개. 서버가 아직 3개만 내려줘도 그대로 보여주고,
  // 순위는 서버 rank를 우선하되 없으면 목록 순서(좋아요순)로 매긴다.
  // 좋아요 토글은 patchSharedLists가 ranking까지 함께 고쳐 수치가 동기화되고,
  // 순서 자체는 새로고침할 때 다시 매겨진다(누르는 중에 카드가 튀지 않게).
  const ranked = [...ranking]
    .sort((a, b) => (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER))
    .slice(0, 10);
  const podium = ranked.slice(0, 3);
  const rankingRest = ranked.slice(3);

  return (
    <div className="cc-studio">
      <div className="segmented cc-tabs" role="group" aria-label="캐릭터 스튜디오">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={tab === t.id ? 'active' : ''}
            aria-pressed={tab === t.id}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {applied && (
        <p className="note cc-applied">
          지금 내 캐릭터: <strong>{applied.name}</strong> ({applied.source === 'mine' ? '내 복사본' : '공유 캐릭터'})
          <button type="button" className="ghost" disabled={busy} onClick={clearApplied}>
            적용 해제
          </button>
        </p>
      )}
      {!loggedIn && (
        <p className="note">
          도트는 지금 그릴 수 있고, 저장·공유·적용은 로그인 뒤에 할 수 있어요.
          <button type="button" className="ghost" onClick={onNeedLogin}>
            로그인하러 가기
          </button>
        </p>
      )}
      {message && <p className="note cc-message" role="status">{message}</p>}

      {tab === 'mine' && (
        <>
          <div className="cc-editor">
            <div className="cc-canvas-wrap">
              <div
                className="cc-canvas"
                role="application"
                aria-label={`도트 에디터 ${editor.size}×${editor.size}. 클릭하거나 끌어서 찍고, 오른쪽 클릭으로 지워요.`}
                style={{
                  width: editor.size * cell,
                  height: editor.size * cell,
                  backgroundSize: `${cell}px ${cell}px`,
                }}
                onContextMenu={(e) => e.preventDefault()}
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  pushUndo();
                  strokeRef.current = true;
                  const { x, y } = cellFromEvent(e);
                  paintAt(x, y, e.button === 2);
                }}
                onPointerMove={(e) => {
                  if (!strokeRef.current || tool === 'fill') return;
                  const { x, y } = cellFromEvent(e);
                  paintAt(x, y, (e.buttons & 2) !== 0);
                }}
                onPointerUp={() => {
                  strokeRef.current = false;
                }}
                onPointerCancel={() => {
                  strokeRef.current = false;
                }}
              >
                <CustomPixelArt character={editor} pixelSize={cell} />
              </div>
              <div className="cc-preview">
                <CustomPixelArt character={editor} pixelSize={56 / editor.size} />
                <span>무대 크기 미리보기</span>
              </div>
            </div>

            <div className="cc-tools">
              <label className="field">
                <span>캐릭터 이름 ({CUSTOM_NAME_MAX}자까지)</span>
                <input
                  value={editor.name}
                  maxLength={CUSTOM_NAME_MAX + 5}
                  aria-label="캐릭터 이름"
                  onChange={(e) => setEditor((prev) => ({ ...prev, name: e.target.value }))}
                />
              </label>

              <div className="segmented" role="group" aria-label="도트 크기">
                {CUSTOM_CHARACTER_SIZES.map((size) => (
                  <button
                    key={size}
                    type="button"
                    className={editor.size === size ? 'active' : ''}
                    aria-pressed={editor.size === size}
                    onClick={() => changeSize(size)}
                  >
                    {size}×{size}
                  </button>
                ))}
              </div>

              <div className="segmented" role="group" aria-label="도구">
                <button type="button" className={tool === 'paint' ? 'active' : ''} aria-pressed={tool === 'paint'} onClick={() => setTool('paint')}>
                  <LineIcon name="pencil" size={14} /> 찍기
                </button>
                <button type="button" className={tool === 'erase' ? 'active' : ''} aria-pressed={tool === 'erase'} onClick={() => setTool('erase')}>
                  <LineIcon name="eraser" size={14} /> 지우개
                </button>
                <button type="button" className={tool === 'fill' ? 'active' : ''} aria-pressed={tool === 'fill'} onClick={() => setTool('fill')}>
                  <LineIcon name="bucket" size={14} /> 채우기
                </button>
              </div>

              <div className="cc-zoom" role="group" aria-label="확대 축소">
                <button type="button" aria-label="축소" onClick={() => setCell((c) => Math.max(3, c - 2))}>
                  −
                </button>
                <span>확대 {cell}px</span>
                <button type="button" aria-label="확대" onClick={() => setCell((c) => Math.min(24, c + 2))}>
                  +
                </button>
                <button
                  type="button"
                  disabled={undoStack.length === 0}
                  onClick={() => {
                    const prev = undoStack[undoStack.length - 1];
                    setUndoStack((stack) => stack.slice(0, -1));
                    if (prev) setEditor((cur) => ({ ...cur, pixels: prev }));
                  }}
                >
                  <LineIcon name="undo" size={14} /> 되돌리기
                </button>
                <button
                  type="button"
                  onClick={() => {
                    pushUndo();
                    setEditor((prev) => ({ ...prev, pixels: '.'.repeat(prev.size * prev.size) }));
                  }}
                >
                  비우기
                </button>
              </div>

              <div className="cc-palette" role="group" aria-label="색상">
                {editor.palette.map((color, i) => (
                  <button
                    key={`${color}-${i}`}
                    type="button"
                    className={colorIndex === i && tool !== 'erase' ? 'cc-color active' : 'cc-color'}
                    style={{ background: color }}
                    aria-label={`색상 ${color}`}
                    aria-pressed={colorIndex === i}
                    onClick={() => {
                      setColorIndex(i);
                      if (tool === 'erase') setTool('paint');
                    }}
                  />
                ))}
                <span className="cc-color-add">
                  <input
                    type="color"
                    aria-label="새 색상 고르기"
                    value={pendingColor}
                    onChange={(e) => setPendingColor(e.target.value)}
                  />
                  <button type="button" onClick={() => pickColor(pendingColor)}>
                    <LineIcon name="plus" size={14} /> 색 추가
                  </button>
                </span>
              </div>
              <p className="note">
                색상 {editor.palette.length}/{CUSTOM_PALETTE_MAX} · 투명한 칸은 무대에서 비어 보여요.
                {sourceSharedId ? ' 공유 캐릭터 복사본을 수정 중이라 원본은 바뀌지 않아요.' : ''}
              </p>

              <div className="row cc-editor-actions">
                <button type="button" disabled={busy} onClick={() => saveCopy(false)}>
                  {editingId ? '복사본 저장' : '내 복사본으로 저장'}
                </button>
                <button type="button" className="primary-inline" disabled={busy} onClick={() => saveCopy(true)}>
                  저장하고 적용
                </button>
                <button type="button" disabled={busy} onClick={shareEditor}>
                  공유 등록
                </button>
                <button type="button" disabled={busy} onClick={startNew}>
                  새 캐릭터
                </button>
              </div>
              <p className="note">
                개인 사용(저장·적용)은 심사 없이 바로 돼요. 공유 등록만 심사 대기 후
                승인되면 공유판에 공개돼요.
              </p>
            </div>
          </div>

          <h3 className="settings-subhead">내 복사본</h3>
          {loading ? (
            <p className="note">불러오는 중이에요…</p>
          ) : myCopies.length === 0 ? (
            <p className="note">
              {loggedIn
                ? '아직 내 복사본이 없어요. 위에서 그려 저장하거나, 공유·즐겨찾기 캐릭터를 복사해 수정해보세요.'
                : '로그인하면 내 복사본이 여기에 보여요.'}
            </p>
          ) : (
            <ul className="cc-list">
              {myCopies.map((character) => (
                <li key={character.id} className="cc-card">
                  <div className="cc-card-preview">
                    <CustomPixelArt character={character} pixelSize={56 / character.size} />
                  </div>
                  <div className="cc-card-body">
                    <strong>{character.name}</strong>
                    <span className="cc-card-meta">
                      {character.size}×{character.size}
                      {character.sourceSharedCharacterId ? ' · 공유 캐릭터 복사본' : ''}
                      {isAppliedMine(character.id) ? ' · 적용 중' : ''}
                    </span>
                    <div className="cc-card-actions">
                      <button type="button" disabled={busy || isAppliedMine(character.id)} onClick={() => applyMine(character)}>
                        {isAppliedMine(character.id) ? '적용 중' : '적용'}
                      </button>
                      <button type="button" disabled={busy} onClick={() => editCopy(character)}>
                        수정
                      </button>
                      <button type="button" disabled={busy} onClick={() => shareCopy(character)}>
                        공유 등록
                      </button>
                      <button type="button" className="danger-text" disabled={busy} onClick={() => deleteCopy(character)}>
                        삭제
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {tab === 'shared' && (
        <>
          <div className="segmented" role="group" aria-label="공유 목록 정렬">
            <button type="button" className={sort === 'latest' ? 'active' : ''} aria-pressed={sort === 'latest'} onClick={() => setSort('latest')}>
              최신순
            </button>
            <button type="button" className={sort === 'likes' ? 'active' : ''} aria-pressed={sort === 'likes'} onClick={() => setSort('likes')}>
              좋아요순
            </button>
            <button type="button" disabled={loading} onClick={() => void reload()}>
              <LineIcon name="refresh" size={14} /> 새로고침
            </button>
          </div>
          <h3 className="settings-subhead">{sort === 'likes' ? '좋아요순' : '최신순'}</h3>
          {loading ? (
            <p className="note">불러오는 중이에요…</p>
          ) : shared.length === 0 ? (
            <p className="note">
              {loggedIn
                ? '아직 공개된 공유 캐릭터가 없어요. 내 캐릭터를 그려 공유 등록해보세요(심사 후 공개).'
                : '로그인하면 공유 캐릭터를 볼 수 있어요.'}
            </p>
          ) : (
            <>
              <ul className="cc-list">{shared.map((c) => sharedCard(c))}</ul>
              {sharedNextOffset !== null && (
                <div className="row">
                  <button type="button" disabled={busy || loading} onClick={loadMoreShared}>
                    더 보기
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}

      {tab === 'ranking' && (
        <>
          <div className="cc-ranking-head">
            <h3 className="settings-subhead cc-ranking-title">
              <LineIcon name="trophy" size={15} /> 좋아요 랭킹 TOP 10
            </h3>
            <button
              type="button"
              className="cc-refresh-btn"
              disabled={loading || !loggedIn}
              onClick={() => void reload()}
            >
              <LineIcon name="refresh" size={14} /> 새로고침
            </button>
          </div>
          <p className="note">
            좋아요를 가장 많이 받은 공유 캐릭터예요. 좋아요가 같으면 공유 수가
            많은 순, 그것도 같으면 먼저 기록에 도달한 순이에요. 마음에 들면 바로
            적용하거나 즐겨찾기에 담을 수 있어요.
          </p>
          {loading && ranked.length === 0 ? (
            <p className="note">랭킹을 불러오는 중이에요…</p>
          ) : ranked.length === 0 ? (
            <p className="note">
              {loggedIn ? (
                '아직 랭킹에 오른 공유 캐릭터가 없어요. 공유 캐릭터에 좋아요가 쌓이면 여기에 순위가 보여요.'
              ) : (
                <>
                  로그인하면 좋아요 랭킹을 볼 수 있어요.
                  <button type="button" className="ghost" onClick={onNeedLogin}>
                    로그인하러 가기
                  </button>
                </>
              )}
            </p>
          ) : (
            <>
              <ul className="cc-list">
                {podium.map((c, i) => sharedCard(c, { rank: c.rank ?? i + 1, podium: true }))}
              </ul>
              {rankingRest.length > 0 && (
                <>
                  <h3 className="settings-subhead">4위부터 {ranked.length}위까지</h3>
                  <ul className="cc-list">
                    {rankingRest.map((c, i) => sharedCard(c, { rank: c.rank ?? i + 4 }))}
                  </ul>
                </>
              )}
            </>
          )}
        </>
      )}

      {tab === 'favorites' && (
        <>
          <p className="note">
            즐겨찾기 캐릭터는 바로 적용할 수 있고, 수정하면 내 복사본으로만 저장돼
            원본은 바뀌지 않아요.
          </p>
          {loading ? (
            <p className="note">불러오는 중이에요…</p>
          ) : favorites.length === 0 ? (
            <p className="note">
              {loggedIn
                ? '아직 즐겨찾기가 없어요. 공유 탭에서 별을 눌러 담아보세요.'
                : '로그인하면 즐겨찾기가 여기에 보여요.'}
            </p>
          ) : (
            <ul className="cc-list">{favorites.map((c) => sharedCard(c))}</ul>
          )}
        </>
      )}

      {tab === 'myShared' && (
        <>
          <p className="note">
            공유 등록한 캐릭터의 심사 상태예요. 심사 대기·거절·숨김 상태에서는
            공유판에 보이지 않아요.
          </p>
          {loading ? (
            <p className="note">불러오는 중이에요…</p>
          ) : myShared.length === 0 ? (
            <p className="note">
              {loggedIn
                ? '아직 공유 등록한 캐릭터가 없어요. 내 캐릭터 탭에서 공유 등록해보세요.'
                : '로그인하면 내 공유 캐릭터가 여기에 보여요.'}
            </p>
          ) : (
            <ul className="cc-list">{myShared.map((c) => sharedCard(c, { showStatus: true }))}</ul>
          )}
        </>
      )}
    </div>
  );
}
