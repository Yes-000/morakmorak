import base64, hashlib, json, subprocess, urllib.request, pathlib, re, mimetypes, os
ROOT=pathlib.Path('/home/hatch/workspace/projects/morakmorak/app/dist')
files=[]
for dp,_,names in os.walk(ROOT):
    for n in sorted(names):
        full=pathlib.Path(dp)/n
        rel='/'+str(full.relative_to(ROOT))
        if rel in ('/_headers','/_worker.js'): continue
        data=full.read_bytes()
        ct=mimetypes.guess_type(n)[0] or 'application/octet-stream'
        if n.endswith('.js'): ct='application/javascript'
        if n.endswith('.webmanifest'): ct='application/manifest+json'
        if n.endswith('.svg'): ct='image/svg+xml'
        b64=base64.b64encode(data).decode()
        ext=rel.split('.').pop()
        h=hashlib.sha256((b64+ext).encode()).hexdigest()[:32]
        files.append({'path':rel,'hash':h,'b64':b64,'ct':ct})
code="const t=await cloudflare.request({method:'GET',path:`/accounts/${accountId}/pages/projects/morakmorak/upload-token`});return 'JWT:'+t.result.jwt;"
args=json.dumps({'code':'async()=>{'+code+'}'})
p=subprocess.run(['/opt/hatch/bin/cloudflare','execute','--arguments-json',args],capture_output=True,text=True,timeout=300)
jwt=re.search(r'JWT:([A-Za-z0-9_\-\.]+)',p.stdout).group(1)
def api(path, body):
    req=urllib.request.Request('https://api.cloudflare.com/client/v4'+path,
        data=json.dumps(body).encode(), method='POST',
        headers={'Authorization':'Bearer '+jwt,'Content-Type':'application/json'})
    with urllib.request.urlopen(req,timeout=600) as r: return json.load(r)
hashes=[f['hash'] for f in files]
missing=api('/pages/assets/check-missing',{'hashes':hashes}).get('result') or []
print('missing',missing)
to=[{'key':f['hash'],'value':f['b64'],'metadata':{'contentType':f['ct']},'base64':True} for f in files if f['hash'] in missing]
if to: print('upload',api('/pages/assets/upload',to).get('success'))
api('/pages/assets/upsert-hashes',{'hashes':hashes})
manifest={f['path']:f['hash'] for f in files}
extra=json.load(open('/home/hatch/workspace/projects/morakmorak/windows-parts.json'))
manifest.update(extra)
api('/pages/assets/upsert-hashes',{'hashes':list(extra.values())})
headers=(ROOT/'_headers').read_text()
worker=(ROOT/'_worker.js').read_text()
deploy_code=f"""
const manifest={json.dumps(manifest)};
const form=new FormData();
form.append('manifest',JSON.stringify(manifest));
form.append('branch','main');
form.append('_headers',new Blob([{json.dumps(headers)}],{{type:'text/plain'}}),'_headers');
form.append('_worker.js',new Blob([{json.dumps(worker)}],{{type:'application/javascript'}}),'_worker.js');
const dep=await cloudflare.request({{method:'POST',path:`/accounts/${{accountId}}/pages/projects/morakmorak/deployments`,body:form}});
return JSON.stringify(dep.result&&{{url:dep.result.url,stage:dep.result.latest_stage}});
"""
args=json.dumps({'code':'async()=>{'+deploy_code+'}'})
p=subprocess.run(['/opt/hatch/bin/cloudflare','execute','--arguments-json',args],capture_output=True,text=True,timeout=600)
print(p.stdout[:2000]); print(p.stderr[:500])
