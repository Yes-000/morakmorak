// 비로그인 상태의 자체 도트 캐릭터 로컬 저장소.
// 로그인 없이도 만들고·저장하고·적용할 수 있게 이 기기에만 보관한다.
// 로그인하면 내 복사본을 서버로 옮길 수 있고, 서버 적용값이 우선한다.
import {
  normalizeAppliedCustomCharacter,
  normalizeCustomCharacterData,
  type AppliedCustomCharacter,
  type CustomCharacterData,
  type LocalCustomCharacter,
} from '../domain/customCharacter';

const LOCAL_COPIES_KEY = 'morakmorak:custom-characters:v1';
const LOCAL_APPLIED_KEY = 'morakmorak:custom-applied:v1';
const DRAFT_KEY = 'morakmorak:custom-draft:v1';

function readJson(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
function writeJson(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* 저장 실패 시에도 화면은 계속 동작한다 */
  }
}

export function loadLocalCopies(): LocalCustomCharacter[] {
  const raw = readJson(LOCAL_COPIES_KEY);
  if (!Array.isArray(raw)) return [];
  const out: LocalCustomCharacter[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const data = normalizeCustomCharacterData(item);
    if (!data || typeof r.id !== 'string' || !r.id) continue;
    out.push({
      ...data,
      id: r.id,
      createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
      updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : Date.now(),
    });
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function saveLocalCopy(
  data: CustomCharacterData,
  existingId?: string | null,
): LocalCustomCharacter {
  const copies = loadLocalCopies();
  const now = Date.now();
  const existing = existingId ? copies.find((c) => c.id === existingId) : undefined;
  const saved: LocalCustomCharacter = existing
    ? { ...data, id: existing.id, createdAt: existing.createdAt, updatedAt: now }
    : {
        ...data,
        id: `local-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        createdAt: now,
        updatedAt: now,
      };
  writeJson(LOCAL_COPIES_KEY, [
    saved,
    ...copies.filter((c) => c.id !== saved.id),
  ]);
  return saved;
}

export function deleteLocalCopy(id: string): LocalCustomCharacter[] {
  const next = loadLocalCopies().filter((c) => c.id !== id);
  writeJson(LOCAL_COPIES_KEY, next);
  return next;
}

/** 비로그인 적용 상태(source='local'). */
export function loadLocalApplied(): AppliedCustomCharacter | null {
  const applied = normalizeAppliedCustomCharacter(readJson(LOCAL_APPLIED_KEY));
  return applied && applied.source === 'local' ? applied : null;
}

export function saveLocalApplied(applied: AppliedCustomCharacter | null): void {
  writeJson(LOCAL_APPLIED_KEY, applied);
}

/** 에디터 작업 중 그림(탭을 옮기거나 새로고침해도 잃지 않게). */
export interface EditorDraft {
  name: string;
  size: 14 | 28 | 56;
  cells: (string | null)[];
  savedAt: number;
  /** 어디서 연 그림인지(복구 시 같은 저장 경로로 이어진다). */
  originKind?: string;
  originId?: string | null;
  sourceSharedCharacterId?: string | null;
}

export function loadEditorDraft(): EditorDraft | null {
  const raw = readJson(DRAFT_KEY);
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.size !== 14 && r.size !== 28 && r.size !== 56) return null;
  if (!Array.isArray(r.cells) || r.cells.length !== r.size * r.size) return null;
  if (!r.cells.some((c) => typeof c === 'string')) return null;
  return {
    name: typeof r.name === 'string' ? r.name : '',
    size: r.size,
    cells: r.cells.map((c) =>
      typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c.toUpperCase() : null,
    ),
    savedAt: typeof r.savedAt === 'number' ? r.savedAt : Date.now(),
    originKind: typeof r.originKind === 'string' ? r.originKind : undefined,
    originId: typeof r.originId === 'string' ? r.originId : null,
    sourceSharedCharacterId:
      typeof r.sourceSharedCharacterId === 'string' ? r.sourceSharedCharacterId : null,
  };
}

export function saveEditorDraft(draft: EditorDraft | null): void {
  writeJson(DRAFT_KEY, draft);
}
