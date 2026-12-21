#!/usr/bin/env python3
"""Windows 앱 조각(ZIP/exe)을 Pages 자산으로 올리고 windows-parts.json에 병합한다.

Pages 파일 한도(25MB) 때문에 큰 파일은 조각으로 나눠 올리고,
app/public/_worker.js가 다운로드 때 순서대로 이어 붙인다.

사용법:
  # ZIP (기존): /tmp/win-part-00..06 -> /win/win-part-00..06
  python3 upload-windows-parts.py
  # 설치 exe: 파일을 20MB 조각으로 나눠 /win-exe/exe-part-00..NN
  python3 upload-windows-parts.py --exe "desktop/dist/UnM Setup 0.14.22.exe"
  # 맥 ZIP: --mac-arm64 / --mac-x64 -> /mac-arm64/part-00..NN, /mac-x64/part-00..NN
  python3 upload-windows-parts.py --mac-arm64 "desktop/dist/UnM-0.14.26-arm64-mac.zip"
  python3 upload-windows-parts.py --mac-x64 "desktop/dist/UnM-0.14.26-mac.zip"

기존 manifest 항목은 지우지 않고 병합한다(ZIP과 exe 공존).
업로드 후 release.json의 downloads 메타(total/parts/filename)를 갱신하므로,
이어서 `node scripts/version.mjs sync`로 _worker.js DOWNLOADS를 맞춘다.
"""
import base64, hashlib, json, subprocess, urllib.request, pathlib, re, sys

MANIFEST_PATH = '/home/hatch/workspace/projects/morakmorak/windows-parts.json'
PART_SIZE = 20 * 1024 * 1024

PREFIXES = {'--exe': '/win-exe/exe-part-', '--mac-arm64': '/mac-arm64/part-',
            '--mac-x64': '/mac-x64/part-', '--win-zip': '/win/win-part-'}
ROUTES = {'--exe': '/UnM-Setup.exe', '--mac-arm64': '/UnM-mac-arm64.zip',
          '--mac-x64': '/UnM-mac-x64.zip', '--win-zip': '/morakmorak-windows.zip'}
source_file = None
source_route = None
if len(sys.argv) >= 3 and sys.argv[1] in PREFIXES:
    prefix = PREFIXES[sys.argv[1]]
    source_file = pathlib.Path(sys.argv[2])
    source_route = ROUTES[sys.argv[1]]
    data = source_file.read_bytes()
    parts = [(f'{prefix}{i:02d}', data[i * PART_SIZE:(i + 1) * PART_SIZE])
             for i in range((len(data) + PART_SIZE - 1) // PART_SIZE)]
    print(f'{sys.argv[1]} {len(data)} bytes -> {len(parts)} parts')
else:
    parts = [(f'/win/win-part-0{i}', pathlib.Path(f'/tmp/win-part-0{i}').read_bytes())
             for i in range(7)]

code = "const t=await cloudflare.request({method:'GET',path:`/accounts/${accountId}/pages/projects/morakmorak/upload-token`});return 'JWT:'+t.result.jwt;"
args = json.dumps({'code': 'async()=>{' + code + '}'})
p = subprocess.run(['/opt/hatch/bin/cloudflare', 'execute', '--arguments-json', args],
                   capture_output=True, text=True, timeout=300)
m = re.search(r'JWT:([A-Za-z0-9_\-\.]+)', p.stdout)
if not m:
    raise SystemExit('no jwt: ' + p.stdout[:500])
jwt = m.group(1)


def api(path, body):
    req = urllib.request.Request('https://api.cloudflare.com/client/v4' + path,
                                 data=json.dumps(body).encode(), method='POST',
                                 headers={'Authorization': 'Bearer ' + jwt,
                                          'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=600) as r:
        return json.load(r)


try:
    manifest = json.load(open(MANIFEST_PATH))
except Exception:
    manifest = {}
for name, data in parts:
    b64 = base64.b64encode(data).decode()
    h = hashlib.sha256(b64.encode()).hexdigest()[:32]
    missing = api('/pages/assets/check-missing', {'hashes': [h]})
    if h in (missing.get('result') or []):
        up = api('/pages/assets/upload', [{'key': h, 'value': b64,
                                           'metadata': {'contentType': 'application/octet-stream'},
                                           'base64': True}])
        print(name, 'upload', up.get('success'), flush=True)
    else:
        print(name, 'already uploaded', flush=True)
    api('/pages/assets/upsert-hashes', {'hashes': [h]})
    manifest[name] = h
json.dump(manifest, open(MANIFEST_PATH, 'w'))
print('manifest done', len(manifest), 'entries')
# release.json downloads 메타를 실제 업로드 파일과 맞춘다.
if source_file is not None and source_route is not None:
    release_path = pathlib.Path(MANIFEST_PATH).with_name('release.json')
    release = json.load(open(release_path, encoding='utf-8'))
    entry = release.setdefault('downloads', {}).setdefault(source_route, {})
    entry['prefix'] = prefix
    entry['parts'] = len(parts)
    entry['total'] = source_file.stat().st_size
    entry['filename'] = source_file.name.replace('UnM Setup ', 'UnM-Setup-')
    entry.setdefault('type', 'application/octet-stream' if source_route.endswith('.exe') else 'application/zip')
    json.dump(release, open(release_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
    print('release.json downloads updated:', source_route, entry)
    print('next: node scripts/version.mjs sync && node scripts/version.mjs check')
