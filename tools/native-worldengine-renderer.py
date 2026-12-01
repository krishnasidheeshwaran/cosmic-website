"""Native CARLA renderer for a fixed, recorded RF comparison replay."""
import asyncio
import base64
import gzip
import io
import json
import math
import queue
import time
from pathlib import Path

import carla
import numpy as np
from aiohttp import web
from PIL import Image

ROOT=Path('/home/ubuntu/cosmic-data/FSD')
capture=ROOT/'full-city-rf-paths-20261126-v3/capture'
rf=json.loads((ROOT/'learned-association-v1/classwise-final/viewer/world-state.json').read_text())
wanted={f['frame'] for f in rf['frames']}
records={}
with gzip.open(capture/'poses.jsonl.gz','rt') as stream:
    for index,line in enumerate(stream):
        if index in wanted:
            records[index]=json.loads(line)['actors']
with np.load(capture/'audit.npz') as truth:
    ids=truth['actor_ids']
    positions=truth['position_sionna_m']
    for index,rows in records.items():
        lookup={row['actor_id']:row for row in rows}
        for column,identity in enumerate(ids):
            assert np.max(np.abs(np.array(lookup[int(identity)]['pose']['sionna_position_m'])[:2]-positions[index,column,:2]))<.001
metadata={row['actor_id']:row for row in json.loads((capture/'report.json').read_text())['actors']}
client=carla.Client('127.0.0.1',2100)
client.set_timeout(60)
world=client.get_world()
if not world.get_map().name.endswith('Town10HD_Opt'):
    world=client.load_world('Town10HD_Opt')
# This dedicated CARLA world belongs to this renderer; clear actors after a crashed session.
for actor in world.get_actors():
    if actor.type_id.startswith(('vehicle.','walker.','sensor.camera.')):
        actor.destroy()
settings=world.get_settings()
settings.synchronous_mode=True
settings.fixed_delta_seconds=.05
world.apply_settings(settings)
world.set_weather(carla.WeatherParameters.ClearNoon)
library=world.get_blueprint_library()
actors={}
for index,row in enumerate(records[min(records)]):
    blueprint=library.find(metadata[row['actor_id']]['type_id'])
    if blueprint.has_attribute('is_invincible'):
        blueprint.set_attribute('is_invincible','true')
    actor=world.spawn_actor(blueprint,carla.Transform(carla.Location(0,0,100+index*5)))
    actor.set_simulate_physics(False)
    actors[row['actor_id']]=actor
camera_blueprint=library.find('sensor.camera.rgb')
for key,value in {'image_size_x':'1280','image_size_y':'720','fov':'90','sensor_tick':'0'}.items():
    camera_blueprint.set_attribute(key,value)
camera=world.spawn_actor(camera_blueprint,carla.Transform(carla.Location(0,0,80)))
images=queue.Queue()
camera.listen(images.put)
lock=asyncio.Lock()
last_request=0.
rendered=0

def render(index,pose):
    rows=records[rf['frames'][index]['frame']]
    for row in rows:
        saved=row['pose']
        roll,pitch,yaw=saved['carla_rotation_rpy_deg']
        actors[row['actor_id']].set_transform(carla.Transform(carla.Location(*saved['carla_location_m']),carla.Rotation(pitch=pitch,yaw=yaw,roll=roll)))
    camera.set_transform(carla.Transform(carla.Location(*pose['position']),carla.Rotation(pitch=pose['pitch'],yaw=pose['yaw'])))
    while not images.empty():
        images.get_nowait()
    first=world.tick()
    # GPU camera sensors can arrive two simulation ticks after the world tick.
    world.tick()
    world.tick()
    deadline=time.monotonic()+8
    while time.monotonic()<deadline:
        image=images.get(timeout=max(.1,deadline-time.monotonic()))
        if image.frame<first:
            continue
        pixels=Image.frombytes('RGBA',(image.width,image.height),bytes(image.raw_data),'raw','BGRA').convert('RGB')
        output=io.BytesIO()
        pixels.save(output,format='JPEG',quality=82)
        return output.getvalue()
    raise TimeoutError('Camera frame unavailable')

async def frame(request):
    global rendered,last_request
    try:
        body=await request.json()
        index=body['index']
        pose=body['camera']
        numbers=[*pose['position'],pose['yaw'],pose['pitch']]
        if type(index) is not int or not 0<=index<len(rf['frames']) or len(pose['position'])!=3:
            raise ValueError()
        if not all(isinstance(n,(int,float)) and math.isfinite(n) for n in numbers):
            raise ValueError()
        if max(abs(n) for n in pose['position'])>1000 or abs(pose['yaw'])>360 or not -89<=pose['pitch']<=89:
            raise ValueError()
    except (ValueError,KeyError,TypeError):
        return web.json_response({'error':'Invalid replay request'},status=400)
    if lock.locked():
        return web.json_response({'error':'Renderer busy'},status=429,headers={'Retry-After':'1'})
    async with lock:
        try:
            data=await asyncio.to_thread(render,index,pose)
            rendered+=1
            last_request=time.time()
            return web.json_response(dict(index=index,source_frame=rf['frames'][index]['frame'],camera=pose,jpeg=base64.b64encode(data).decode()),headers={'Cache-Control':'no-store'})
        except Exception:
            return web.json_response({'error':'CARLA frame unavailable'},status=503)

async def health(request):
    return web.json_response(dict(ready=True,frames=len(rf['frames']),actors=len(actors),rendered=rendered,last_request=last_request))

async def cleanup(app):
    camera.stop()
    camera.destroy()
    for actor in actors.values():
        actor.destroy()

app=web.Application(client_max_size=4096)
app.router.add_post('/render',frame)
app.router.add_get('/health',health)
app.on_cleanup.append(cleanup)
web.run_app(app,host='127.0.0.1',port=5001)

