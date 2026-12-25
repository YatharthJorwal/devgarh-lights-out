#!/usr/bin/env python3
"""python3 tools/get-polyhaven.py MODEL_ID 1k /tmp/raw/MODEL_ID   (CC0 models: gltf + textures)"""
import json,urllib.request,os,sys
id,res,out=sys.argv[1:4]
def get(u): return urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'devgarh-build'}),timeout=90).read()
g=json.loads(get(f'https://api.polyhaven.com/files/{id}'))['gltf'][res]['gltf']
os.makedirs(out,exist_ok=True); open(f'{out}/{id}.gltf','wb').write(get(g['url']))
for k,x in g['include'].items():
    p=os.path.normpath(os.path.join(out,k)); assert p.startswith(os.path.normpath(out))
    os.makedirs(os.path.dirname(p),exist_ok=True); open(p,'wb').write(get(x['url']))
print(out)
