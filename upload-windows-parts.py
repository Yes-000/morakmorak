import base64, hashlib, json, subprocess, urllib.request, pathlib, re
code="const t=await cloudflare.request({method:'GET',path:`/accounts/${accountId}/pages/projects/morakmorak/upload-token`});return 'JWT:'+t.result.jwt;"
args=json.dumps({'code':'async()=>{'+code+'}'})
p=subprocess.run(['/opt/hatch/bin/cloudflare','execute','--arguments-json',args],capture_output=True,text=True,timeout=300)
m=re.search(r'JWT:([A-Za-z0-9_\-\.]+)',p.stdout)
if not m: raise SystemExit('no jwt: '+p.stdout[:500])
jwt=m.group(1)
def api(path, body):
    req=urllib.request.Request('https://api.cloudflare.com/client/v4'+path,
        data=json.dumps(body).encode(), method='POST',
        headers={'Authorization':'Bearer '+jwt,'Content-Type':'application/json'})
    with urllib.request.urlopen(req,timeout=600) as r:
        return json.load(r)
manifest={}
for i in range(7):
    data=pathlib.Path(f'/tmp/win-part-0{i}').read_bytes()
    b64=base64.b64encode(data).decode()
    h=hashlib.sha256(b64.encode()).hexdigest()[:32]
    missing=api('/pages/assets/check-missing',{'hashes':[h]})
    if h in (missing.get('result') or []):
        up=api('/pages/assets/upload',[{'key':h,'value':b64,'metadata':{'contentType':'application/octet-stream'},'base64':True}])
        print(i,'upload',up.get('success'),flush=True)
    api('/pages/assets/upsert-hashes',{'hashes':[h]})
    manifest[f'/win/win-part-0{i}']=h
json.dump(manifest,open('/home/hatch/workspace/projects/morakmorak/windows-parts.json','w'))
print('manifest done')
