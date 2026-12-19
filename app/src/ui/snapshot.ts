// 무대 스냅샷 카드 (PLAN_ADDITIONS 2-5).
// 무대 장면을 이미지로 저장/공유한다. 개수·페이스메이커는 기본 제외이고,
// 포함은 사용자가 명시적으로 고른 경우에만 그린다.
import { escapeHtml } from '../domain/guest';
import { SEASON_DECOR, type Season } from '../domain/stageLife';
import {
  PIXEL_ALPHABET,
  desaturatedCharacter,
  normalizeCustomCharacterData,
  type CustomCharacterData,
} from '../domain/customCharacter';

export interface SnapshotCharacter {
  name: string;
  color: string;
  x: number; // 0..100 (%)
  bubble?: string | null;
  /** 요즘의 나(채도 낮음+점선 이름표)인지. 포함 선택 시에만 넘어온다. */
  pacemaker?: boolean;
  /** 자체 도트 캐릭터. 있으면 둥근 몸통 대신 실제 도트를 그린다. */
  custom?: CustomCharacterData | null;
}

export interface SnapshotOptions {
  characters: SnapshotCharacter[];
  season: Season;
  dark: boolean;
  /** 명시 선택한 경우에만 개수 한 줄을 넣는다. */
  countLine?: string | null;
}

/** 스냅샷에 들어갈 텍스트 목록(테스트·확인용). 기본은 이름·말풍선뿐이다. */
export function snapshotTexts(options: SnapshotOptions): string[] {
  const texts: string[] = [];
  for (const c of options.characters) {
    texts.push(escapeHtml(c.name));
    if (c.bubble) texts.push(escapeHtml(c.bubble));
  }
  if (options.countLine) texts.push(escapeHtml(options.countLine));
  return texts;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** 무대 장면을 canvas에 그린다. 픽셀 캐릭터는 둥근 몸통+눈으로 단순화한다. */
export function drawSnapshot(canvas: HTMLCanvasElement, options: SnapshotOptions): void {
  const W = 880;
  const H = 560;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const decor = SEASON_DECOR[options.season];
  ctx.fillStyle = options.dark ? '#26232b' : decor.tint;
  ctx.fillRect(0, 0, W, H);
  ctx.font = '44px sans-serif';
  ctx.fillText(decor.prop, 36, 72);
  ctx.fillStyle = options.dark ? '#f2ede6' : '#33302b';
  ctx.font = '700 30px sans-serif';
  ctx.fillText('UnM 옆자리', 96, 66);

  const groundY = H - 120;
  ctx.strokeStyle = options.dark ? '#453f52' : '#e4dad0';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(32, groundY + 74);
  ctx.lineTo(W - 32, groundY + 74);
  ctx.stroke();

  for (const c of options.characters) {
    const cx = 70 + (c.x / 100) * (W - 140);
    const bodyW = 92;
    const bodyH = 76;
    const bx = cx - bodyW / 2;
    const by = groundY - bodyH + 40;
    if (c.bubble) {
      ctx.font = '600 24px sans-serif';
      const text = c.bubble.slice(0, 24);
      const tw = ctx.measureText(text).width + 36;
      ctx.fillStyle = '#fffdf8';
      roundRect(ctx, cx - tw / 2, by - 74, tw, 46, 16);
      ctx.fill();
      ctx.fillStyle = '#2b2b28';
      ctx.textAlign = 'center';
      ctx.fillText(text, cx, by - 42);
      ctx.textAlign = 'left';
    }
    const custom = c.custom ? normalizeCustomCharacterData(c.custom) : null;
    if (custom) {
      // 자체 도트 캐릭터는 실제 그림 그대로 그린다(페이스메이커는 채도 낮춤).
      const shown = c.pacemaker ? desaturatedCharacter(custom) : custom;
      const px = bodyW / shown.size;
      const top = by + bodyH - bodyW;
      for (let i = 0; i < shown.pixels.length; i += 1) {
        const ch = shown.pixels[i];
        if (ch === '.') continue;
        const fill = shown.palette[PIXEL_ALPHABET.indexOf(ch)];
        if (!fill) continue;
        ctx.fillStyle = fill;
        ctx.fillRect(
          bx + (i % shown.size) * px,
          top + Math.floor(i / shown.size) * px,
          px + 0.5,
          px + 0.5,
        );
      }
    } else {
      ctx.fillStyle = c.color;
      roundRect(ctx, bx, by, bodyW, bodyH, 26);
      ctx.fill();
      ctx.strokeStyle = '#40322c';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.fillStyle = '#342824';
      ctx.beginPath();
      ctx.arc(cx - 16, by + 34, 5, 0, Math.PI * 2);
      ctx.arc(cx + 16, by + 34, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    // 김 한 줄(전원 동일, 개수와 무관). 페이스메이커는 그리지 않는다.
    if (!c.pacemaker) {
      ctx.strokeStyle = '#bec4cd';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(cx, by - 12);
      ctx.quadraticCurveTo(cx - 8, by - 26, cx, by - 38);
      ctx.stroke();
    }
    // 이름표. 페이스메이커는 점선 테두리.
    ctx.font = '700 23px sans-serif';
    const name = c.name.slice(0, 16);
    const nw = ctx.measureText(name).width + 34;
    ctx.fillStyle = '#40322c';
    roundRect(ctx, cx - nw / 2, groundY + 52, nw, 40, 20);
    ctx.fill();
    if (c.pacemaker) {
      ctx.strokeStyle = '#fffdf8';
      ctx.setLineDash([6, 5]);
      ctx.lineWidth = 2.5;
      roundRect(ctx, cx - nw / 2 + 3, groundY + 55, nw - 6, 34, 17);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.fillStyle = '#fffdf8';
    ctx.textAlign = 'center';
    ctx.fillText(name, cx, groundY + 80);
    ctx.textAlign = 'left';
  }

  if (options.countLine) {
    ctx.fillStyle = options.dark ? '#b3aa9f' : '#6f675e';
    ctx.font = '600 24px sans-serif';
    ctx.fillText(options.countLine.slice(0, 48), 36, H - 28);
  }
}

/** PNG로 저장하거나, 가능하면 공유 시트로 넘긴다. */
export async function saveSnapshot(options: SnapshotOptions): Promise<'shared' | 'saved'> {
  const canvas = document.createElement('canvas');
  drawSnapshot(canvas, options);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/png'),
  );
  if (!blob) throw new Error('snapshot failed');
  const file = new File([blob], 'unm-stage.png', { type: 'image/png' });
  const nav = navigator as Navigator & {
    canShare?: (data: { files: File[] }) => boolean;
    share?: (data: { files: File[]; title: string }) => Promise<void>;
  };
  if (nav.canShare?.({ files: [file] }) && nav.share) {
    await nav.share({ files: [file], title: 'UnM 옆자리' });
    return 'shared';
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'unm-stage.png';
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'saved';
}
