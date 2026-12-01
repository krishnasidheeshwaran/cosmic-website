"""Pack exported render geometry into binary meshes and bounded WebP textures."""
import argparse
import gzip
import json
from pathlib import Path
import numpy as np
from PIL import Image

parser=argparse.ArgumentParser()
parser.add_argument('source',type=Path)
parser.add_argument('output',type=Path)
args=parser.parse_args()
args.output.mkdir(parents=True,exist_ok=True)
manifest=json.loads((args.source/'manifest.json').read_text())
textures={}
assets=[]
triangles=0
for asset,filename in manifest['assets'].items():
    source=json.loads((args.source/filename).read_text())
    materials=[]
    for material in source['materials']:
        candidates=[t for t in material['textures'] if t['parameter'].lower().replace(' ','') in ('basecolor','diffuse','albedo','diffusetexture','basecolortexture')]
        texture=None
        if candidates:
            name=candidates[0]['file']
            texture=Path(name).stem+'.webp'
            if texture not in textures:
                image=Image.open(args.source/name).convert('RGBA')
                image.thumbnail((1024,1024),Image.Resampling.LANCZOS)
                image.save(args.output/texture,quality=82,method=6)
                textures[texture]=True
        materials.append(dict(name=material['asset'],texture=texture))
    parts=[]
    buffers=[]
    offset=0
    for section in source['sections']:
        if not section['indices']:
            continue
        part=dict(material=section['section'])
        for name,dtype in [('positions','<f4'),('normals','<f4'),('uv','<f4'),('indices','<u4')]:
            array=np.asarray(section[name],dtype=dtype)
            extra={}
            if name=='positions':
                minimum=array.min(axis=0)
                span=np.maximum(array.max(axis=0)-minimum,1e-6)
                array=np.round((array-minimum)/span*65535).astype('<u2')
                extra=dict(minimum=minimum.tolist(),span=span.tolist(),quantized=True)
            elif name=='normals':
                array=np.round(np.clip(array,-1,1)*127).astype('i1')
            array=array.reshape(-1)
            part[name]=dict(offset=offset,count=len(array),**extra)
            data=array.tobytes()
            data+=b'\0'*((-len(data))%4)
            buffers.append(data)
            offset+=len(data)
        triangles+=len(section['indices'])//3
        parts.append(part)
    binary=Path(filename).stem+'.bin.gz'
    (args.output/binary).write_bytes(gzip.compress(b''.join(buffers),compresslevel=9,mtime=0))
    assets.append(dict(asset=asset,file=binary,parts=parts,materials=materials,
        instances=[r for r in manifest['instances'] if r['mesh_asset_path']==asset]))
result=dict(assets=assets,triangles_unique=triangles,textures=len(textures),
            limits=['Base-colour material approximation; Unreal shader graphs and baked lighting require further conversion.',
                    'Geometry uses source mesh LOD0 and source instance transforms.'])
(args.output/'manifest.json').write_text(json.dumps(result,separators=(',',':')))
print(json.dumps(dict(assets=len(assets),textures=len(textures),triangles=triangles,bytes=sum(p.stat().st_size for p in args.output.iterdir()))))
