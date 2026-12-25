#!/usr/bin/env python3
"""python3 tools/get-ambientcg.py ASSET_ID 1K /tmp/raw/ASSET_ID   (CC0 materials; search: https://ambientcg.com/api/v2/full_json?type=Material&q=tiles&limit=30)"""
import urllib.request,sys,io,zipfile,os
id,res,out=sys.argv[1:4]
b=urllib.request.urlopen(urllib.request.Request(f'https://ambientcg.com/get?file={id}_{res}-JPG.zip',headers={'User-Agent':'devgarh-build'}),timeout=120).read()
z=zipfile.ZipFile(io.BytesIO(b)); os.makedirs(out,exist_ok=True)
for n in z.namelist():
    if n.lower().endswith(('.jpg','.png')): open(os.path.join(out,os.path.basename(n)),'wb').write(z.read(n))
print(out,os.listdir(out))
