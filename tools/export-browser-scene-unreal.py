"""Read-only Unreal asset export for the public browser scene."""
import hashlib
import json
import traceback
from pathlib import Path
import unreal

OUT = Path('/evidence')
ASSET = '/Game/Carla/Static/Building/Apartment03/SM_Apartment03_v01_merged.SM_Apartment03_v01_merged'

def export_asset(asset):
    mesh = unreal.load_asset(asset)
    sections = []
    materials = []
    for slot in mesh.get_editor_property('static_materials'):
        material = slot.get_editor_property('material_interface')
        names = unreal.MaterialEditingLibrary.get_texture_parameter_names(material)
        textures = []
        for name in names:
            if isinstance(material, unreal.MaterialInstanceConstant):
                texture = unreal.MaterialEditingLibrary.get_material_instance_texture_parameter_value(material, name)
            else:
                texture = unreal.MaterialEditingLibrary.get_material_default_texture_parameter_value(material, name)
            if not texture or not isinstance(texture, unreal.Texture2D):
                continue
            filename = hashlib.sha256(texture.get_path_name().encode()).hexdigest()[:16]+'.tga'
            target = OUT / filename
            if not target.exists():
                task=unreal.AssetExportTask()
                task.object=texture
                task.filename=str(target)
                task.automated=True
                task.prompt=False
                task.exporter=unreal.TextureExporterTGA()
                if not unreal.Exporter.run_asset_export_task(task):
                    raise RuntimeError('Texture export failed '+texture.get_path_name())
            textures.append(dict(parameter=str(name),asset=texture.get_path_name(),file=filename))
        materials.append(dict(asset=material.get_path_name() if material else 'unassigned',textures=textures))
    for index in range(mesh.get_num_sections(0)):
        vertices,triangles,normals,uvs,tangents=unreal.ProceduralMeshLibrary.get_section_from_static_mesh(mesh,0,index)
        sections.append(dict(section=index,
            positions=[[v.x*.01,-v.y*.01,v.z*.01] for v in vertices],
            normals=[[v.x,-v.y,v.z] for v in normals],
            uv=[[v.x,1-v.y] for v in uvs],
            indices=[int(triangles[k+j]) for k in range(0,len(triangles),3) for j in (0,2,1)]))
    filename = hashlib.sha256(asset.encode()).hexdigest()[:16]+'.json'
    (OUT/filename).write_text(json.dumps(dict(asset=asset,materials=materials,sections=sections)))
    return filename

def main():
    plan=json.loads(Path('/plan.json').read_text())
    categories={'building','fence','ground','pole','road','sidewalk','static','terrain','trafficlight','trafficsign','vegetation','wall','water'}
    instances=[r for r in plan['instances'] if r['mesh_asset_path'].lower().split('/')[4] in categories and r['geometry_source']=='source_asset_obj']
    assets={}
    for asset in sorted(set(r['mesh_asset_path'] for r in instances)):
        filename=hashlib.sha256(asset.encode()).hexdigest()[:16]+'.json'
        if not (OUT/filename).exists():
            export_asset(asset)
        assets[asset]=filename
        print('EXPORTED '+asset,flush=True)
    (OUT/'manifest.json').write_text(json.dumps(dict(assets=assets,instances=instances)))
try:
    main()
except Exception:
    (OUT/'error.txt').write_text(traceback.format_exc())
finally:
    unreal.SystemLibrary.quit_editor()


