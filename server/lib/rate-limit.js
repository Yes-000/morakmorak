// isolate 단위 인메모리 속도 제한(완화책). worker.js에서 분리(동작 변경 없음).
// 상태 맵은 모듈 싱글턴이라 분리 전과 같은 isolate 수명을 가진다.
import { CONFIG } from './config.js';

// isolate 단위 속도 제한 (완화책. 분산 공격의 완전 차단은 아님)
const rateBuckets = new Map();
export function rateLimited(ip, limitPerMinute, scope = 'general') {
  const now = Date.now();
  const windowStart = Math.floor(now / 60000);
  // 인증/일반 버킷을 분리한다(일반 요청이 로그인 상한을 갉아먹지 않게).
  const key = scope + ':' + ip + ':' + windowStart;
  const count = (rateBuckets.get(key) ?? 0) + 1;
  rateBuckets.set(key, count);
  if (rateBuckets.size > 10000) {
    // 전체를 비우면 공격자가 버킷을 리셋할 수 있어 지난 분 버킷만 지운다.
    for (const k of rateBuckets.keys()) {
      if (!k.endsWith(':' + windowStart)) rateBuckets.delete(k);
    }
  }
  return count > limitPerMinute;
}
// 다음 분 창까지 남은 초(IP 제한 429 안내용)
export function secondsToNextMinute(now = Date.now()) {
  return Math.max(1, Math.ceil((60000 - (now % 60000)) / 1000));
}

// 채팅 도배 방지(사용자별 인메모리 슬라이딩 윈도, isolate 단위 완화책이라
// DB 행 기준 상한과 함께 쓴다). 본문 원문은 메모리에 남기지 않고 해시만 둔다.
const chatSendLog = new Map(); // userId -> [전송 시각...] (최근 1분)
const chatDuplicateLog = new Map(); // userId|대상|본문해시 -> 마지막 전송 시각
function chatBodyHash(text) {
  // FNV-1a 64비트 + 길이. 중복 판정 전용이라 암호학적 강도는 필요 없다.
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < text.length; i++) {
    h ^= BigInt(text.charCodeAt(i));
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return text.length + ':' + h.toString(36);
}
// 통과하면 null, 막히면 {code, retryAfterSeconds, message}.
// record=false면 검사만 한다(DB 행 제한까지 통과한 뒤 record=true로 다시
// 불러 기록한다 — 전송되지 않은 메시지가 중복 기록에 남지 않게).
export function chatRateCheck(userId, targetKey, body, now = Date.now(), record = true) {
  const normalized = String(body).trim().replace(/\s+/g, ' ');
  const dupKey = userId + '|' + targetKey + '|' + chatBodyHash(normalized);
  const lastDup = chatDuplicateLog.get(dupKey);
  if (lastDup && now - lastDup < CONFIG.chatDuplicateWindowMs) {
    const retry = (CONFIG.chatDuplicateWindowMs - (now - lastDup)) / 1000;
    return {
      code: 'duplicate_message', retryAfterSeconds: retry,
      message: '같은 메시지를 너무 빨리 다시 보냈어요. 잠시 뒤에 보내 주세요.',
    };
  }
  const log = (chatSendLog.get(userId) ?? []).filter((t) => now - t < 60_000);
  const burst = log.filter((t) => now - t < CONFIG.chatBurstWindowMs);
  if (burst.length >= CONFIG.chatBurstMax) {
    const retry = (CONFIG.chatBurstWindowMs - (now - burst[0])) / 1000;
    return {
      code: 'chat_rate_limited', retryAfterSeconds: retry,
      message: '메시지를 너무 빨리 보내고 있어요. 잠시 뒤에 다시 보내 주세요.',
    };
  }
  if (log.length >= CONFIG.chatPerMinuteMax) {
    const retry = (60_000 - (now - log[0])) / 1000;
    return {
      code: 'chat_rate_limited', retryAfterSeconds: retry,
      message: '1분에 보낼 수 있는 메시지를 넘었어요. 잠시 뒤에 다시 보내 주세요.',
    };
  }
  if (!record) return null;
  log.push(now);
  chatSendLog.set(userId, log);
  chatDuplicateLog.set(dupKey, now);
  // 오래된 항목 정리(맵이 무한히 크지 않게, 가끔만)
  if (chatDuplicateLog.size > 10000) {
    for (const [k, t] of chatDuplicateLog) {
      if (now - t >= CONFIG.chatDuplicateWindowMs) chatDuplicateLog.delete(k);
    }
  }
  if (chatSendLog.size > 10000) {
    for (const [k, times] of chatSendLog) {
      if (!times.length || now - times[times.length - 1] >= 60_000) chatSendLog.delete(k);
    }
  }
  return null;
}
