// 시즌 무늬: 누적 한 땀 기준 단계별 방석 무늬 변화 (MASTER_PLAN §3.4).
// 시즌은 날짜가 아니라 누적 한 땀 기준이며 마감·빈칸·남은 수·만료가 없다.
// 무늬는 땀 수에서 결정적으로 생성한다(랜덤 금지). 남은 땀 수 숫자는 어디에도 표시하지 않는다.

export interface StitchMark {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface SeasonPattern {
  /** 0(아직 없음) ~ 6 단계. 변화 지점 1·3·5·8·11·14땀 */
  stage: number;
  /** 방석 테두리 색 */
  borderColor: string;
  /** 실 색 — 봉인 카드 끈과 같은 색 계열 */
  threadColor: string;
  /** 수놓아진 실 자국 (viewBox 96×96 좌표, 몸통 아래쪽 호를 따라 결정적으로 배치) */
  marks: StitchMark[];
  /** 단계 이름(숫자·남은 수 없음) */
  label: string;
}

const STAGE_THRESHOLDS = [1, 3, 5, 8, 11, 14] as const;

const STAGES: { borderColor: string; threadColor: string; label: string }[] = [
  { borderColor: '#2F2A26', threadColor: '#B08968', label: '아직 조용한 방석' },
  { borderColor: '#4A3F33', threadColor: '#B08968', label: '첫 실이 지나간 방석' },
  { borderColor: '#315C4D', threadColor: '#7A9B76', label: '연두 실이 모이는 방석' },
  { borderColor: '#284C3F', threadColor: '#5F8A6B', label: '무늬가 자리를 잡는 방석' },
  { borderColor: '#3E5C76', threadColor: '#7FA3BC', label: '하늘 실이 섞인 방석' },
  { borderColor: '#5B4A68', threadColor: '#9B86B8', label: '저녁빛이 도는 방석' },
  { borderColor: '#7A4A3A', threadColor: '#C08552', label: '한 시즌을 보낸 방석' },
];

/** 한 시즌 무늬에 그리는 실 자국 최대 수. 그 이상 쌓여도 무늬는 완성된 채 유지된다. */
export const MAX_MARKS = 14;

export function seasonStage(stitches: number): number {
  let stage = 0;
  for (const t of STAGE_THRESHOLDS) {
    if (stitches >= t) stage += 1;
  }
  return stage;
}

/**
 * 실 자국 좌표. 몸통 아래 호(중심 48,84 부근)를 따라 황금각 간격으로 흩뿌리되
 * 같은 땀 수에서는 항상 같은 무늬가 나온다. i번째 자국은 i+1땀째에 나타난다.
 */
export function stitchMarks(stitches: number): StitchMark[] {
  const count = Math.max(0, Math.min(Math.floor(stitches), MAX_MARKS));
  const marks: StitchMark[] = [];
  for (let i = 0; i < count; i++) {
    const angle = Math.PI * (0.15 + 0.7 * ((i * 0.6180339887) % 1));
    const radius = 17 + (i % 3) * 4.5;
    const cx = 48 + Math.cos(angle) * radius;
    const cy = 80 - Math.sin(angle) * radius * 0.42;
    const tilt = ((i * 37) % 50) - 25;
    const rad = (tilt * Math.PI) / 180;
    const half = 2.6;
    marks.push({
      x1: round(cx - Math.cos(rad) * half),
      y1: round(cy - Math.sin(rad) * half),
      x2: round(cx + Math.cos(rad) * half),
      y2: round(cy + Math.sin(rad) * half),
    });
  }
  return marks;
}

function round(n: number): number {
  return Math.round(n * 10) / 10;
}

export function seasonPattern(stitches: number): SeasonPattern {
  const stage = seasonStage(stitches);
  const spec = STAGES[stage];
  return {
    stage,
    borderColor: spec.borderColor,
    threadColor: spec.threadColor,
    marks: stitchMarks(stitches),
    label: spec.label,
  };
}
