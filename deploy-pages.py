#!/usr/bin/env python3
"""Deploy 모락모락 mobile app (app/dist) to Cloudflare Pages project 'morakmorak'.

Method (same as two-kki): pack dist files gzip+base85, upload in 2 chunks to a
temporary KV namespace via /opt/hatch/bin/cloudflare execute, then inside one
execute call unpack, hash, upload missing assets, create the Pages deployment,
and delete the temp namespace.

Usage: python3 deploy-pages.py [--dry-run]
"""
import base64, gzip, json, mimetypes, os, re, subprocess, sys, time

PROJECT = 'morakmorak'
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'app', 'dist')
# Leftover temp namespaces from earlier timed-out attempts, deleted on deploy.
STALE_NAMESPACES = ['fd08ab645b7a49e0b8cb3148a7d11b77']

files, blob = [], b''
for dp, _, names in os.walk(ROOT):
    for n in sorted(names):
        full = os.path.join(dp, n)
        rel = '/' + os.path.relpath(full, ROOT)
        if rel in ('/_headers', '/_worker.js'):
            continue
        data = open(full, 'rb').read()
        ct = mimetypes.guess_type(n)[0] or 'application/octet-stream'
        if n.endswith('.js'):
            ct = 'application/javascript'
        if n.endswith('.webmanifest'):
            ct = 'application/manifest+json'
        if n.endswith('.svg'):
            ct = 'image/svg+xml'
        files.append({'path': rel, 'contentType': ct, 'len': len(data)})
        blob += data

worker_path = os.path.join(ROOT, '_worker.js')
worker_js = open(worker_path).read() if os.path.exists(worker_path) else ''
extra_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'windows-parts.json')
extra_manifest = json.load(open(extra_path)) if os.path.exists(extra_path) else {}
headers_path = os.path.join(ROOT, '_headers')
headers = open(headers_path).read() if os.path.exists(headers_path) else '/*\n  X-Content-Type-Options: nosniff\n'
gz = gzip.compress(blob, 9, mtime=0)
packed = base64.b85encode(gz + b'\0' * ((4 - len(gz) % 4) % 4)).decode()
print('packed', len(packed), files)
if '--dry-run' in sys.argv:
    print('dry-run ok, no Cloudflare calls made')
    sys.exit(0)


def run(code):
    args = json.dumps({'code': 'async()=>{' + code + '}'})
    # Approval cards can take a while to be tapped; do not kill the deploy early.
    p = subprocess.run(['/opt/hatch/bin/cloudflare', 'execute', '--arguments-json', args],
                       capture_output=True, text=True, timeout=7200)
    print(p.stdout[:3000])
    print(p.stderr[:500], file=sys.stderr)
    return p.stdout


# Clean stale temp namespaces, ensure project exists, create fresh temp KV in one call.
stale_js = json.dumps(STALE_NAMESPACES)
out = run(
    f"for(const id of {stale_js}){{try{{await cloudflare.request({{method:'DELETE',"
    f"path:`/accounts/${{accountId}}/storage/kv/namespaces/${{id}}`}});}}catch(e){{}}}}"
    f"let proj=null;try{{const p=await cloudflare.request({{method:'GET',"
    f"path:`/accounts/${{accountId}}/pages/projects/{PROJECT}`}});proj=p.result&&p.result.name;}}catch(e){{proj=null;}}"
    f"if(!proj){{const c=await cloudflare.request({{method:'POST',path:`/accounts/${{accountId}}/pages/projects`,"
    f"body:{{name:'{PROJECT}',production_branch:'main'}}}});"
    f"if(!c.result||!c.result.name)throw new Error('project create failed: '+JSON.stringify(c).slice(0,500));proj=c.result.name;}}"
    f"const ns=await cloudflare.request({{method:'POST',path:`/accounts/${{accountId}}/storage/kv/namespaces`,"
    f"body:{{title:'temp-{PROJECT}-'+Date.now()}}}});"
    f"if(!ns.result||!ns.result.id)throw new Error('kv create failed: '+JSON.stringify(ns).slice(0,500));"
    f"return 'PROJECT:'+proj+' NSID:'+ns.result.id;"
)
m = re.search(r'NSID:([0-9a-f]{32})', out)
if not m:
    raise SystemExit('namespace id not found in output: ' + out[:2000])
nsid = m.group(1)
print('ns', nsid)

CHUNK = 60000  # keep each CLI argument well under ARG_MAX (APK included in dist)
chunks = [packed[i:i + CHUNK] for i in range(0, len(packed), CHUNK)]
print('chunks', len(chunks))
key = 'c' + str(int(time.time()))
for i, chunk in enumerate(chunks):
    run(f"await cloudflare.request({{method:'PUT',path:`/accounts/${{accountId}}/storage/kv/namespaces/{nsid}/values/{key}_{i}`,"
        f"body:{json.dumps(chunk)},contentType:'text/plain'}});return 'ok{i}';")

code = r"""
  const files=__FILES__, headersText=__HEADERS__, gzLen=__GZLEN__, nsid=__NSID__;
  let packed='';
  for(let i=0;i<__NCHUNKS__;i++){const c=await cloudflare.request({method:'GET',path:`/accounts/${accountId}/storage/kv/namespaces/${nsid}/values/__KEY___${i}`});packed+=(typeof c==='string'?c:c.result);}
  const alphabet='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!#$%&()*+-;<=>?@^_`{|}~';
  const rev={}; for(let i=0;i<alphabet.length;i++) rev[alphabet[i]]=i;
  const gz=new Uint8Array(Math.floor(packed.length/5)*4); let gi=0;
  for(let i=0;i<packed.length;i+=5){let v=0;for(let j=0;j<5;j++)v=v*85+rev[packed[i+j]];gz[gi++]=(v>>>24)&255;gz[gi++]=(v>>>16)&255;gz[gi++]=(v>>>8)&255;gz[gi++]=v&255;}
  const stream=new Blob([gz.subarray(0,gzLen)]).stream().pipeThrough(new DecompressionStream('gzip'));
  const raw=new Uint8Array(await new Response(stream).arrayBuffer());
  const toB64=(bytes)=>{let s='';for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode.apply(null,bytes.subarray(i,i+0x8000));return btoa(s);};
  let offset=0;
  for(const f of files){const bytes=raw.subarray(offset,offset+f.len);offset+=f.len;f.value=toB64(bytes);const ext=f.path.split('.').pop();const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(f.value+ext));f.hash=Array.from(new Uint8Array(digest)).map(b=>b.toString(16).padStart(2,'0')).join('').slice(0,32);}
  const t=await cloudflare.request({method:'GET',path:`/accounts/${accountId}/pages/projects/__PROJECT__/upload-token`});
  const auth={Authorization:'Bearer '+t.result.jwt}; const hashes=files.map(f=>f.hash);
  const missingResp=await cloudflare.request({method:'POST',path:'/pages/assets/check-missing',headers:auth,body:{hashes}});
  const missing=missingResp.result||hashes; const toUpload=files.filter(f=>missing.includes(f.hash));
  if(toUpload.length)await cloudflare.request({method:'POST',path:'/pages/assets/upload',headers:auth,body:toUpload.map(f=>({key:f.hash,value:f.value,metadata:{contentType:f.contentType},base64:true}))});
  await cloudflare.request({method:'POST',path:'/pages/assets/upsert-hashes',headers:auth,body:{hashes}});
  const manifest={...__EXTRA__};for(const f of files)manifest[f.path]=f.hash;await cloudflare.request({method:'POST',path:'/pages/assets/upsert-hashes',headers:auth,body:{hashes:Object.values(__EXTRA__)}});
  const form=new FormData();form.append('manifest',JSON.stringify(manifest));form.append('branch','main');
  form.append('_headers',new Blob([headersText],{type:'text/plain'}),'_headers');
  if(__WORKER__)form.append('_worker.js',new Blob([__WORKER__],{type:'application/javascript'}),'_worker.js');
  const dep=await cloudflare.request({method:'POST',path:`/accounts/${accountId}/pages/projects/__PROJECT__/deployments`,body:form});
  await cloudflare.request({method:'DELETE',path:`/accounts/${accountId}/storage/kv/namespaces/${nsid}`});
  return {id:dep.result.id,url:dep.result.url,environment:dep.result.environment,stage:dep.result.latest_stage,uploaded:toUpload.map(f=>f.path)};
""".replace('__FILES__', json.dumps(files)).replace('__HEADERS__', json.dumps(headers)) \
   .replace('__GZLEN__', str(len(gz))).replace('__NSID__', json.dumps(nsid)) \
   .replace('__KEY__', key).replace('__NCHUNKS__', str(len(chunks))).replace('__PROJECT__', PROJECT).replace('__EXTRA__', json.dumps(extra_manifest)).replace('__WORKER__', json.dumps(worker_js))
out = run(code)
print('deploy call finished')
# 롤백 기록: 배포 ID를 releases/deployments.jsonl에 남긴다(비밀값 없음).
try:
    import datetime
    dep_id = re.search(r'\\?"id\\?"\s*:\s*\\?"([0-9a-f-]{8,})', out)
    dep_url = re.search(r'\\?"url\\?"\s*:\s*\\?"(https://[^"\\]+)', out)
    release = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'release.json')))
    record = {
        'at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
        'project': PROJECT,
        'deploymentId': dep_id.group(1) if dep_id else None,
        'url': dep_url.group(1) if dep_url else None,
        'versionName': release.get('versionName'),
        'versionCode': release.get('versionCode'),
        'script': 'deploy-pages.py',
    }
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'releases', 'deployments.jsonl'), 'a', encoding='utf-8') as f:
        f.write(json.dumps(record, ensure_ascii=False) + '\n')
    print('deployment recorded:', record['deploymentId'], record['url'])
except Exception as e:
    print('deployment record failed (deploy itself finished):', e)
