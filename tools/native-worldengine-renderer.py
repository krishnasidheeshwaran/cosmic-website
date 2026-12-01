"""Native CARLA renderer for a fixed, recorded RF comparison replay."""
import asyncio
import fractions
from aiortc import RTCPeerConnection, RTCSessionDescription, RTCConfiguration, RTCIceServer, VideoStreamTrack
from av import VideoFrame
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
rf=json.loads((ROOT/'worldengine-full-600-v1/world-state.json').read_text())
wanted={f['frame'] for f in rf['frames']}
records={}
with gzip.open(capture/'poses.jsonl.gz','rt') as stream:
    for index,line in enumerate(stream):
        if index in wanted:
            records[index]=json.loads(line)['actors']
assert set(records)==wanted, 'Missing native actor frames'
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
world.tick()
world.tick()
world.set_weather(carla.WeatherParameters.ClearNoon)
library=world.get_blueprint_library()
actors={}
for index,row in enumerate(records[min(records)]):
    blueprint=library.find(metadata[row['actor_id']]['type_id'])
    if blueprint.has_attribute('is_invincible'):
        blueprint.set_attribute('is_invincible','true')
    actor=world.spawn_actor(blueprint,carla.Transform(carla.Location(-500,-500,100+index*5)))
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
    if peers or lock.locked():
        return web.json_response({'error':'Renderer busy'},status=429,headers={'Retry-After':'1'})
    async with lock:
        try:
            data=await asyncio.to_thread(render,index,pose)
            rendered+=1
            last_request=time.time()
            return web.json_response(dict(index=index,source_frame=rf['frames'][index]['frame'],camera=pose,jpeg=base64.b64encode(data).decode()),headers={'Cache-Control':'no-store'})
        except Exception:
            return web.json_response({'error':'CARLA frame unavailable'},status=503)


peers=set()
channels=set()
desired={'index':0,'camera':{'position':[88,161,100],'yaw':-126,'pitch':-33}}
latest_video=None
video_sequence=0
pose_history={}
video_states={}
stream_task=None

def validate_control(body):
    index=body['index'];pose=body['camera']
    values=[*pose['position'],pose['yaw'],pose['pitch']]
    return (type(index) is int and 0<=index<len(rf['frames']) and len(pose['position'])==3
            and all(isinstance(n,(int,float)) and math.isfinite(n) for n in values)
            and max(abs(n) for n in pose['position'])<=1000 and abs(pose['yaw'])<=360 and -89<=pose['pitch']<=89)

def tick_stream(state,changed):
    if changed:
        for row in records[rf['frames'][state['index']]['frame']]:
            saved=row['pose'];roll,pitch,yaw=saved['carla_rotation_rpy_deg']
            actors[row['actor_id']].set_transform(carla.Transform(carla.Location(*saved['carla_location_m']),carla.Rotation(pitch=pitch,yaw=yaw,roll=roll)))
    pose=state['camera']
    camera.set_transform(carla.Transform(carla.Location(*pose['position']),carla.Rotation(pitch=pose['pitch'],yaw=pose['yaw'])))
    frame=world.tick()
    pose_history[frame]=state
    result=None
    while not images.empty():
        image=images.get_nowait()
        if image.frame in pose_history:
            result=(image,pose_history[image.frame])
    for old in list(pose_history):
        if old<frame-30:pose_history.pop(old,None)
    return result

async def stream_loop():
    global latest_video,video_sequence
    previous_index=None
    while True:
        started=time.monotonic()
        if peers:
            state=json.loads(json.dumps(desired))
            async with lock:
                result=await asyncio.to_thread(tick_stream,state,previous_index!=state['index'])
            previous_index=state['index']
            if result:
                image,metadata=result
                pixels=Image.frombytes('RGBA',(image.width,image.height),bytes(image.raw_data),'raw','BGRA').convert('RGB')
                video_sequence+=1
                latest_video=(video_sequence,pixels,metadata)
        else:
            previous_index=None
        await asyncio.sleep(max(.001,1/15-(time.monotonic()-started)))

class ReplayVideo(VideoStreamTrack):
    def __init__(self):
        super().__init__()
        self.last=0
        self.metadata={}
    async def recv(self):
        while latest_video is None or latest_video[0]==self.last:
            await asyncio.sleep(.003)
        sequence,pixels,metadata=latest_video
        self.last=sequence
        frame=VideoFrame.from_image(pixels)
        frame.pts=sequence*6000
        frame.time_base=fractions.Fraction(1,90000)
        self.metadata[frame.pts]=metadata
        for old in list(self.metadata):
            if old<frame.pts-90000:self.metadata.pop(old,None)
        return frame

async def offer(request):
    if len(peers)>=3:
        return web.json_response({'error':'Viewer limit reached'},status=503)
    params=await request.json()
    full_replay=params.get('replay')=='600-v1'
    pc=RTCPeerConnection(RTCConfiguration(iceServers=[RTCIceServer(urls='stun:stun.l.google.com:19302')]))
    peers.add(pc)
    data_channels=[]
    last_control_sequence=-1
    track=ReplayVideo()
    sender=pc.addTrack(track)
    original=sender._next_encoded_frame
    previous_timestamp=None
    async def encoded(codec):
        nonlocal previous_timestamp
        origin=None
        if previous_timestamp is not None:
            origin=(sender._RTCRtpSender__rtp_timestamp-previous_timestamp)&0xffffffff
        result=await original(codec)
        if result is not None:
            if origin is not None and result.timestamp in track.metadata:
                message=dict(type='frame',rtpTimestamp=(origin+result.timestamp)&0xffffffff,**track.metadata[result.timestamp])
                if not full_replay:message['index']=message['index']-840 if message['index']>=840 else -1
                for dc in data_channels:
                    if dc.readyState=='open' and dc.bufferedAmount<16000:
                        dc.send(json.dumps(message))
            previous_timestamp=result.timestamp
        return result
    sender._next_encoded_frame=encoded
    @pc.on('datachannel')
    def channel(dc):
        data_channels.append(dc)
        @dc.on('message')
        def receive(value):
            global desired
            nonlocal last_control_sequence
            try:
                if not isinstance(value,str) or len(value)>4096:return
                body=json.loads(value)
                if not full_replay:
                    if type(body.get('index')) is not int or not 0<=body['index']<=360:return
                    body['index']+=840
                if validate_control(body) and type(body.get('seq')) is int and body['seq']>last_control_sequence:
                    last_control_sequence=body['seq']
                    desired=body
            except (ValueError,KeyError,TypeError):pass
    @pc.on('connectionstatechange')
    async def changed():
        if pc.connectionState in ('failed','closed'):
            peers.discard(pc)
            if pc.connectionState!='closed':await pc.close()
    async def expire():
        await asyncio.sleep(30)
        if pc.connectionState!='connected':
            await pc.close();peers.discard(pc)
    asyncio.create_task(expire())
    await pc.setRemoteDescription(RTCSessionDescription(sdp=params['sdp'],type=params['type']))
    await pc.setLocalDescription(await pc.createAnswer())
    return web.json_response(dict(sdp=pc.localDescription.sdp,type=pc.localDescription.type))

async def streaming_lifecycle(app):
    task=asyncio.create_task(stream_loop())
    def failed(future):
        if not future.cancelled() and future.exception() is not None:
            import os
            os._exit(1)  # systemd restarts the renderer and clears its dedicated actor world.
    task.add_done_callback(failed)
    yield
    task.cancel()
    await asyncio.gather(task,return_exceptions=True)
    await asyncio.gather(*(p.close() for p in list(peers)),return_exceptions=True)

async def health(request):
    return web.json_response(dict(ready=True,frames=len(rf['frames']),actors=len(actors),rendered=rendered,last_request=last_request,peers=len(peers),video_frames=video_sequence))

async def cleanup(app):
    camera.stop()
    camera.destroy()
    for actor in actors.values():
        actor.destroy()

app=web.Application(client_max_size=65536)
app.cleanup_ctx.append(streaming_lifecycle)
app.router.add_post('/offer',offer)
app.router.add_post('/render',frame)
app.router.add_get('/health',health)
app.on_cleanup.append(cleanup)
web.run_app(app,host='127.0.0.1',port=5001)

