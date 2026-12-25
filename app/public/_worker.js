// Windows·맥 앱(ZIP·설치 exe)은 Pages 파일 한도(25MB)를 넘어 조각으로
// 올려 두고, 다운로드 요청 때 순서대로 이어 붙여 하나의 파일로 흘려보낸다.
// 조각 목록은 windows-parts.json, 업로드는 upload-windows-parts.py 참고.
const DOWNLOADS = {
  '/morakmorak-windows.zip': {
    prefix: '/win/win-part-',
    parts: 7,
    total: 142143779,
    type: 'application/zip',
    filename: 'UnM-0.14.32-win.zip',
  },
  '/UnM-Setup.exe': {
    prefix: '/win-exe/exe-part-',
    parts: 6,
    total: 108395891,
    type: 'application/octet-stream',
    filename: 'UnM-Setup-0.14.32.exe',
  },
  '/UnM-mac-arm64.zip': {
    prefix: '/mac-arm64/part-',
    parts: 6,
    total: 115248535,
    type: 'application/zip',
    filename: 'UnM-0.14.32-arm64-mac.zip',
  },
  '/UnM-mac-x64.zip': {
    prefix: '/mac-x64/part-',
    parts: 6,
    total: 119400635,
    type: 'application/zip',
    filename: 'UnM-0.14.32-mac.zip',
  },
};
const API_ORIGIN = 'https://morakmorak-api.minminy1346.workers.dev';
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // 같은 출처 /api 프록시: 세션 쿠키가 1자 쿠키(httpOnly)가 되고
    // 토큰 원문이 JS/localStorage에 남지 않는다. 원본 IP는 공유 비밀
    // (Pages 환경변수 UNM_PROXY_SECRET, 값은 코드에 두지 않는다)이 있을 때만
    // 서명해 넘긴다. 없으면 서버가 프록시 IP 기준으로 속도 제한을 건다.
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      const target = new URL(url.pathname.slice(4) || '/', API_ORIGIN);
      target.search = url.search;
      const headers = new Headers(request.headers);
      headers.delete('host');
      const clientIp = request.headers.get('CF-Connecting-IP');
      if (env.UNM_PROXY_SECRET && clientIp) {
        headers.set('X-UnM-Proxy-Secret', env.UNM_PROXY_SECRET);
        headers.set('X-UnM-Client-IP', clientIp);
      } else {
        headers.delete('X-UnM-Proxy-Secret');
        headers.delete('X-UnM-Client-IP');
      }
      return fetch(target, {
        method: request.method,
        headers,
        body: ['GET', 'HEAD'].includes(request.method) ? undefined : request.body,
        redirect: 'manual',
      });
    }
    const dl = DOWNLOADS[url.pathname];
    if (dl) {
      if (request.method === 'HEAD') {
        return new Response(null, { headers: downloadHeaders(dl) });
      }
      const { readable, writable } = new TransformStream();
      (async () => {
        const writer = writable.getWriter();
        try {
          for (let i = 0; i < dl.parts; i++) {
            const partUrl = new URL(
              dl.prefix + String(i).padStart(2, '0'),
              url.origin,
            );
            const res = await env.ASSETS.fetch(partUrl);
            if (!res.ok || !res.body) throw new Error('part ' + i + ' ' + res.status);
            const reader = res.body.getReader();
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              await writer.write(value);
            }
          }
          await writer.close();
        } catch (e) {
          await writer.abort(e).catch(() => {});
        }
      })();
      return new Response(readable, { headers: downloadHeaders(dl) });
    }
    // 별도 관리자 화면: SPA 셸을 주고 클라이언트가 /admin을 렌더링한다.
    if (url.pathname === '/admin') {
      return env.ASSETS.fetch(new URL('/', url.origin));
    }
    return env.ASSETS.fetch(request);
  },
};
function downloadHeaders(dl) {
  return {
    'Content-Type': dl.type,
    'Content-Length': String(dl.total),
    'Content-Disposition': 'attachment; filename="' + dl.filename + '"',
    'Cache-Control': 'no-cache',
  };
}
