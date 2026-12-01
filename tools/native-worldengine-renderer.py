"""Native CARLA renderer for a fixed, recorded RF comparison replay."""
import asyncio
import fractions
from aiortc import RTCPeerConnection, RTCSessionDescription, RTCConfiguration, RTCIceServer, VideoStreamTrack
from av import VideoFrame
import gzip
import json
import math
import os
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
# One GPU render queue, with strict per-tick session ownership.
images=queue.Queue(maxsize=8)
def on_image(image):
    try:images.put_nowait(image)
    except queue.Full:
        try:images.get_nowait()
        except queue.Empty:pass
        images.put_nowait(image)
camera.listen(on_image)

MAX_SESSIONS=int(os.environ.get("WORLDENGINE_MAX_SESSIONS","3"))
sessions={}
pose_history={}
video_sequence=0
previous_index=None

class Session:
    def __init__(self,pc,full_replay):
        import uuid
        self.id=uuid.uuid4().hex
        self.pc=pc
        self.full_replay=full_replay
        self.desired=None
        self.latest=None
        self.sequence=0
        self.last_control=-1
        self.channels=[]
        self.closed=False
        self.started=time.monotonic()
        self.last_seen=self.started
        self.heartbeat=False
        self.lease_seconds=30


def validate_control(body):
    index=body['index'];pose=body['camera']
    values=[*pose['position'],pose['yaw'],pose['pitch']]
    return (type(index) is int and 0<=index<len(rf['frames']) and len(pose['position'])==3
            and all(isinstance(n,(int,float)) and math.isfinite(n) for n in values)
            and max(abs(n) for n in pose['position'])<=1000 and abs(pose['yaw'])<=360 and -89<=pose['pitch']<=89)


def tick_stream(session,state):
    global previous_index
    commands=[]
    if previous_index!=state['index']:
        for row in records[rf['frames'][state['index']]['frame']]:
            saved=row['pose'];roll,pitch,yaw=saved['carla_rotation_rpy_deg']
            commands.append(carla.command.ApplyTransform(actors[row['actor_id']].id,carla.Transform(carla.Location(*saved['carla_location_m']),carla.Rotation(pitch=pitch,yaw=yaw,roll=roll))))
    previous_index=state['index']
    pose=state['camera']
    commands.append(carla.command.ApplyTransform(camera.id,carla.Transform(carla.Location(*pose['position']),carla.Rotation(pitch=pose['pitch'],yaw=pose['yaw']))))
    results=client.apply_batch_sync(commands,False)
    if any(result.error for result in results):raise RuntimeError('Unable to apply replay transforms')
    frame=world.tick()
    pose_history[frame]=(session,state)
    results={}
    while not images.empty():
        image=images.get_nowait()
        owner=pose_history.pop(image.frame,None)
        if owner is not None and not owner[0].closed:
            # Keep the newest matching image for EACH visitor, not just globally.
            results[owner[0].id]=(image,*owner)
    for old in list(pose_history):
        if old<frame-120:pose_history.pop(old,None)
    return list(results.values())


def state_key(state):
    pose=state['camera']
    return (state['index'],*pose['position'],pose['yaw'],pose['pitch'])


async def stream_loop():
    global video_sequence
    turn=0
    while True:
        started=time.monotonic()
        active=[s for s in sessions.values() if s.desired is not None and not s.closed
                and (s.latest is None or state_key(s.latest[2])!=state_key(s.desired))]
        if active:
            session=active[turn%len(active)];turn+=1
            state=json.loads(json.dumps(session.desired))
            results=await asyncio.to_thread(tick_stream,session,state)
            for image,owner,metadata in results:
                if owner.closed:continue
                pixels=Image.frombytes('RGBA',(image.width,image.height),bytes(image.raw_data),'raw','BGRA').convert('RGB')
                owner.sequence+=1;video_sequence+=1
                owner.latest=(owner.sequence,pixels,metadata,time.monotonic())
        # Target 15 frames per viewer, bounded by actual GPU render capacity.
        await asyncio.sleep(max(.001,1/(15*max(1,len(active)))-(time.monotonic()-started)))


class ReplayVideo(VideoStreamTrack):
    def __init__(self,session):
        super().__init__()
        self.session=session
        self.last=0
        self.next_frame=0.
        self.metadata={}
    async def recv(self):
        from aiortc.mediastreams import MediaStreamError
        while self.session.latest is None:
            if self.session.closed:raise MediaStreamError
            await asyncio.sleep(.003)
        await asyncio.sleep(max(0.,self.next_frame-time.monotonic()))
        if self.session.closed:raise MediaStreamError
        sequence,pixels,metadata,stamp=self.session.latest
        stamp=time.monotonic();self.next_frame=stamp+1/15
        self.last=sequence
        frame=VideoFrame.from_image(pixels)
        frame.pts=int((stamp-self.session.started)*90000)
        frame.time_base=fractions.Fraction(1,90000)
        self.metadata[frame.pts]=metadata
        for old in list(self.metadata):
            if old<frame.pts-180000:self.metadata.pop(old,None)
        return frame


async def close_session(session):
    if session.closed:return
    session.closed=True
    sessions.pop(session.pc,None)
    session.latest=None
    await session.pc.close()


async def offer(request):
    try:
        params=await request.json()
        if params.get('type')!='offer' or not isinstance(params.get('sdp'),str):raise ValueError()
    except (ValueError,TypeError,AttributeError):
        return web.json_response({'error':'Invalid offer'},status=400)
    # No await between capacity check and registration: concurrent offers cannot overbook.
    if len(sessions)>=MAX_SESSIONS:
        return web.json_response({'error':'All three viewing sessions are busy. Retrying shortly.'},status=503,headers={'Retry-After':'5'})
    pc=RTCPeerConnection(RTCConfiguration(iceServers=[RTCIceServer(urls='stun:stun.l.google.com:19302')]))
    session=Session(pc,params.get('replay')=='600-v1')
    session.heartbeat=params.get("session_protocol") in (2,3)
    session.lease_seconds=65 if params.get("session_protocol")==3 else 30
    sessions[pc]=session
    track=ReplayVideo(session)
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
                message=dict(type='frame',session_id=session.id,rtpTimestamp=(origin+result.timestamp)&0xffffffff,**track.metadata[result.timestamp])
                if not session.full_replay:message['index']=message['index']-840 if message['index']>=840 else -1
                for dc in session.channels:
                    if dc.readyState=='open' and dc.bufferedAmount<16000:dc.send(json.dumps(message))
            previous_timestamp=result.timestamp
        return result
    sender._next_encoded_frame=encoded
    @pc.on('datachannel')
    def channel(dc):
        session.channels.append(dc)
        @dc.on('close')
        async def closed():await close_session(session)
        @dc.on('message')
        def receive(value):
            try:
                if session.closed or not isinstance(value,str) or len(value)>4096:return
                body=json.loads(value)
                if not session.full_replay:
                    if type(body.get('index')) is not int or not 0<=body['index']<=360:return
                    body['index']+=840
                if validate_control(body) and type(body.get('seq')) is int and body['seq']>session.last_control:
                    session.last_seen=time.monotonic()
                    session.last_control=body['seq']
                    session.desired={'index':body['index'],'camera':body['camera'],'seq':body['seq']}
            except (ValueError,KeyError,TypeError):pass
    @pc.on('connectionstatechange')
    async def changed():
        if pc.connectionState in ('failed','closed','disconnected'):await close_session(session)
    async def expire():
        while not session.closed:
            await asyncio.sleep(5)
            if time.monotonic()-session.started>30 and pc.connectionState!='connected':
                await close_session(session)
            elif session.heartbeat and time.monotonic()-session.last_seen>session.lease_seconds:
                await close_session(session)
    asyncio.create_task(expire())
    try:
        await pc.setRemoteDescription(RTCSessionDescription(sdp=params['sdp'],type=params['type']))
        await pc.setLocalDescription(await pc.createAnswer())
        return web.json_response(dict(sdp=pc.localDescription.sdp,type=pc.localDescription.type))
    except Exception:
        await close_session(session)
        return web.json_response({'error':'Unable to create viewing session'},status=400)


async def streaming_lifecycle(app):
    task=asyncio.create_task(stream_loop())
    def failed(future):
        if not future.cancelled() and future.exception() is not None:
            import os
            os._exit(1)
    task.add_done_callback(failed)
    yield
    task.cancel()
    await asyncio.gather(task,return_exceptions=True)
    await asyncio.gather(*(close_session(s) for s in list(sessions.values())))


async def health(request):
    return web.json_response(dict(ready=True,frames=len(rf['frames']),actors=len(actors),peers=len(sessions),video_frames=video_sequence,session_isolation=True,active_sessions=sum(s.desired is not None for s in sessions.values()),connection_states=[s.pc.connectionState for s in sessions.values()]))


async def frame(request):
    return web.json_response({'error':'Use the isolated WebRTC session endpoint'},status=410)


async def cleanup(app):
    camera.stop();camera.destroy()
    for actor in actors.values():actor.destroy()

app=web.Application(client_max_size=65536)
app.cleanup_ctx.append(streaming_lifecycle)
app.router.add_post('/offer',offer)
app.router.add_post('/render',frame)
app.router.add_get('/health',health)
app.on_cleanup.append(cleanup)
web.run_app(app,host='127.0.0.1',port=5001)
