// Windows ZIP은 Pages 파일 한도(25MB)를 넘어 조각(/win/win-part-00..06)으로
// 올려 두고, 다운로드 요청 때 순서대로 이어 붙여 하나의 ZIP으로 흘려보낸다.
const PARTS = 7;
const TOTAL = 133553259;
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/morakmorak-windows.zip') {
      if (request.method === 'HEAD') {
        return new Response(null, { headers: zipHeaders() });
      }
      const { readable, writable } = new TransformStream();
      (async () => {
        const writer = writable.getWriter();
        try {
          for (let i = 0; i < PARTS; i++) {
            const partUrl = new URL('/win/win-part-0' + i, url.origin);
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
      return new Response(readable, { headers: zipHeaders() });
    }
    return env.ASSETS.fetch(request);
  },
};
function zipHeaders() {
  return {
    'Content-Type': 'application/zip',
    'Content-Length': String(TOTAL),
    'Content-Disposition': 'attachment; filename="morakmorak-windows.zip"',
    'Cache-Control': 'no-cache',
  };
}
