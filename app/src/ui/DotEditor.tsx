// 도트 에디터: 찍기/지우개/채우기/스포이드/이동, 확대·축소(버튼·슬라이더·
// 핀치·Ctrl+휠)와 이동으로 찍을 위치를 확인한다. 도트 크기 14/28/56 —
// 격자가 클수록(도트가 작을수록) 정교하게 그릴 수 있다.
// 그림은 색상값 셀 배열로 들고 있다가 저장 시 팔레트+인덱스로 인코딩한다.
// 작업 중 그림은 이 기기에 자동 저장돼 탭을 옮겨도 잃지 않는다.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Character } from './Character';
import { LineIcon, type LineIconName } from './LineIcon';
import {
  CUSTOM_PALETTE_MAX,
  coloredCount,
  emptyCells,
  encodeCharacter,
  flipCellsHorizontal,
  floodFill,
  lineCells,
  normalizeHexColor,
  replaceColor,
  resampleCells,
  usedColors,
  type CustomCharacterData,
  type CustomCharacterSize,
  type EditorCell,
} from '../domain/customCharacter';
import { saveEditorDraft } from './customCharacterLocal';

export type EditorOriginKind = 'new' | 'mine' | 'local' | 'shared-copy' | 'my-shared';

export interface EditorOrigin {
  kind: EditorOriginKind;
  /** mine/local/shared 캐릭터 id. */
  id?: string | null;
  /** 즐겨찾기·공유 캐릭터를 고친 복사본의 원본 id. */
  sourceSharedCharacterId?: string | null;
  /** 공유판 등록 버튼을 보여줄지(남의 캐릭터 수정본은 재등록하지 않는다). */
  canShare: boolean;
  /** 어디서 열었는지 한 줄 안내. */
  note?: string;
}

export interface DotEditorProps {
  /** 에디터 세션 키. 바뀌면 새 그림으로 다시 연다. */
  sessionKey: string;
  initialName: string;
  initialSize: CustomCharacterSize;
  initialCells: EditorCell[];
  origin: EditorOrigin;
  loggedIn: boolean;
  /** 저장(apply=true면 저장하고 바로 내 캐릭터로 적용). 실패하면 throw. */
  onSave: (data: CustomCharacterData, apply: boolean) => Promise<void>;
  /** 공유판 등록(심사 대기). canShare일 때만 호출된다. */
  onShare: (data: CustomCharacterData) => Promise<void>;
  onNotice: (msg: string) => void;
}

type Tool = 'pen' | 'eraser' | 'fill' | 'picker' | 'pan';

const TOOLS: { id: Tool; label: string; icon: LineIconName; hint: string }[] = [
  { id: 'pen', label: '펜', icon: 'pencil', hint: '도트 찍기' },
  { id: 'eraser', label: '지우개', icon: 'eraser', hint: '투명으로 지우기' },
  { id: 'fill', label: '채우기', icon: 'bucket', hint: '이어진 영역 채우기' },
  { id: 'picker', label: '스포이드', icon: 'dropper', hint: '찍은 도트 색 가져오기' },
  { id: 'pan', label: '이동', icon: 'move', hint: '확대한 그림 옮기기' },
];

const SIZE_OPTIONS: { size: CustomCharacterSize; label: string; desc: string }[] = [
  { size: 14, label: '14×14', desc: '큼직한 도트' },
  { size: 28, label: '28×28', desc: '기본' },
  { size: 56, label: '56×56', desc: '작은 도트로 정교하게' },
];

/** 기본 팔레트: 외곽선·피부·머리·기본색·파스텔·회색. */
const BASE_COLORS = [
  '#40322C', '#342824', '#8C6950', '#C08A4E', '#F0D2A8', '#FDEEDA', '#FFFDF8',
  '#E86A6A', '#F08C9B', '#FAB9BE', '#F6A08C', '#FCD878', '#EAB54F', '#D99A4E',
  '#96D09B', '#5CA068', '#9FD8C9', '#AFD0EE', '#7AA5D4', '#4A6FA5', '#CDBCE8',
  '#B79CE0', '#8E6CC8', '#5F5F59', '#BEC4CD', '#E9E1D3', '#2F5D4C', '#1F3A5F',
];

interface Snapshot {
  size: CustomCharacterSize;
  cells: EditorCell[];
}

const MAX_ZOOM = 10;

export function DotEditor(props: DotEditorProps) {
  const [name, setName] = useState(props.initialName);
  const [size, setSize] = useState<CustomCharacterSize>(props.initialSize);
  const [cells, setCells] = useState<EditorCell[]>(props.initialCells);
  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState<string>('#40322C');
  const [recentColors, setRecentColors] = useState<string[]>([]);
  const [zoom, setZoom] = useState(1);
  const [hover, setHover] = useState<[number, number] | null>(null);
  const [symmetry, setSymmetry] = useState(false);
  const [showGrid, setShowGrid] = useState(true);
  const [previewDark, setPreviewDark] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [replaceTarget, setReplaceTarget] = useState<string | null>(null);
  const [hexDraft, setHexDraft] = useState('#40322C');
  const [containerW, setContainerW] = useState(360);

  const undoRef = useRef<Snapshot[]>([]);
  const redoRef = useRef<Snapshot[]>([]);
  const [, setHistoryTick] = useState(0);
  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const strokeRef = useRef<{
    last: [number, number] | null;
    snapshot: Snapshot;
    painted: boolean;
  } | null>(null);
  const panRef = useRef<{ startX: number; startY: number; scrollL: number; scrollT: number } | null>(null);
  const pinchRef = useRef<{ dist: number; zoom: number } | null>(null);
  const spaceRef = useRef(false);
  const cellsRef = useRef(cells);
  cellsRef.current = cells;
  const sizeRef = useRef(size);
  sizeRef.current = size;

  const used = useMemo(() => usedColors(cells), [cells]);
  const colored = useMemo(() => coloredCount(cells), [cells]);
  const fitPx = Math.min(containerW, 440);
  const cellPx = (fitPx / size) * zoom;
  const canvasPx = cellPx * size;

  /* 뷰포트 너비 측정(맞춤 크기 기준) */
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const measure = () => setContainerW(el.clientWidth || 360);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* 작업 중 그림 자동 저장(빈 그림은 저장하지 않는다) */
  useEffect(() => {
    if (colored === 0 && !name.trim()) return;
    const timer = window.setTimeout(() => {
      saveEditorDraft({
        name,
        size,
        cells,
        savedAt: Date.now(),
        originKind: props.origin.kind,
        originId: props.origin.id ?? null,
        sourceSharedCharacterId: props.origin.sourceSharedCharacterId ?? null,
      });
    }, 400);
    return () => window.clearTimeout(timer);
    // origin은 세션 동안 고정이다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, size, cells, colored]);

  const pushHistory = useCallback((snapshot: Snapshot) => {
    undoRef.current = [...undoRef.current.slice(-59), snapshot];
    redoRef.current = [];
    setHistoryTick((n) => n + 1);
  }, []);

  const undo = useCallback(() => {
    const prev = undoRef.current.pop();
    if (!prev) return;
    redoRef.current.push({ size: sizeRef.current, cells: cellsRef.current });
    setSize(prev.size);
    cellsRef.current = prev.cells;
    setCells(prev.cells);
    setHistoryTick((n) => n + 1);
  }, []);

  const redo = useCallback(() => {
    const next = redoRef.current.pop();
    if (!next) return;
    undoRef.current.push({ size: sizeRef.current, cells: cellsRef.current });
    setSize(next.size);
    cellsRef.current = next.cells;
    setCells(next.cells);
    setHistoryTick((n) => n + 1);
  }, []);

  /* 캔버스 그리기: 투명 체커 + 도트 + 격자 + 대칭축 + 호버 셀 */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = Math.round(canvasPx * dpr);
    canvas.height = Math.round(canvasPx * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    const dark = document.documentElement.dataset.theme === 'dark';
    // 투명 체커보드
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        ctx.fillStyle = (x + y) % 2 === 0
          ? dark ? '#33373f' : '#ffffff'
          : dark ? '#2c2f36' : '#e8e8e4';
        ctx.fillRect(x * cellPx, y * cellPx, cellPx + 0.5, cellPx + 0.5);
      }
    }
    for (let i = 0; i < cells.length; i += 1) {
      const cell = cells[i];
      if (!cell) continue;
      ctx.fillStyle = cell;
      ctx.fillRect((i % size) * cellPx, Math.floor(i / size) * cellPx, cellPx + 0.5, cellPx + 0.5);
    }
    if (showGrid && cellPx >= 5) {
      ctx.strokeStyle = dark ? 'rgba(255,255,255,0.14)' : 'rgba(43,43,40,0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 1; i < size; i += 1) {
        ctx.moveTo(i * cellPx + 0.5, 0);
        ctx.lineTo(i * cellPx + 0.5, canvasPx);
        ctx.moveTo(0, i * cellPx + 0.5);
        ctx.lineTo(canvasPx, i * cellPx + 0.5);
      }
      ctx.stroke();
    }
    if (symmetry) {
      ctx.strokeStyle = 'rgba(217,160,91,0.9)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(canvasPx / 2, 0);
      ctx.lineTo(canvasPx / 2, canvasPx);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (hover && tool !== 'pan') {
      ctx.strokeStyle = '#6d5a7e';
      ctx.lineWidth = 2;
      ctx.strokeRect(hover[0] * cellPx + 1, hover[1] * cellPx + 1, cellPx - 2, cellPx - 2);
      if (symmetry && (tool === 'pen' || tool === 'eraser')) {
        ctx.strokeRect(
          (size - 1 - hover[0]) * cellPx + 1,
          hover[1] * cellPx + 1,
          cellPx - 2,
          cellPx - 2,
        );
      }
    }
  }, [cells, size, cellPx, canvasPx, hover, showGrid, symmetry, tool]);

  /** 확대/축소. 뷰포트 중심에 보이던 지점을 유지한다. */
  const zoomTo = useCallback(
    (nextZoom: number) => {
      const clamped = Math.min(MAX_ZOOM, Math.max(1, nextZoom));
      const viewport = viewportRef.current;
      if (viewport && clamped !== zoom) {
        const ratio = clamped / zoom;
        const centerX = viewport.scrollLeft + viewport.clientWidth / 2;
        const centerY = viewport.scrollTop + viewport.clientHeight / 2;
        requestAnimationFrame(() => {
          viewport.scrollLeft = centerX * ratio - viewport.clientWidth / 2;
          viewport.scrollTop = centerY * ratio - viewport.clientHeight / 2;
        });
      }
      setZoom(clamped);
    },
    [zoom],
  );

  /* Ctrl/⌘+휠(트랙패드 핀치 포함) 확대 */
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomTo(zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
    };
    viewport.addEventListener('wheel', onWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', onWheel);
  }, [zoom, zoomTo]);

  const cellAt = useCallback(
    (clientX: number, clientY: number): [number, number] | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const x = Math.floor(((clientX - rect.left) / rect.width) * sizeRef.current);
      const y = Math.floor(((clientY - rect.top) / rect.height) * sizeRef.current);
      if (x < 0 || y < 0 || x >= sizeRef.current || y >= sizeRef.current) return null;
      return [x, y];
    },
    [],
  );

  const pickColor = useCallback(
    (next: string) => {
      const normalized = normalizeHexColor(next);
      if (!normalized) return;
      if (replaceTarget && replaceTarget !== normalized) {
        pushHistory({ size: sizeRef.current, cells: cellsRef.current });
        cellsRef.current = replaceColor(cellsRef.current, replaceTarget, normalized);
        setCells(cellsRef.current);
        props.onNotice(`${replaceTarget} 색을 ${normalized} 색으로 바꿨어요.`);
        setReplaceTarget(null);
      }
      setColor(normalized);
      setHexDraft(normalized);
      setRecentColors((prev) => [normalized, ...prev.filter((c) => c !== normalized)].slice(0, 12));
      if (tool === 'eraser' || tool === 'picker') setTool('pen');
    },
    [replaceTarget, pushHistory, props, tool],
  );

  /** 셀 배열을 ref와 상태에 함께 반영한다(획 중에도 최신 그림을 본다). */
  const applyCells = useCallback((next: EditorCell[]) => {
    cellsRef.current = next;
    setCells(next);
  }, []);

  const colorLimitNoticeAtRef = useRef(0);
  /** 색 상한(36) 검사. 새 색을 더 쓸 수 없으면 안내하고 false. */
  const canPaintWith = useCallback(
    (paintColor: string): boolean => {
      const current = usedColors(cellsRef.current);
      if (current.includes(paintColor) || current.length < CUSTOM_PALETTE_MAX) return true;
      const now = Date.now();
      if (now - colorLimitNoticeAtRef.current > 2500) {
        colorLimitNoticeAtRef.current = now;
        props.onNotice(
          `색은 ${CUSTOM_PALETTE_MAX}개까지 쓸 수 있어요. 안 쓰는 색을 지우거나 그림에 쓴 색을 골라 주세요.`,
        );
      }
      return false;
    },
    [props],
  );

  const paintAt = useCallback(
    (x: number, y: number, paintColor: EditorCell) => {
      const next = [...cellsRef.current];
      next[y * sizeRef.current + x] = paintColor;
      if (symmetry) next[y * sizeRef.current + (sizeRef.current - 1 - x)] = paintColor;
      applyCells(next);
    },
    [symmetry, applyCells],
  );

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // 두 손가락: 핀치 확대/이동. 그리던 획은 되돌린다.
    if (pointersRef.current.size === 2) {
      if (strokeRef.current?.painted) {
        applyCells(strokeRef.current.snapshot.cells);
      }
      strokeRef.current = null;
      const [a, b] = [...pointersRef.current.values()];
      pinchRef.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom };
      return;
    }

    const viewport = viewportRef.current;
    if (tool === 'pan' || e.button === 1 || spaceRef.current) {
      panRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        scrollL: viewport?.scrollLeft ?? 0,
        scrollT: viewport?.scrollTop ?? 0,
      };
      return;
    }
    const cell = cellAt(e.clientX, e.clientY);
    if (!cell) return;
    const [x, y] = cell;
    if (tool === 'picker') {
      const picked = cellsRef.current[y * sizeRef.current + x];
      if (picked) {
        pickColor(picked);
        setTool('pen');
      } else {
        props.onNotice('투명한 곳이에요. 색이 있는 도트를 눌러 주세요.');
      }
      return;
    }
    if (tool === 'fill') {
      const fillColor: EditorCell = color;
      if (cellsRef.current[y * sizeRef.current + x] === fillColor) return;
      if (!canPaintWith(color)) return;
      pushHistory({ size: sizeRef.current, cells: cellsRef.current });
      applyCells(floodFill(cellsRef.current, sizeRef.current, x, y, fillColor));
      return;
    }
    // 펜/지우개: 우클릭은 지우개로 쓴다.
    if (e.button === 2 || tool === 'eraser') {
      strokeRef.current = {
        last: cell,
        snapshot: { size: sizeRef.current, cells: cellsRef.current },
        painted: true,
      };
      paintAt(x, y, null);
      return;
    }
    if (!canPaintWith(color)) return;
    strokeRef.current = {
      last: cell,
      snapshot: { size: sizeRef.current, cells: cellsRef.current },
      painted: true,
    };
    paintAt(x, y, color);
  }

  function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (pinchRef.current && pointersRef.current.size === 2) {
      const [a, b] = [...pointersRef.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchRef.current.dist > 0) {
        zoomTo(pinchRef.current.zoom * (dist / pinchRef.current.dist));
      }
      return;
    }
    if (panRef.current) {
      const viewport = viewportRef.current;
      if (viewport) {
        viewport.scrollLeft = panRef.current.scrollL - (e.clientX - panRef.current.startX);
        viewport.scrollTop = panRef.current.scrollT - (e.clientY - panRef.current.startY);
      }
      return;
    }
    const cell = cellAt(e.clientX, e.clientY);
    setHover(cell);
    const stroke = strokeRef.current;
    if (!stroke || !cell) return;
    const erasing = tool === 'eraser' || (e.buttons & 2) !== 0;
    if (!erasing && !canPaintWith(color)) return;
    const from = stroke.last ?? cell;
    for (const [x, y] of lineCells(from[0], from[1], cell[0], cell[1])) {
      paintAt(x, y, erasing ? null : color);
    }
    stroke.last = cell;
  }

  function endPointer(e: React.PointerEvent<HTMLCanvasElement>) {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    panRef.current = null;
    const stroke = strokeRef.current;
    if (stroke) {
      // 획이 실제로 그림을 바꿨을 때만 실행취소 기록에 남긴다.
      const changed =
        stroke.snapshot.cells.length !== cellsRef.current.length ||
        stroke.snapshot.cells.some((c, i) => c !== cellsRef.current[i]);
      if (stroke.painted && changed) {
        pushHistory(stroke.snapshot);
      }
      strokeRef.current = null;
    }
  }

  function changeSize(next: CustomCharacterSize) {
    if (next === size) return;
    pushHistory({ size, cells });
    applyCells(resampleCells(cells, size, next));
    setSize(next);
    setHover(null);
    if (next < size && colored > 0) {
      props.onNotice('도트를 큼직하게 바꿨어요. 세밀한 부분은 줄어들 수 있어요(실행취소 가능).');
    }
  }

  async function run(action: 'save' | 'apply' | 'share') {
    const encoded = encodeCharacter(name, size, cells);
    if (!encoded.ok) {
      setError(encoded.reason);
      return;
    }
    setError(null);
    setBusy(action);
    try {
      if (action === 'share') await props.onShare(encoded.data);
      else await props.onSave(encoded.data, action === 'apply');
      // 저장/등록이 끝나면 작업 중 그림 표시를 지운다.
      saveEditorDraft(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장하지 못했어요. 잠시 뒤에 다시 해주세요.');
    } finally {
      setBusy(null);
    }
  }

  const previewData = useMemo<CustomCharacterData | null>(() => {
    if (colored === 0 || used.length > CUSTOM_PALETTE_MAX) return null;
    const encoded = encodeCharacter(name.trim() || '미리보기', size, cells);
    return encoded.ok ? encoded.data : null;
  }, [name, size, cells, colored, used.length]);

  const isEdit = props.origin.kind === 'mine' || props.origin.kind === 'local';

  return (
    <div
      className="dot-editor"
      tabIndex={0}
      aria-label="도트 에디터"
      onKeyDown={(e) => {
        const target = e.target as HTMLElement;
        if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;
        if (e.code === 'Space') {
          spaceRef.current = true;
          e.preventDefault();
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
          e.preventDefault();
          if (e.shiftKey) redo();
          else undo();
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
          e.preventDefault();
          redo();
        }
      }}
      onKeyUp={(e) => {
        if (e.code === 'Space') spaceRef.current = false;
      }}
    >
      {props.origin.note && <p className="hint block editor-note">{props.origin.note}</p>}

      <div className="editor-name-row">
        <input
          className="text-input"
          value={name}
          maxLength={20}
          placeholder="캐릭터 이름 (1~20자)"
          aria-label="캐릭터 이름"
          onChange={(e) => setName(e.target.value)}
        />
        <span className="char-count">{[...name].length}/20</span>
      </div>

      <div className="editor-size-row" role="radiogroup" aria-label="도트 크기">
        {SIZE_OPTIONS.map((opt) => (
          <button
            key={opt.size}
            type="button"
            role="radio"
            aria-checked={size === opt.size}
            className={`editor-size-btn${size === opt.size ? ' picked' : ''}`}
            onClick={() => changeSize(opt.size)}
          >
            <strong>{opt.label}</strong>
            <span>{opt.desc}</span>
          </button>
        ))}
      </div>
      <p className="hint block">
        도트가 작을수록(격자가 클수록) 정교하게 그릴 수 있어요. 크기를 바꿔도 그림 모양은 유지돼요.
      </p>

      <div className="editor-tools" role="toolbar" aria-label="그리기 도구">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={tool === t.id}
            aria-label={`${t.label} — ${t.hint}`}
            title={`${t.label} — ${t.hint}`}
            className={`editor-tool-btn${tool === t.id ? ' picked' : ''}`}
            onClick={() => setTool(t.id)}
          >
            <LineIcon name={t.icon} size={20} />
            <span>{t.label}</span>
          </button>
        ))}
        <button
          type="button"
          aria-pressed={symmetry}
          aria-label="좌우 대칭으로 그리기"
          title="좌우 대칭으로 그리기"
          className={`editor-tool-btn${symmetry ? ' picked' : ''}`}
          onClick={() => setSymmetry((v) => !v)}
        >
          <LineIcon name="flip" size={20} />
          <span>대칭</span>
        </button>
      </div>

      <div className="editor-zoom-row">
        <button
          type="button"
          className="editor-icon-btn"
          aria-label="축소"
          disabled={zoom <= 1}
          onClick={() => zoomTo(zoom / 1.5)}
        >
          <LineIcon name="zoomOut" size={19} />
        </button>
        <input
          type="range"
          className="slider editor-zoom-slider"
          aria-label="확대 정도"
          min={1}
          max={MAX_ZOOM}
          step={0.1}
          value={zoom}
          onChange={(e) => zoomTo(Number(e.target.value))}
        />
        <button
          type="button"
          className="editor-icon-btn"
          aria-label="확대"
          disabled={zoom >= MAX_ZOOM}
          onClick={() => zoomTo(zoom * 1.5)}
        >
          <LineIcon name="zoomIn" size={19} />
        </button>
        <span className="editor-zoom-label">{Math.round(zoom * 100)}%</span>
        <button type="button" className="text-btn" onClick={() => zoomTo(1)}>
          화면에 맞추기
        </button>
        <button
          type="button"
          className="editor-icon-btn"
          aria-label="실행취소"
          disabled={undoRef.current.length === 0}
          onClick={undo}
        >
          <LineIcon name="undo" size={19} />
        </button>
        <button
          type="button"
          className="editor-icon-btn"
          aria-label="다시 실행"
          disabled={redoRef.current.length === 0}
          onClick={redo}
        >
          <LineIcon name="redo" size={19} />
        </button>
      </div>

      <div
        className="editor-viewport"
        ref={viewportRef}
        style={{ maxHeight: fitPx + 4 }}
      >
        <canvas
          ref={canvasRef}
          className={`editor-canvas tool-${tool}`}
          style={{ width: canvasPx, height: canvasPx }}
          aria-label={`${size}×${size} 도트 캔버스. 눌러서 도트를 찍어요.`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endPointer}
          onPointerCancel={endPointer}
          onPointerLeave={() => setHover(null)}
          onContextMenu={(e) => e.preventDefault()}
        />
      </div>
      <p className="hint block editor-pos" aria-live="polite">
        {hover
          ? `위치 ${hover[0] + 1}, ${hover[1] + 1} · 도트 ${colored}개 · 색 ${used.length}/${CUSTOM_PALETTE_MAX}개`
          : `도트 ${colored}개 · 색 ${used.length}/${CUSTOM_PALETTE_MAX}개 · 두 손가락으로 확대·이동, 이동 도구로 끌어 옮겨요`}
      </p>

      <div className="editor-palette">
        <div className="editor-current-color">
          <span
            className="editor-current-swatch"
            style={{ background: color }}
            aria-hidden="true"
          />
          <span>
            <strong>{tool === 'eraser' ? '지우개' : color}</strong>
            <span className="hint block">
              {replaceTarget
                ? `${replaceTarget} 색을 바꿀 새 색을 골라 주세요`
                : '아래에서 색을 고르거나 직접 만들어요'}
            </span>
          </span>
          {replaceTarget && (
            <button type="button" className="text-btn" onClick={() => setReplaceTarget(null)}>
              교체 취소
            </button>
          )}
        </div>

        <span className="cell-label">기본 색상</span>
        <div className="editor-swatches" role="radiogroup" aria-label="기본 색상">
          {BASE_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={color === c}
              aria-label={`색상 ${c}`}
              className={`editor-swatch${color === c ? ' picked' : ''}`}
              style={{ background: c }}
              onClick={() => pickColor(c)}
            />
          ))}
        </div>

        <span className="cell-label">직접 색 만들기</span>
        <div className="editor-custom-color-row">
          <label className="editor-color-input-wrap">
            <input
              type="color"
              aria-label="커스텀 색상 고르기"
              value={color.toLowerCase()}
              onChange={(e) => pickColor(e.target.value)}
            />
            <span>색 고르기</span>
          </label>
          <input
            className="text-input editor-hex-input"
            value={hexDraft}
            aria-label="색상 코드 (#RRGGBB)"
            placeholder="#RRGGBB"
            maxLength={7}
            onChange={(e) => {
              setHexDraft(e.target.value);
              const normalized = normalizeHexColor(e.target.value);
              if (normalized) pickColor(normalized);
            }}
          />
        </div>

        {recentColors.length > 0 && (
          <>
            <span className="cell-label">최근 쓴 색</span>
            <div className="editor-swatches">
              {recentColors.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`최근 색상 ${c}`}
                  className={`editor-swatch${color === c ? ' picked' : ''}`}
                  style={{ background: c }}
                  onClick={() => pickColor(c)}
                />
              ))}
            </div>
          </>
        )}

        {used.length > 0 && (
          <>
            <span className="cell-label">그림에 쓴 색 ({used.length}/{CUSTOM_PALETTE_MAX})</span>
            <div className="editor-swatches">
              {used.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`그림에 쓴 색 ${c} 고르기`}
                  className={`editor-swatch${color === c ? ' picked' : ''}${replaceTarget === c ? ' replace-target' : ''}`}
                  style={{ background: c }}
                  onClick={() => pickColor(c)}
                />
              ))}
            </div>
            {used.includes(color) && !replaceTarget && (
              <button
                type="button"
                className="text-btn editor-replace-btn"
                onClick={() => setReplaceTarget(color)}
              >
                {color} 색을 다른 색으로 한 번에 교체하기
              </button>
            )}
          </>
        )}
      </div>

      <div className="editor-sub-actions">
        <button
          type="button"
          className="sub-btn"
          disabled={colored === 0}
          onClick={() => {
            pushHistory({ size, cells });
            applyCells(flipCellsHorizontal(cells, size));
          }}
        >
          <LineIcon name="flip" size={16} /> 좌우 뒤집기
        </button>
        <button
          type="button"
          className="sub-btn"
          aria-pressed={showGrid}
          onClick={() => setShowGrid((v) => !v)}
        >
          <LineIcon name="grid" size={16} /> 격자 {showGrid ? '끄기' : '켜기'}
        </button>
        <button
          type="button"
          className="sub-btn danger"
          disabled={colored === 0}
          onClick={() => {
            if (!window.confirm('그림을 전부 지울까요? 실행취소로 되돌릴 수 있어요.')) return;
            pushHistory({ size, cells });
            applyCells(emptyCells(size));
          }}
        >
          <LineIcon name="trash" size={16} /> 전부 지우기
        </button>
      </div>

      <div className={`editor-preview${previewDark ? ' dark' : ''}`}>
        <div className="editor-preview-head">
          <span className="cell-label">미리보기</span>
          <button
            type="button"
            className="text-btn"
            aria-pressed={previewDark}
            onClick={() => setPreviewDark((v) => !v)}
          >
            {previewDark ? '밝은 배경으로' : '어두운 배경으로'}
          </button>
        </div>
        {previewData ? (
          <div className="editor-preview-row">
            <span className="editor-preview-item">
              <Character bare label={previewData.name} size={112} custom={previewData} swirl={false} />
              <span className="hint">크게</span>
            </span>
            <span className="editor-preview-item">
              <Character bare label={previewData.name} size={56} custom={previewData} swirl />
              <span className="nameplate stage-nameplate">{previewData.name} · 나</span>
              <span className="hint">무대 크기</span>
            </span>
            <span className="editor-preview-item">
              <Character bare label={previewData.name} size={28} custom={previewData} swirl={false} />
              <span className="hint">작게</span>
            </span>
          </div>
        ) : (
          <p className="hint">도트를 찍으면 실제 크기로 보여드려요.</p>
        )}
      </div>

      {error && (
        <p className="hint block editor-error" role="alert">
          {error}
        </p>
      )}

      <div className="editor-save-actions">
        <button
          type="button"
          className="primary wide"
          disabled={busy !== null}
          onClick={() => void run('apply')}
        >
          {busy === 'apply'
            ? '적용 중…'
            : isEdit
              ? '수정하고 내 캐릭터로 적용'
              : '저장하고 내 캐릭터로 적용'}
        </button>
        <button
          type="button"
          className="sub-btn wide"
          disabled={busy !== null}
          onClick={() => void run('save')}
        >
          {busy === 'save' ? '저장 중…' : isEdit ? '수정만 저장' : '내 캐릭터로만 저장'}
        </button>
        {props.origin.canShare && (
          <>
            <button
              type="button"
              className="sub-btn wide"
              disabled={busy !== null}
              onClick={() => void run('share')}
            >
              <LineIcon name="share" size={16} />{' '}
              {busy === 'share' ? '등록 중…' : '공유판에 등록하기'}
            </button>
            <p className="hint block">
              공유판에 올리면 <strong>심사 대기</strong> 상태가 돼요. 심사를 통과하기 전에는
              다른 사람에게 보이지 않고, 통과하면 랭킹·좋아요 대상이 돼요. 내 캐릭터로
              저장·적용하는 건 심사 없이 바로 돼요.
              {!props.loggedIn && ' 공유판 등록은 로그인해야 해요.'}
            </p>
          </>
        )}
        {!props.loggedIn && (
          <p className="hint block">
            로그인 없이도 만들고 적용할 수 있어요. 지금 저장하면 이 기기에만 남아요.
          </p>
        )}
      </div>
    </div>
  );
}
