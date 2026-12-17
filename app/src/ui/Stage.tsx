// 첫 화면 무대 — Sidey식 가장자리 무대의 모바일판.
// 나 + 현재 그룹의 데모 친구들이 아래 가장자리를 걸어 다닌다. 데모 친구는
// 실제 사람이 아니며 이름표 "데모" 배지와 안내 문구로 항상 구분한다.
// 채팅은 이 기기 안에서만 오간다(서버 없음): 내 말풍선 → 입력 중 표시 →
// 데모 친구의 문맥 답장. 기록은 최근 3일만 로컬에 남는다.
// 말풍선 겹침 방지: 자동 일상 말풍선은 무대가 비어 있을 때만 최대 1개 뜨고,
// 내 채팅·답장·입력 중이 뜨면 떠 있던 자동 말풍선은 숨기고 차례를 미룬다.
// 입력 중·답장은 한 번에 하나씩만, 가까우면 위로 비켜준다(domain/chat.ts).
// 상호작용: 탭=활동, 길게 누르기=콕 찌르기/말랑공/크게 인사 메뉴,
// 더블탭=크게 인사, 드래그=위치 이동. 개수·기록은 무대에 나오지 않는다.
import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from 'react';
import {
  bubbleDurationMs,
  bubbleLifts,
  canShowAmbientBubble,
  demoReply,
  type BubbleOrigin,
} from '../domain/chat';
import { Character, type CharacterPose } from './Character';
import {
  PRESENCE_LABEL,
  STICKERS,
  loadChat,
  playPop,
  saveChat,
  type ChatEntry,
  type DemoFriend,
  type Prefs,
  type Presence,
} from './prefs';

type Mode = 'walk' | 'idle' | 'doze' | 'sleep';
type BubbleKind = 'chat' | 'activity' | 'sticker' | 'photo' | 'typing';

interface Bubble {
  kind: BubbleKind;
  /** ambient(자동 일상)만 다른 말풍선과 겹치지 않게 양보한다. */
  origin: BubbleOrigin;
  text: string;
  image?: string;
}

interface ActorDef {
  id: string;
  name: string;
  demo: boolean;
  color: string;
  variant: Prefs['variant'];
  baseSize: number;
  presence: Presence;
  activityText: string;
  chats: string[];
  statusEmoji: string;
  startX: number;
  startDir: 1 | -1;
  startMode: Mode;
  speed: number;
  lane: number;
}

interface ActorRuntime {
  x: number;
  dir: 1 | -1;
  mode: Mode;
  modeUntil: number;
  bubble: Bubble | null;
  bubbleUntil: number;
  nextChatAt: number;
  hop: number;
  squashUntil: number;
  greetUntil: number;
  laneOffset: number;
  dragging: boolean;
}

interface ActorView {
  mode: Mode;
  dir: 1 | -1;
  bubble: Bubble | null;
  hop: number;
  squash: boolean;
  greet: boolean;
  presence: Presence;
}

const MIN_X = 10;
const MAX_X = 87;
const POKE_REACTIONS = ['앗, 간지러워요', '콕! 받았어요', '옆에 있어요, 걱정 마요'];
const BALL_REACTIONS = ['말랑공 맞았어요!', '앗, 말랑해요', '다시 던져봐요'];
const PHOTO_REPLIES = ['사진 잘 봤어요 · 데모', '옆자리에서 같이 봤어요 · 데모'];
const STICKER_REPLIES = ['🫶', '🌿 옆자리 지킬게요', '☕ 한 모금 어때요?'];

function rand(min: number, max: number) {
  return min + Math.random() * (max - min);
}
function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

/** 시간대별 무대 테마 (stageTheme가 auto일 때). */
export function themeForHour(hour: number): string {
  if (hour >= 5 && hour < 8) return 'sunset';
  if (hour >= 8 && hour < 17) return 'cream';
  if (hour >= 17 && hour < 20) return 'sunset';
  return 'night';
}

export interface StageProps {
  prefs: Prefs;
  swirl: boolean;
  activityShare: boolean;
  myLabel: string;
  myColor: string;
  stitches: number;
  members: DemoFriend[];
  groupName: string;
}

export function Stage(props: StageProps) {
  const { prefs } = props;

  const tableau: { x: number; dir: 1 | -1; mode: Mode; speed: number; lane: number }[] = [
    { x: 46, dir: -1, mode: 'walk', speed: 3.0, lane: 27 },
    { x: 69, dir: 1, mode: 'doze', speed: 2.7, lane: 45 },
    { x: 86, dir: -1, mode: 'sleep', speed: 2.5, lane: 29 },
    { x: 60, dir: 1, mode: 'idle', speed: 2.9, lane: 26 },
  ];

  const myActivity = (() => {
    const lines: string[] = [];
    lines.push(
      props.activityShare
        ? `${prefs.statusEmoji} ${prefs.statusMessage || '옆자리를 지키는 중'}`
        : '활동 비공개',
    );
    if (prefs.musicShare && prefs.musicTitle.trim()) lines.push(`♪ ${prefs.musicTitle.trim()}`);
    if (prefs.presence !== 'online') lines.push(PRESENCE_LABEL[prefs.presence]);
    return lines.join('\n');
  })();

  const defs: ActorDef[] = [
    {
      id: 'me',
      name: props.myLabel,
      demo: false,
      color: props.myColor,
      variant: prefs.variant,
      baseSize: 104,
      presence: prefs.presence,
      activityText: myActivity,
      chats: ['오늘도 한 칸이면 돼요', '결정은 미루고, 옆자리는 지킨다'],
      statusEmoji: prefs.statusEmoji,
      startX: 17,
      startDir: 1,
      startMode: 'walk',
      speed: 3.4,
      lane: 36,
    },
    ...props.members.map((f, i): ActorDef => {
      const t = tableau[i] ?? tableau[0];
      const lines = [`${f.statusEmoji} ${f.statusMessage}`, `${f.activity} · 데모`];
      if (f.music) lines.push(`♪ ${f.music}`);
      return {
        id: `demo-${f.name}`,
        name: f.name,
        demo: true,
        color: f.color,
        variant: f.variant,
        baseSize: 90,
        presence: f.presence,
        activityText: lines.join('\n'),
        chats: f.chats,
        statusEmoji: f.statusEmoji,
        startX: t.x,
        startDir: t.dir,
        startMode: f.presence === 'offline' ? 'sleep' : f.presence === 'away' ? 'doze' : t.mode,
        speed: t.speed,
        lane: t.lane,
      };
    }),
  ];

  const stageRef = useRef<HTMLDivElement>(null);
  const nodeRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const runtimeRef = useRef<ActorRuntime[] | null>(null);
  if (runtimeRef.current === null) {
    const now = performance.now();
    runtimeRef.current = defs.map((d, i) => ({
      x: d.startX,
      dir: d.startDir,
      mode: d.startMode,
      modeUntil: now + rand(7, 12) * 1000,
      bubble:
        i === 1 && !prefs.quietMode
          ? { kind: 'chat' as const, origin: 'ambient' as const, text: d.chats[0] }
          : null,
      bubbleUntil: i === 1 ? now + 7000 : 0,
      nextChatAt: now + rand(12, 20) * 1000 + i * 5000,
      hop: 0,
      squashUntil: 0,
      greetUntil: 0,
      laneOffset: 0,
      dragging: false,
    }));
  }

  const [views, setViews] = useState<ActorView[]>(() =>
    runtimeRef.current!.map((a, i) => ({
      mode: a.mode,
      dir: a.dir,
      bubble: a.bubble,
      hop: a.hop,
      squash: false,
      greet: false,
      presence: defs[i].presence,
    })),
  );
  const viewKeyRef = useRef('');
  const [draft, setDraft] = useState('');
  const [showStickers, setShowStickers] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [history, setHistory] = useState<ChatEntry[]>(() => loadChat());
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const [ball, setBall] = useState<{ from: number; to: number; key: number } | null>(null);
  const timersRef = useRef<number[]>([]);
  // 데모 답장은 한 번에 하나씩만: 입력 중 표시와 답장이 겹쳐 뜨지 않게 줄 세운다.
  const replyQueueRef = useRef<
    { replyText: () => string; kind: ChatEntry['kind'] }[]
  >([]);
  const replyBusyRef = useRef(false);
  const lastInteractRef = useRef(performance.now());
  const pressRef = useRef<{
    index: number;
    startX: number;
    startY: number;
    moved: boolean;
    longFired: boolean;
    timer: number;
  } | null>(null);
  const lastTapRef = useRef<{ index: number; at: number }>({ index: -1, at: 0 });
  const suppressClickRef = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const historyScrollRef = useRef<HTMLDivElement>(null);

  // raf 루프가 최신 props를 읽도록 ref에 보관한다.
  const liveRef = useRef({ defs, prefs });
  liveRef.current = { defs, prefs };

  useEffect(() => {
    const timers = timersRef.current;
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, []);

  useEffect(() => {
    if (showHistory && historyScrollRef.current) {
      historyScrollRef.current.scrollTop = historyScrollRef.current.scrollHeight;
    }
  }, [showHistory, history.length]);

  function later(fn: () => void, ms: number) {
    timersRef.current.push(window.setTimeout(fn, ms));
  }

  function sound(kind: 'send' | 'receive' | 'poke' | 'ball') {
    const p = liveRef.current.prefs;
    if (p.bubbleSound && !p.quietMode) playPop(p.soundVolume, kind);
  }

  /** 말풍선을 띄우고 실제 표시 시간(ms, 배율 적용)을 돌려준다. */
  function showBubble(i: number, bubble: Bubble, durationMs: number): number {
    const now = performance.now();
    if (bubble.origin !== 'ambient') {
      // 내 채팅·답장·입력 중·상호작용이 뜨면 떠 있던 자동 일상 말풍선은
      // 숨기고, 대화가 끝난 직후 바로 다시 뜨지 않게 다음 차례를 미룬다.
      runtimeRef.current!.forEach((other, j) => {
        if (j !== i && other.bubble?.origin === 'ambient') {
          other.bubble = null;
          other.nextChatAt = Math.max(other.nextChatAt, now + rand(8, 14) * 1000);
        }
      });
    }
    const actor = runtimeRef.current![i];
    const appliedMs = durationMs * liveRef.current.prefs.bubbleDurationScale;
    actor.bubble = bubble;
    actor.bubbleUntil = now + appliedMs;
    viewKeyRef.current = '';
    return appliedMs;
  }

  function addHistory(entry: Omit<ChatEntry, 'id' | 'at'>) {
    const full: ChatEntry = {
      ...entry,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      at: Date.now(),
    };
    setHistory((prev) => saveChat([...prev, full]));
  }

  /**
   * 데모 친구 답장: 입력 중 표시(…) 후 문맥 답장. 오프라인이면 답장 없음.
   * 빠르게 여러 번 보내도 입력 중 표시와 답장은 한 번에 하나씩만 뜬다.
   * 앞 답장 말풍선이 사라진 뒤에야 다음 입력 중 표시가 시작된다.
   */
  function scheduleReply(replyText: () => string, kind: ChatEntry['kind'] = 'text') {
    if (liveRef.current.prefs.presence === 'offline') return;
    replyQueueRef.current.push({ replyText, kind });
    runNextReply();
  }

  function runNextReply() {
    if (replyBusyRef.current) return;
    const next = replyQueueRef.current.shift();
    if (!next) return;
    const { defs: liveDefs, prefs: p } = liveRef.current;
    const candidates =
      p.presence === 'offline'
        ? []
        : liveDefs
            .map((d, i) => ({ d, i }))
            .filter(({ d }) => d.demo && d.presence === 'online');
    if (candidates.length === 0) {
      replyQueueRef.current = [];
      return;
    }
    replyBusyRef.current = true;
    const { d: friend, i: friendIndex } = pick(candidates);
    later(() => {
      showBubble(friendIndex, { kind: 'typing', origin: 'typing', text: '…' }, 2600);
    }, 650);
    later(
      () => {
        const text = next.replyText();
        const isSticker = STICKERS.includes(text);
        const shownMs = showBubble(
          friendIndex,
          { kind: isSticker ? 'sticker' : 'chat', origin: 'reply', text },
          bubbleDurationMs(text),
        );
        runtimeRef.current![friendIndex].hop += 1;
        sound('receive');
        addHistory({
          from: friend.name,
          mine: false,
          kind: isSticker ? 'sticker' : next.kind === 'photo' ? 'text' : 'text',
          text,
        });
        later(() => {
          replyBusyRef.current = false;
          runNextReply();
        }, shownMs);
      },
      rand(1700, 2600),
    );
  }

  function sendText(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    lastInteractRef.current = performance.now();
    showBubble(0, { kind: 'chat', origin: 'mine', text }, bubbleDurationMs(text));
    runtimeRef.current![0].hop += 1;
    sound('send');
    addHistory({ from: '나', mine: true, kind: 'text', text });
    scheduleReply(() => demoReply(text));
  }

  function sendSticker(sticker: string) {
    setShowStickers(false);
    lastInteractRef.current = performance.now();
    showBubble(0, { kind: 'sticker', origin: 'mine', text: sticker }, 3200);
    runtimeRef.current![0].hop += 1;
    sound('send');
    addHistory({ from: '나', mine: true, kind: 'sticker', text: sticker });
    scheduleReply(() => pick(STICKER_REPLIES));
  }

  async function sendPhoto(file: File) {
    const dataUrl = await downscaleImage(file).catch(() => null);
    if (!dataUrl) return;
    lastInteractRef.current = performance.now();
    showBubble(0, { kind: 'photo', origin: 'mine', text: '사진', image: dataUrl }, 6500);
    runtimeRef.current![0].hop += 1;
    sound('send');
    addHistory({ from: '나', mine: true, kind: 'photo', text: dataUrl });
    scheduleReply(() => pick(PHOTO_REPLIES), 'photo');
  }

  /* ── 상호작용 ─────────────────────────────────────────────────── */

  function poke(i: number) {
    const actor = runtimeRef.current![i];
    actor.squashUntil = performance.now() + 550;
    actor.hop += 1;
    if (actor.mode === 'sleep' || actor.mode === 'doze') {
      actor.mode = 'idle';
      actor.modeUntil = performance.now() + 3500;
    }
    showBubble(
      i,
      { kind: 'chat', origin: 'interaction', text: i === 0 ? '콕!' : pick(POKE_REACTIONS) },
      2600,
    );
    sound('poke');
    setMenuFor(null);
  }

  function greet(i: number) {
    const actor = runtimeRef.current![i];
    actor.greetUntil = performance.now() + 1500;
    actor.hop += 1;
    if (actor.mode === 'sleep' || actor.mode === 'doze') {
      actor.mode = 'idle';
      actor.modeUntil = performance.now() + 3500;
    }
    showBubble(
      i,
      { kind: 'chat', origin: 'interaction', text: i === 0 ? '안녕! 👋' : '안녕하세요! 👋' },
      3000,
    );
    sound('receive');
    setMenuFor(null);
  }

  function throwBall(to: number) {
    setMenuFor(null);
    const from = to === 0 ? 1 : 0;
    if (!runtimeRef.current![from]) return;
    setBall({ from, to, key: Date.now() });
    sound('ball');
  }

  function ballLanded(to: number) {
    setBall(null);
    const actor = runtimeRef.current![to];
    actor.squashUntil = performance.now() + 600;
    actor.hop += 1;
    if (actor.mode === 'sleep' || actor.mode === 'doze') {
      actor.mode = 'idle';
      actor.modeUntil = performance.now() + 3500;
    }
    showBubble(
      to,
      {
        kind: 'chat',
        origin: 'interaction',
        text: to === 0 ? '말랑공 받았어요!' : pick(BALL_REACTIONS),
      },
      2800,
    );
    sound('poke');
  }

  function tapActor(i: number) {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    lastInteractRef.current = performance.now();
    const now = performance.now();
    const last = lastTapRef.current;
    if (last.index === i && now - last.at < 380) {
      lastTapRef.current = { index: -1, at: 0 };
      greet(i);
      return;
    }
    lastTapRef.current = { index: i, at: now };
    const actor = runtimeRef.current![i];
    showBubble(i, { kind: 'activity', origin: 'interaction', text: defs[i].activityText }, 3400);
    actor.hop += 1;
    if (actor.mode === 'sleep' || actor.mode === 'doze') {
      actor.mode = 'idle';
      actor.modeUntil = now + 3000;
    }
  }

  function onPointerDown(i: number, e: PointerEvent<HTMLButtonElement>) {
    lastInteractRef.current = performance.now();
    const timer = window.setTimeout(() => {
      if (pressRef.current && !pressRef.current.moved) {
        pressRef.current.longFired = true;
        suppressClickRef.current = true;
        setMenuFor(i);
        if (navigator.vibrate) navigator.vibrate(12);
      }
    }, 460);
    pressRef.current = {
      index: i,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      longFired: false,
      timer,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onPointerMove(i: number, e: PointerEvent<HTMLButtonElement>) {
    const press = pressRef.current;
    if (!press || press.index !== i) return;
    const dx = e.clientX - press.startX;
    const dy = e.clientY - press.startY;
    if (!press.moved && Math.hypot(dx, dy) > 12) {
      press.moved = true;
      window.clearTimeout(press.timer);
      runtimeRef.current![i].dragging = true;
      setMenuFor(null);
    }
    if (press.moved) {
      const rect = stageRef.current?.getBoundingClientRect();
      if (!rect) return;
      const actor = runtimeRef.current![i];
      actor.x = Math.min(MAX_X, Math.max(MIN_X, ((e.clientX - rect.left) / rect.width) * 100));
      actor.laneOffset = Math.min(150, Math.max(-6, -dy));
      actor.dir = dx >= 0 ? 1 : -1;
      lastInteractRef.current = performance.now();
    }
  }

  function onPointerUp(i: number) {
    const press = pressRef.current;
    if (!press || press.index !== i) return;
    window.clearTimeout(press.timer);
    if (press.moved) {
      suppressClickRef.current = true;
      const actor = runtimeRef.current![i];
      actor.dragging = false;
      actor.mode = 'idle';
      actor.modeUntil = performance.now() + 4000;
      // 내려놓으면 바닥으로 스르륵 돌아온다.
      const settle = () => {
        actor.laneOffset *= 0.82;
        if (Math.abs(actor.laneOffset) > 1) requestAnimationFrame(settle);
        else actor.laneOffset = 0;
      };
      requestAnimationFrame(settle);
    }
    pressRef.current = null;
  }

  /* ── 무대 루프 ────────────────────────────────────────────────── */

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let last = performance.now();

    const nextMode = (actor: ActorRuntime, def: ActorDef): { mode: Mode; seconds: number } => {
      if (def.presence === 'offline') return { mode: 'sleep', seconds: 30 };
      if (def.presence === 'away') {
        return actor.mode === 'doze'
          ? { mode: 'sleep', seconds: rand(8, 13) }
          : { mode: 'doze', seconds: rand(7, 11) };
      }
      switch (actor.mode) {
        case 'walk':
          if (def.demo && Math.random() < 0.28) return { mode: 'doze', seconds: rand(5, 8) };
          return Math.random() < 0.55
            ? { mode: 'idle', seconds: rand(2.5, 4.5) }
            : { mode: 'walk', seconds: rand(6, 11) };
        case 'idle':
          if (def.demo && Math.random() < 0.22) return { mode: 'doze', seconds: rand(5, 8) };
          return { mode: 'walk', seconds: rand(6, 11) };
        case 'doze':
          return Math.random() < 0.5
            ? { mode: 'sleep', seconds: rand(8, 13) }
            : { mode: 'walk', seconds: rand(6, 10) };
        case 'sleep':
          return Math.random() < 0.5
            ? { mode: 'idle', seconds: rand(2.5, 4) }
            : { mode: 'walk', seconds: rand(6, 11) };
      }
    };

    const frame = (now: number) => {
      const dt = Math.min(now - last, 50) / 1000;
      last = now;
      const actors = runtimeRef.current!;
      const { defs: liveDefs, prefs: p } = liveRef.current;
      const stageWidth = stageRef.current?.clientWidth ?? 390;

      // 자동 자리 비움: 내 상태가 온라인이고 오래 만지지 않으면 졸기 시작한다.
      const autoAway =
        p.presence === 'online' &&
        p.awayMinutes > 0 &&
        now - lastInteractRef.current > p.awayMinutes * 60_000;

      // 만료된 말풍선을 먼저 치워야 자동 말풍선 차례 판단이 정확하다.
      actors.forEach((actor) => {
        if (actor.bubble && now >= actor.bubbleUntil) actor.bubble = null;
      });
      // 가까이 있는 말풍선끼리는 우선순위 낮은 쪽을 위로 비켜준다.
      const lifts = bubbleLifts(
        actors.map((actor) => ({ x: actor.x, origin: actor.bubble?.origin ?? null })),
      );

      actors.forEach((actor, i) => {
        const def = liveDefs[i];
        if (!def) return;
        const presence: Presence =
          i === 0 && autoAway ? 'away' : def.presence;

        if (!actor.dragging) {
          if (presence === 'offline' && actor.mode !== 'sleep') {
            actor.mode = 'sleep';
            actor.modeUntil = now + 30_000;
          } else if (presence === 'away' && actor.mode === 'walk') {
            actor.mode = 'doze';
            actor.modeUntil = now + rand(7, 11) * 1000;
          } else if (now >= actor.modeUntil) {
            const next = nextMode(actor, { ...def, presence });
            if (next.mode === 'walk' && actor.mode !== 'walk' && Math.random() < 0.4) {
              actor.dir = actor.dir === 1 ? -1 : 1;
            }
            actor.mode = next.mode;
            actor.modeUntil = now + next.seconds * 1000;
          }

          if (actor.mode === 'walk' && !reduced) {
            actor.x += actor.dir * def.speed * dt;
            if (actor.x <= MIN_X) {
              actor.x = MIN_X;
              actor.dir = 1;
            } else if (actor.x >= MAX_X) {
              actor.x = MAX_X;
              actor.dir = -1;
            }
          }
        }

        if (
          !p.quietMode &&
          !actor.bubble &&
          presence === 'online' &&
          (actor.mode === 'walk' || actor.mode === 'idle') &&
          now >= actor.nextChatAt
        ) {
          if (canShowAmbientBubble(actors.map((a) => a.bubble?.origin ?? null))) {
            // 무대가 비어 있을 때만: 자동 말풍선은 동시에 최대 1개.
            actor.bubble = { kind: 'chat', origin: 'ambient', text: pick(def.chats) };
            actor.bubbleUntil = now + 3800 * p.bubbleDurationScale;
            actor.nextChatAt = now + rand(14, 26) * 1000;
          } else {
            // 내 채팅·답장·입력 중이나 다른 자동 말풍선이 떠 있으면 미룬다.
            actor.nextChatAt = now + rand(4, 9) * 1000;
          }
        }

        // 서로 겹쳐 서지 않게 살짝 밀어낸다 (드래그 중 제외).
        if (!actor.dragging) {
          actors.forEach((other, j) => {
            if (j === i || other.dragging) return;
            const gap = actor.x - other.x;
            if (Math.abs(gap) < 18 && Math.abs(def.lane - liveDefs[j].lane) < 16) {
              actor.x += (gap >= 0 ? 1 : -1) * (18 - Math.abs(gap)) * dt * 2.4;
              actor.x = Math.min(MAX_X, Math.max(MIN_X, actor.x));
            }
          });
        }

        const node = nodeRefs.current[i];
        if (node) {
          node.style.left = `${actor.x}%`;
          node.style.bottom = `${def.lane + actor.laneOffset}px`;
          node.style.zIndex = actor.dragging ? '9' : actor.bubble ? '6' : def.demo ? '2' : '3';
          const centerPx = (actor.x / 100) * stageWidth;
          const halfBubble = 94;
          const shift = Math.max(
            8 - (centerPx - halfBubble),
            Math.min(0, stageWidth - 8 - (centerPx + halfBubble)),
          );
          node.style.setProperty('--bubble-shift', `${shift}px`);
          node.style.setProperty('--bubble-lift', `${lifts[i] ?? 0}px`);
          const halfPlate = 62;
          const plateShift = Math.max(
            6 - (centerPx - halfPlate),
            Math.min(0, stageWidth - 6 - (centerPx + halfPlate)),
          );
          node.style.setProperty('--plate-shift', `${plateShift}px`);
        }
        (actor as ActorRuntime & { presenceNow?: Presence }).presenceNow = presence;
      });

      const key = actors
        .map(
          (a) =>
            `${a.mode}|${a.dir}|${a.bubble?.kind ?? ''}:${a.bubble?.text ?? ''}|${a.hop}|${
              now < a.squashUntil ? 1 : 0
            }|${now < a.greetUntil ? 1 : 0}|${
              (a as ActorRuntime & { presenceNow?: Presence }).presenceNow ?? ''
            }`,
        )
        .join(';');
      if (key !== viewKeyRef.current) {
        viewKeyRef.current = key;
        setViews(
          actors.map((a) => ({
            mode: a.mode,
            dir: a.dir,
            bubble: a.bubble,
            hop: a.hop,
            squash: now < a.squashUntil,
            greet: now < a.greetUntil,
            presence:
              (a as ActorRuntime & { presenceNow?: Presence }).presenceNow ?? 'online',
          })),
        );
      }
      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  const stageTheme =
    prefs.stageTheme === 'auto' ? themeForHour(new Date().getHours()) : prefs.stageTheme;
  const menuActor = menuFor !== null ? runtimeRef.current![menuFor] : null;

  return (
    <div
      className="stage-wrap"
      data-bubble-theme={prefs.bubbleTheme}
      style={
        {
          '--bubble-scale': prefs.bubbleScale,
          '--bubble-opacity': prefs.bubbleOpacity,
        } as React.CSSProperties
      }
    >
      <div
        className="stage-scene"
        data-stage-theme={stageTheme}
        ref={stageRef}
        aria-label="옆자리 무대"
        style={{ opacity: prefs.stageOpacity }}
        onPointerDown={(e) => {
          lastInteractRef.current = performance.now();
          if (e.target === e.currentTarget) setMenuFor(null);
        }}
      >
        <div className="stage-sky" aria-hidden="true">
          <span className="stage-sun" />
          <span className="stage-cloud cloud-a" />
          <span className="stage-cloud cloud-b" />
          <span className="stage-stars" />
        </div>
        <div className="stage-arch arch-a" aria-hidden="true" />
        <div className="stage-arch arch-b" aria-hidden="true" />
        <div className="stage-lamp" aria-hidden="true"><i /></div>
        <div className="stage-shelf" aria-hidden="true"><i /><i /><i /></div>
        <div className="stage-plant" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
        <span className="stage-caption">
          {props.groupName} · 데모 친구와 함께 있어요
          {prefs.quietMode && <em className="quiet-badge">조용히</em>}
        </span>
        <div className="stage-rug" aria-hidden="true" />
        <div className="stage-floor" aria-hidden="true" />

        {ball && (
          <Ball
            key={ball.key}
            fromX={runtimeRef.current![ball.from].x}
            toX={runtimeRef.current![ball.to].x}
            stageRef={stageRef}
            onLanded={() => ballLanded(ball.to)}
          />
        )}

        {defs.map((def, i) => {
          const view = views[i] ?? {
            mode: def.startMode,
            dir: def.startDir,
            bubble: null,
            hop: 0,
            squash: false,
            greet: false,
            presence: def.presence,
          };
          const size = Math.round(def.baseSize * prefs.characterScale);
          const pose: CharacterPose = view.mode;
          return (
            <button
              key={def.id}
              type="button"
              ref={(el) => {
                nodeRefs.current[i] = el;
              }}
              className={`actor${view.presence === 'offline' ? ' actor-offline' : ''}`}
              style={{ left: `${def.startX}%`, bottom: def.lane, zIndex: def.demo ? 2 : 3 }}
              aria-label={
                def.demo
                  ? `${def.name} (데모 친구, ${PRESENCE_LABEL[view.presence]}), 눌러서 활동 보기, 길게 눌러서 상호작용`
                  : `${def.name} (${PRESENCE_LABEL[view.presence]}), 눌러서 활동 보기, 길게 눌러서 상호작용`
              }
              onClick={() => tapActor(i)}
              onPointerDown={(e) => onPointerDown(i, e)}
              onPointerMove={(e) => onPointerMove(i, e)}
              onPointerUp={() => onPointerUp(i)}
              onPointerCancel={() => onPointerUp(i)}
              onContextMenu={(e) => e.preventDefault()}
            >
              {view.bubble && (
                <span
                  className={`stage-bubble bubble-${view.bubble.kind}`}
                  data-bubble-origin={view.bubble.origin}
                >
                  {view.bubble.kind === 'photo' && view.bubble.image ? (
                    <img src={view.bubble.image} alt="보낸 사진" />
                  ) : view.bubble.kind === 'typing' ? (
                    <span className="typing-dots" aria-label="입력 중">
                      <i />
                      <i />
                      <i />
                    </span>
                  ) : (
                    view.bubble.text
                  )}
                </span>
              )}
              {view.mode === 'sleep' && (
                <span className="zzz" aria-hidden="true">
                  <i>Z</i>
                  <i>z</i>
                  <i>z</i>
                </span>
              )}
              <span className="actor-flip" style={{ transform: `scaleX(${view.dir})` }}>
                <span key={view.hop} className={`actor-hop${view.hop ? ' hop' : ''}`}>
                  <span
                    className={`actor-body mode-${view.mode}${view.squash ? ' squash' : ''}${
                      view.greet ? ' greet' : ''
                    }`}
                  >
                    <Character
                      bare
                      label={def.name}
                      size={size}
                      bodyColor={def.color}
                      variant={def.variant}
                      swirl={props.swirl}
                      stitches={def.demo ? 0 : props.stitches}
                      pose={pose}
                    />
                  </span>
                </span>
              </span>
              {prefs.showNameplate && (
                <span className="nameplate stage-nameplate">
                  <span
                    className={`presence-dot presence-${view.presence}`}
                    aria-hidden="true"
                  />
                  {def.name}
                  {def.demo && <em className="demo-badge">데모</em>}
                </span>
              )}
            </button>
          );
        })}

        {menuFor !== null && menuActor && (
          <div
            className="actor-menu"
            style={{ left: `${Math.min(78, Math.max(22, menuActor.x))}%` }}
            role="menu"
            aria-label={`${defs[menuFor].name} 상호작용`}
          >
            <button type="button" onClick={() => poke(menuFor)}>
              👉 콕 찌르기
            </button>
            <button type="button" onClick={() => throwBall(menuFor)}>
              🫧 말랑공 던지기
            </button>
            <button type="button" onClick={() => greet(menuFor)}>
              👋 크게 인사
            </button>
          </div>
        )}
      </div>

      {showHistory && (
        <div className="chat-history" ref={historyScrollRef} aria-label="최근 대화 기록">
          <p className="chat-history-note">
            최근 3일 기록 · 이 기기에만 저장돼요. 친구는 데모라 실제 전송은 없어요.
          </p>
          {history.length === 0 ? (
            <p className="hint">아직 대화가 없어요. 아래 입력창으로 짧게 말해보세요.</p>
          ) : (
            history.map((entry) => (
              <div key={entry.id} className={`history-row${entry.mine ? ' mine' : ''}`}>
                <span className="history-from">
                  {entry.mine ? '나' : `${entry.from} · 데모`}
                </span>
                {entry.kind === 'photo' ? (
                  <img className="history-photo" src={entry.text} alt="보낸 사진" />
                ) : (
                  <span className={`history-text${entry.kind === 'sticker' ? ' sticker' : ''}`}>
                    {entry.text}
                  </span>
                )}
                <span className="history-time">{formatTime(entry.at)}</span>
              </div>
            ))
          )}
        </div>
      )}

      {showStickers && (
        <div className="sticker-row" aria-label="스티커 보내기">
          {STICKERS.map((s) => (
            <button key={s} type="button" className="sticker-btn" onClick={() => sendSticker(s)}>
              {s}
            </button>
          ))}
        </div>
      )}

      <form className="chat-bar" onSubmit={sendText}>
        <button
          type="button"
          className="chat-icon-btn"
          aria-label="사진 보내기 (이 기기에서만 미리보기)"
          onClick={() => fileRef.current?.click()}
        >
          <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true">
            <rect x="3" y="5" width="18" height="14" rx="3" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <circle cx="9" cy="10" r="1.8" fill="currentColor" />
            <path d="M5 17l4.5-4 3.5 3 3-2.5L20 17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          </svg>
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void sendPhoto(file);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          className={`chat-icon-btn${showStickers ? ' active' : ''}`}
          aria-label="스티커 보내기"
          aria-expanded={showStickers}
          onClick={() => setShowStickers((v) => !v)}
        >
          <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true">
            <circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <circle cx="9" cy="10" r="1.15" fill="currentColor" />
            <circle cx="15" cy="10" r="1.15" fill="currentColor" />
            <path d="M8.5 14.5c1 1.4 2.2 2 3.5 2s2.5-.6 3.5-2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </button>
        <input
          className="chat-input"
          value={draft}
          maxLength={80}
          placeholder={
            prefs.presence === 'offline'
              ? '오프라인이에요. 말풍선만 이 기기에 남아요'
              : '옆자리에게 짧게 말하기'
          }
          aria-label="메시지 입력"
          onChange={(e) => setDraft(e.target.value)}
          onFocus={() => {
            lastInteractRef.current = performance.now();
          }}
        />
        <button
          type="button"
          className={`chat-icon-btn${showHistory ? ' active' : ''}`}
          aria-label="최근 기록 보기"
          aria-expanded={showHistory}
          onClick={() => setShowHistory((v) => !v)}
        >
          <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true">
            <path d="M4 6h16M4 12h16M4 18h10" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
          </svg>
        </button>
        <button type="submit" className="chat-send" disabled={!draft.trim()} aria-label="보내기">
          <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">
            <path d="M12 19V6M6.5 11.5L12 6l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </form>
      <p className="hint stage-hint">
        탭 활동 · 길게 눌러 콕/말랑공 · 더블탭 인사 · 끌어서 이동
      </p>
    </div>
  );
}

/** 말랑공: 포물선으로 날아가 맞는다. */
function Ball(props: {
  fromX: number;
  toX: number;
  stageRef: React.RefObject<HTMLDivElement | null>;
  onLanded: () => void;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const landedRef = useRef(false);
  useEffect(() => {
    const el = ref.current;
    const stage = props.stageRef.current;
    if (!el || !stage) return;
    const w = stage.clientWidth;
    const fromPx = (props.fromX / 100) * w;
    const toPx = (props.toX / 100) * w;
    const dx = toPx - fromPx;
    const anim = el.animate(
      [
        { transform: 'translate(0, 0) scale(1)' },
        { transform: `translate(${dx * 0.5}px, -118px) scale(1.08)`, offset: 0.52 },
        { transform: `translate(${dx}px, -6px) scale(0.92, 0.78)`, offset: 0.92 },
        { transform: `translate(${dx}px, 0) scale(1)` },
      ],
      { duration: 680, easing: 'cubic-bezier(.3,.6,.4,1)' },
    );
    anim.onfinish = () => {
      if (!landedRef.current) {
        landedRef.current = true;
        props.onLanded();
      }
    };
    return () => anim.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <span
      ref={ref}
      className="soft-ball"
      style={{ left: `calc(${props.fromX}% - 13px)` }}
      aria-hidden="true"
    />
  );
}

function formatTime(at: number): string {
  const d = new Date(at);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return sameDay ? `${hh}:${mm}` : `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
}

/** 사진을 말풍선 크기로 줄인 dataURL로 만든다. 기기 밖으로 나가지 않는다. */
function downscaleImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const max = 360;
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const context = canvas.getContext('2d');
      if (!context) return reject(new Error('canvas'));
      context.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('image'));
    };
    img.src = url;
  });
}
