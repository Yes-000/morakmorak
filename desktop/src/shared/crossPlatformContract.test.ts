// 웹(app/)과 데스크톱(desktop/)이 각자 들고 있는 같은 규격 상수가
// 어긋나지 않게 지키는 계약 테스트.
//
// 두 코드는 이미 서로 다르게 자란 구현이라 파일을 합치면 동작이
// 바뀐다(예: 주민 반응 문구, 상호작용 이벤트 모양). 그래서 병합 대신
// "같아야 하는 값"만 여기서 고정한다. 한쪽만 바꾸면 이 테스트가
// 깨지므로, 규격을 바꿀 때는 양쪽을 함께 바꿔야 한다.
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ATTACHMENT_MAX_BYTES } from './attachment';
import { CHAT_HISTORY_MAX } from './chat';
import { CUSTOM_PALETTE_MAX } from './customCharacter';
import { GROUP_CAPACITY, GROUP_VISIBLE_LIMIT } from './groupCode';
import { INTERACTION_OUTBOX_CAP } from './interaction';
import { NICKNAME_MAX_LENGTH } from './nickname';
import { OFFLINE_IDLE_MS } from './presence';
import {
  COUNTER_COOLDOWN_MS,
  PACE_MAX_OFFSET_UNITS,
  PACE_MIN_RECORDED_DAYS,
  PACE_POSTURE_HYSTERESIS,
  PACE_RETIRE_ZERO_DAYS,
  PACE_WINDOW_DAYS,
} from './quit';
import { INVITE_TTL_MS } from './social';

const appSrc = path.join(__dirname, '..', '..', '..', 'app', 'src');

function appConstant(file: string, name: string): number {
  const text = readFileSync(path.join(appSrc, file), 'utf-8');
  const match = text.match(
    new RegExp(`export const ${name} = ([0-9_.*\\s]+);`),
  );
  if (!match) throw new Error(`${file}에서 ${name}를 찾지 못했어요`);
  // "24 * 60 * 60 * 1000" 같은 산술식만 허용한다.
  const expr = match[1].trim();
  if (!/^[0-9_.\s*]+$/.test(expr)) {
    throw new Error(`${name} 값이 단순 산술식이 아니에요: ${expr}`);
  }
  return Function(`return (${expr.replace(/_/g, '')})`)() as number;
}

describe('웹/데스크톱 공유 규격', () => {
  it('그룹 정원·표시 상한이 같다', () => {
    expect(appConstant('ui/groupLogic.ts', 'MAX_GROUP_MEMBERS')).toBe(
      GROUP_CAPACITY,
    );
    expect(appConstant('ui/groupLogic.ts', 'MAX_VISIBLE_GROUPS')).toBe(
      GROUP_VISIBLE_LIMIT,
    );
  });

  it('초대·상호작용·닉네임·첨부 상한이 같다', () => {
    expect(appConstant('domain/model.ts', 'INVITE_TTL_MS')).toBe(INVITE_TTL_MS);
    expect(appConstant('domain/interaction.ts', 'INTERACTION_OUTBOX_CAP')).toBe(
      INTERACTION_OUTBOX_CAP,
    );
    expect(appConstant('ui/stageRules.ts', 'NICKNAME_MAX')).toBe(
      NICKNAME_MAX_LENGTH,
    );
    expect(appConstant('ui/stageRules.ts', 'ATTACHMENT_MAX_BYTES')).toBe(
      ATTACHMENT_MAX_BYTES,
    );
  });

  it('감연 카운터·페이스메이커 규격이 같다', () => {
    expect(appConstant('domain/model.ts', 'PRESS_COOLDOWN_MS')).toBe(
      COUNTER_COOLDOWN_MS,
    );
    expect(appConstant('domain/model.ts', 'PACE_WINDOW_DAYS')).toBe(
      PACE_WINDOW_DAYS,
    );
    expect(appConstant('domain/model.ts', 'PACE_MIN_DAYS')).toBe(
      PACE_MIN_RECORDED_DAYS,
    );
    expect(appConstant('domain/model.ts', 'PACE_MAX_GAP_WIDTHS')).toBe(
      PACE_MAX_OFFSET_UNITS,
    );
    expect(appConstant('domain/model.ts', 'PACE_RETIRE_ZERO_DAYS')).toBe(
      PACE_RETIRE_ZERO_DAYS,
    );
    expect(appConstant('domain/model.ts', 'PACE_POSTURE_HYSTERESIS')).toBe(
      PACE_POSTURE_HYSTERESIS,
    );
  });

  it('채팅 기록·오프라인 판정·도트 팔레트 상한이 같다', () => {
    expect(appConstant('ui/prefs.ts', 'CHAT_HISTORY_MAX')).toBe(CHAT_HISTORY_MAX);
    expect(appConstant('ui/presence.ts', 'OFFLINE_AFTER_MS')).toBe(
      OFFLINE_IDLE_MS,
    );
    expect(appConstant('domain/customCharacter.ts', 'CUSTOM_PALETTE_MAX')).toBe(
      CUSTOM_PALETTE_MAX,
    );
  });
});
