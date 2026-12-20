import { describe, expect, it } from 'vitest';
import { normalizeServerEvent, parseAttachmentMeta, type ServerEvent } from './api';

describe('첨부 메타 유연 파싱', () => {
  it('{attachment:{...}} 형태를 읽는다', () => {
    expect(
      parseAttachmentMeta({
        attachment: { id: 'a1', fileName: '사진.png', mimeType: 'image/png', size: 123 },
      }),
    ).toEqual({ id: 'a1', fileName: '사진.png', mimeType: 'image/png', size: 123 });
  });

  it('snake_case·평평한 형태·숫자 id도 읽는다', () => {
    expect(
      parseAttachmentMeta({ id: 7, file_name: '메모.txt', mime_type: 'text/plain', size: 3 }),
    ).toEqual({ id: '7', fileName: '메모.txt', mimeType: 'text/plain', size: 3 });
    expect(parseAttachmentMeta({ attachmentId: 'x9' })).toEqual({
      id: 'x9',
      fileName: '첨부 파일',
      mimeType: 'application/octet-stream',
      size: 0,
    });
  });

  it('id가 없으면 null', () => {
    expect(parseAttachmentMeta(null)).toBeNull();
    expect(parseAttachmentMeta({})).toBeNull();
    expect(parseAttachmentMeta({ attachment: { fileName: 'a.png' } })).toBeNull();
  });

  it('이벤트 정규화: attachment_id만 있어도 메타를 채운다', () => {
    const event: ServerEvent = {
      id: 1,
      from_id: 'u1',
      from_name: '친구',
      type: 'file',
      body: null,
      created_at: 0,
      attachment_id: 'att-1',
    };
    const normalized = normalizeServerEvent(event);
    expect(normalized.attachment?.id).toBe('att-1');
    expect(normalized.attachment_id).toBe('att-1');
  });
});

describe('쿠키 세션 토큰 보관', () => {
  it('localStorage 토큰을 쿠키로 교환하고 원문을 지운다', async () => {
    const store = new Map<string, string>([['morakmorak:auth-token', 'legacy-token-1234567890']]);
    const g = globalThis as Record<string, unknown>;
    const origLocal = g.localStorage;
    const origFetch = g.fetch;
    g.localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    };
    let sentAuth = '';
    g.fetch = async (_url: string, init: { headers: Record<string, string> }) => {
      sentAuth = init.headers.Authorization;
      return {
        ok: true,
        json: async () => ({ ok: true, user: { id: 'u1', email: null, name: '테스터', friendCode: 'MORAK-X' } }),
      };
    };
    try {
      const { loadToken, migrateLegacyToken } = await import('./api');
      await migrateLegacyToken();
      expect(sentAuth).toBe('Bearer legacy-token-1234567890');
      expect(store.has('morakmorak:auth-token')).toBe(false); // 원문 삭제
      expect(store.get('morakmorak:cookie-session')).toBe('1');
      expect(loadToken()).toBe('cookie-session'); // 센티넬(원문 아님)
    } finally {
      g.localStorage = origLocal;
      g.fetch = origFetch;
    }
  });
});

describe('메일 링크 진입', () => {
  it('재설정 링크는 토큰을 보관하고 resetPending을 알린다', async () => {
    const g = globalThis as Record<string, unknown>;
    const orig = { window: g.window, localStorage: g.localStorage, sessionStorage: g.sessionStorage };
    const session = new Map<string, string>();
    let replaced = '';
    g.localStorage = {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    };
    g.sessionStorage = {
      getItem: (k: string) => session.get(k) ?? null,
      setItem: (k: string, v: string) => { session.set(k, v); },
      removeItem: (k: string) => { session.delete(k); },
    };
    g.window = {
      location: { search: '?reset_token=test-reset-token-1234567890', pathname: '/' },
      history: { replaceState: (_s: unknown, _t: string, url: string) => { replaced = url; } },
    };
    try {
      const { handleAuthCallback, pendingResetToken } = await import('./api');
      const result = await handleAuthCallback();
      expect(result.resetPending).toBe(true);
      expect(pendingResetToken()).toBe('test-reset-token-1234567890');
      expect(replaced).toBe('/'); // 주소창에서 토큰 제거
    } finally {
      g.window = orig.window;
      g.localStorage = orig.localStorage;
      g.sessionStorage = orig.sessionStorage;
    }
  });
});
