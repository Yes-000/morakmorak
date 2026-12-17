// 첫 화면 무대 — 작은 방석 캐릭터들이 화면 아래 가장자리를 걸어 다닌다.
// 나 + 데모 친구 3명(서연/지호/민준). 데모 친구는 실제 사람이 아니며,
// 이름표의 "데모" 배지와 활동 말풍선의 "· 데모"로 항상 구분한다.
// 활동 표시는 평소 숨김 — 캐릭터를 탭했을 때만 말풍선으로 잠깐 뜬다.
// 개수·기록은 무대에 어떤 형태로도 나오지 않는다.
import { useEffect, useRef, useState } from 'react';
import { DEMO_FRIENDS } from '../domain/model';
import { Character, type CharacterPose } from './Character';

type Mode = 'walk' | 'idle' | 'doze' | 'sleep';

interface ActorDef {
  id: string;
  name: string;
  demo: boolean;
  color: string;
  size: number;
  activity: string; // 탭했을 때만 보이는 활동 말풍선
  chats: string[]; // 가끔 자동으로 뜨는 일상 말풍선 (개수 없음)
  startX: number; // 무대 너비 대비 % (중심 기준)
  startDir: 1 | -1;
  startMode: Mode;
  speed: number; // %/초
  lane: number; // 바닥에서의 높이(px) — 겹칠 때 깊이감
}

interface ActorRuntime {
  x: number;
  dir: 1 | -1;
  mode: Mode;
  modeUntil: number;
  bubble: string | null;
  bubbleKind: 'chat' | 'activity' | null;
  bubbleUntil: number;
  nextChatAt: number;
  hop: number;
}

interface ActorView {
  mode: Mode;
  dir: 1 | -1;
  bubble: string | null;
  bubbleKind: 'chat' | 'activity' | null;
  hop: number;
}

const FRIEND_ACTIVITIES: Record<string, string> = {
  서연: 'Chrome 하는 중 · 데모',
  지호: 'VS Code 하는 중 · 데모',
  민준: '음악 듣는 중 · 데모',
};

const FRIEND_CHATS: Record<string, string[]> = {
  서연: ['점심 먹고 물 먼저 마셨어요', '오늘 한 칸 지켰어요', '옆자리 비어 있어요, 앉아요'],
  지호: ['3분만 같이 앉아 있어요', '흔들리면 여기 와요', '오늘도 돌아왔어요'],
  민준: ['메신저만 켜놨어요', '천천히 가도 돼요', '한 땀 수놓는 중'],
};

const MIN_X = 9;
const MAX_X = 88;

function rand(min: number, max: number) {
  return min + Math.random() * (max - min);
}

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

/** 다음 상태와 지속 시간(초). 데모 친구는 걷기→쉬기→졸기→잠자기 순환, 나는 걷기/쉬기만. */
function nextMode(actor: ActorRuntime, demo: boolean): { mode: Mode; seconds: number } {
  switch (actor.mode) {
    case 'walk':
      if (demo && Math.random() < 0.3) return { mode: 'doze', seconds: rand(5, 8) };
      return Math.random() < 0.55
        ? { mode: 'idle', seconds: rand(2.5, 4.5) }
        : { mode: 'walk', seconds: rand(6, 11) };
    case 'idle':
      if (demo && Math.random() < 0.25) return { mode: 'doze', seconds: rand(5, 8) };
      return { mode: 'walk', seconds: rand(6, 11) };
    case 'doze':
      return Math.random() < 0.55
        ? { mode: 'sleep', seconds: rand(8, 13) }
        : { mode: 'walk', seconds: rand(6, 10) };
    case 'sleep':
      return Math.random() < 0.5
        ? { mode: 'idle', seconds: rand(2.5, 4) }
        : { mode: 'walk', seconds: rand(6, 11) };
  }
}

export function Stage(props: {
  swirl: boolean;
  myLabel: string;
  myColor: string;
  stitches: number;
}) {
  const defs: ActorDef[] = [
    {
      id: 'me',
      name: props.myLabel,
      demo: false,
      color: props.myColor,
      size: 92,
      activity: '옆자리를 지키는 중',
      chats: ['오늘도 한 칸이면 돼요', '결정은 미루고, 옆자리는 지킨다'],
      startX: 18,
      startDir: 1,
      startMode: 'walk',
      speed: 3.4,
      lane: 37,
    },
    ...DEMO_FRIENDS.map((f, i): ActorDef => {
      const tableau: { x: number; dir: 1 | -1; mode: Mode; speed: number; lane: number }[] = [
        { x: 47, dir: -1, mode: 'walk', speed: 3.0, lane: 30 }, // 서연: 걸으며 말풍선
        { x: 71, dir: 1, mode: 'doze', speed: 2.7, lane: 39 }, // 지호: 졸기
        { x: 87, dir: -1, mode: 'sleep', speed: 2.5, lane: 32 }, // 민준: 잠자기
      ];
      const t = tableau[i] ?? tableau[0];
      return {
        id: `demo-${f.name}`,
        name: f.name,
        demo: true,
        color: f.cushionColor,
        size: 80,
        activity: FRIEND_ACTIVITIES[f.name] ?? '옆자리를 지키는 중 · 데모',
        chats: FRIEND_CHATS[f.name] ?? ['옆자리를 지키는 중'],
        startX: t.x,
        startDir: t.dir,
        startMode: t.mode,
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
      modeUntil: now + (d.startMode === 'walk' ? rand(7, 11) : rand(6, 10)) * 1000,
      // 첫 화면에서 말풍선이 바로 보이도록 서연이 먼저 한마디 한다.
      bubble: i === 1 ? d.chats[0] : null,
      bubbleKind: i === 1 ? ('chat' as const) : null,
      bubbleUntil: i === 1 ? now + 7000 : 0,
      nextChatAt: now + rand(10, 18) * 1000 + i * 4000,
      hop: 0,
    }));
  }

  const [views, setViews] = useState<ActorView[]>(() =>
    runtimeRef.current!.map((a) => ({
      mode: a.mode,
      dir: a.dir,
      bubble: a.bubble,
      bubbleKind: a.bubbleKind,
      hop: a.hop,
    })),
  );
  const viewKeyRef = useRef('');

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let last = performance.now();

    const frame = (now: number) => {
      const dt = Math.min(now - last, 50) / 1000;
      last = now;
      const actors = runtimeRef.current!;
      const stageWidth = stageRef.current?.clientWidth ?? 390;

      actors.forEach((actor, i) => {
        const def = defs[i];

        if (now >= actor.modeUntil) {
          const next = nextMode(actor, def.demo);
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

        if (actor.bubble && now >= actor.bubbleUntil) {
          actor.bubble = null;
          actor.bubbleKind = null;
        }
        // 가끔 일상 말풍선 — 깨어 있고, 다른 말풍선이 없을 때만.
        if (
          !actor.bubble &&
          (actor.mode === 'walk' || actor.mode === 'idle') &&
          now >= actor.nextChatAt
        ) {
          actor.bubble = pick(def.chats);
          actor.bubbleKind = 'chat';
          actor.bubbleUntil = now + 3600;
          actor.nextChatAt = now + rand(12, 22) * 1000;
        }

        const node = nodeRefs.current[i];
        if (node) {
          node.style.left = `${actor.x}%`;
          // 말풍선이 무대 밖으로 잘리지 않게 중심에서 밀어준다.
          const centerPx = (actor.x / 100) * stageWidth;
          const halfBubble = 78;
          const shift = Math.max(
            6 - (centerPx - halfBubble),
            Math.min(0, stageWidth - 6 - (centerPx + halfBubble)),
          );
          node.style.setProperty('--bubble-shift', `${shift}px`);
        }
      });

      const key = actors
        .map((a) => `${a.mode}|${a.dir}|${a.bubble ?? ''}|${a.hop}`)
        .join(';');
      if (key !== viewKeyRef.current) {
        viewKeyRef.current = key;
        setViews(
          actors.map((a) => ({
            mode: a.mode,
            dir: a.dir,
            bubble: a.bubble,
            bubbleKind: a.bubbleKind,
            hop: a.hop,
          })),
        );
      }
      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // defs는 렌더마다 새로 만들지만 시작값만 쓰므로 한 번만 돌린다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function tapActor(i: number) {
    const actor = runtimeRef.current![i];
    actor.bubble = defs[i].activity;
    actor.bubbleKind = 'activity';
    actor.bubbleUntil = performance.now() + 2800;
    actor.hop += 1;
    if (actor.mode === 'sleep' || actor.mode === 'doze') {
      // 눌러서 깨우면 잠깐 앉아 있다가 다시 걷는다.
      actor.mode = 'idle';
      actor.modeUntil = performance.now() + 3000;
    }
    viewKeyRef.current = '';
  }

  return (
    <div className="stage-scene" ref={stageRef} aria-label="옆자리 무대">
      <div className="stage-arch arch-a" aria-hidden="true" />
      <div className="stage-arch arch-b" aria-hidden="true" />
      <span className="stage-caption">데모 친구와 함께 있어요</span>
      <div className="stage-floor" aria-hidden="true" />
      {defs.map((def, i) => {
        const view = views[i];
        const pose: CharacterPose = view.mode;
        return (
          <button
            key={def.id}
            type="button"
            ref={(el) => {
              nodeRefs.current[i] = el;
            }}
            className="actor"
            style={{ left: `${def.startX}%`, bottom: def.lane, zIndex: def.demo ? 2 : 3 }}
            aria-label={
              def.demo
                ? `${def.name} (데모 친구), 눌러서 활동 보기`
                : `${def.name}, 눌러서 활동 보기`
            }
            onClick={() => tapActor(i)}
          >
            {view.bubble && (
              <span className={`stage-bubble ${view.bubbleKind ?? 'chat'}`}>{view.bubble}</span>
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
                <span className={`actor-body mode-${view.mode}`}>
                  <Character
                  bare
                  label={def.name}
                  size={def.size}
                  bodyColor={def.demo ? def.color : props.myColor}
                  swirl={props.swirl}
                  stitches={def.demo ? 0 : props.stitches}
                    pose={pose}
                  />
                </span>
              </span>
            </span>
            <span className="nameplate stage-nameplate">
              {def.name}
              {def.demo && <em className="demo-badge">데모</em>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
