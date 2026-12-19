// 무대 스냅샷 카드: 장면을 canvas로 그려 PNG로 저장한다.
// 개수·페이스메이커는 계획(snapshotPlan)에서 명시 선택한 경우에만
// 호출 쪽이 캐릭터/문구로 넘긴다. 기본 카드에는 둘 다 없다.

import type { CharacterKind } from '../shared/desktopSettings';
import { SEASON_LABEL, seasonOf } from '../shared/residents';
import { buildSprite } from './pixelArt';

export interface SnapshotCharacter {
  name: string;
  kind: CharacterKind;
  color: string;
  bubble?: string | null;
  /** 요즘의 나(명시 포함 시): 김 없음 */
  pacemaker?: boolean;
}

const SEASON_BG: Record<string, [string, string]> = {
  spring: ['#FDF3EC', '#F6D9E2'],
  summer: ['#EFFAF4', '#BFE3D8'],
  autumn: ['#FBF3E4', '#EBC7A8'],
  winter: ['#F2F6FB', '#D7E2EE'],
};

export function drawSnapshotCard(
  characters: SnapshotCharacter[],
  now: Date,
  countText: string | null,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 540;
  const g = canvas.getContext('2d');
  if (!g) return canvas;
  const season = seasonOf(now);
  const [top, bottom] = SEASON_BG[season];
  const grad = g.createLinearGradient(0, 0, 0, canvas.height);
  grad.addColorStop(0, top);
  grad.addColorStop(1, bottom);
  g.fillStyle = grad;
  g.fillRect(0, 0, canvas.width, canvas.height);

  g.fillStyle = 'rgba(64,50,44,0.75)';
  g.font = '700 30px sans-serif';
  g.fillText('UnM', 44, 62);
  g.font = '500 19px sans-serif';
  g.fillStyle = 'rgba(64,50,44,0.55)';
  g.fillText(
    `${now.getMonth() + 1}월 ${now.getDate()}일 · ${SEASON_LABEL[season]}의 무대`,
    44,
    94,
  );
  if (countText) {
    g.font = '700 22px sans-serif';
    g.fillStyle = 'rgba(64,50,44,0.8)';
    g.fillText(countText, 44, 130);
  }

  const groundY = 452;
  g.strokeStyle = 'rgba(64,50,44,0.25)';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(36, groundY + 8);
  g.lineTo(canvas.width - 36, groundY + 8);
  g.stroke();

  const list = characters.slice(0, 7);
  const slot = (canvas.width - 120) / Math.max(1, list.length);
  list.forEach((c, i) => {
    const cx = 60 + slot * i + slot / 2;
    const sprite = buildSprite(c.kind, {
      bodyColor: c.color,
      eyes: 'open',
      walkFrame: null,
      steam: !c.pacemaker,
    });
    const scale = 5;
    const w = sprite.width * scale;
    const h = sprite.height * scale;
    const x = cx - w / 2;
    const y = groundY - h;
    for (const run of sprite.runs) {
      g.fillStyle = run.color;
      g.fillRect(x + run.x * scale, y + run.y * scale, run.w * scale, scale);
    }
    if (c.bubble) {
      g.font = '600 18px sans-serif';
      const tw = Math.min(240, g.measureText(c.bubble).width + 28);
      const bx = Math.max(16, Math.min(canvas.width - tw - 16, cx - tw / 2));
      const by = Math.max(110, y - 58);
      g.fillStyle = 'rgba(255,253,248,0.95)';
      g.beginPath();
      g.roundRect(bx, by, tw, 40, 14);
      g.fill();
      g.fillStyle = '#40322c';
      g.textAlign = 'center';
      g.fillText(c.bubble.slice(0, 24), bx + tw / 2, by + 26, tw - 16);
      g.textAlign = 'left';
    }
    g.font = '700 18px sans-serif';
    const nameW = g.measureText(c.name).width + 24;
    g.fillStyle = 'rgba(40,36,32,0.72)';
    g.beginPath();
    g.roundRect(cx - nameW / 2, groundY + 18, nameW, 32, 16);
    g.fill();
    g.fillStyle = '#fffdf8';
    g.textAlign = 'center';
    g.fillText(c.name, cx, groundY + 40);
    g.textAlign = 'left';
  });
  return canvas;
}

export function downloadSnapshot(canvas: HTMLCanvasElement, now: Date): void {
  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  a.download = `unm-${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}.png`;
  a.click();
}
