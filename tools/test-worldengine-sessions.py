"""Regression checks for ownership of delayed CARLA camera frames."""
import ast,queue,unittest
from pathlib import Path
from types import SimpleNamespace as NS
source=ast.parse(Path('tools/native-worldengine-renderer.py').read_text(encoding='utf-8'))
class RoutingTest(unittest.TestCase):
 def test_heartbeat_does_not_require_a_new_render(self):
  node=next(n for n in source.body if isinstance(n,ast.FunctionDef) and n.name=='state_key')
  env={};exec(compile(ast.Module(body=[node],type_ignores=[]),'renderer','exec'),env)
  state={'index':10,'camera':{'position':[1,2,3],'yaw':4,'pitch':5},'seq':1}
  heartbeat={**state,'seq':99}
  self.assertEqual(env['state_key'](state),env['state_key'](heartbeat))
  self.assertNotEqual(env['state_key'](state),env['state_key']({**state,'index':11}))
 def test_delayed_frames_keep_session_actor_and_camera(self):
  images=queue.Queue();camera=NS(id=2,pose=None);camera.set_transform=lambda pose:setattr(camera,'pose',pose)
  actor=NS(id=1,pose=None);actor.set_transform=lambda pose:setattr(actor,'pose',pose)
  class World:
   counter=0;pending=[]
   def tick(self):
    self.counter+=1
    self.pending.append(NS(frame=self.counter,camera=camera.pose,actor=actor.pose))
    if len(self.pending)>2:images.put(self.pending.pop(0))
    return self.counter
  env={'previous_index':None,'records':{i:[{'actor_id':1,'pose':{'carla_rotation_rpy_deg':[0,0,i],'carla_location_m':[i,0,0]}}] for i in range(5)},'rf':{'frames':[{'frame':i} for i in range(5)]},'actors':{1:actor},'camera':camera,'world':World(),'images':images,'pose_history':{},'carla':NS(command=NS(ApplyTransform=lambda actor,pose:(actor,pose)),Location=lambda *x:x,Rotation=lambda **x:x,Transform=lambda loc,rot:(loc,rot))}
  def apply(commands,tick):
   for identity,pose in commands:(actor if identity==1 else camera).set_transform(pose)
   return [NS(error=None) for item in commands]
  env['client']=NS(apply_batch_sync=apply)
  node=next(n for n in source.body if isinstance(n,ast.FunctionDef) and n.name=='tick_stream')
  exec(compile(ast.Module(body=[node],type_ignores=[]),'renderer','exec'),env)
  owners=[NS(id=str(i),closed=False) for i in range(3)];received={o.id:[] for o in owners}
  for turn in range(30):
   owner=owners[turn%3];index=int(owner.id)
   if owner.id=='0' and turn>12:index=4
   state={'index':index,'camera':{'position':[10+int(owner.id),20,30],'yaw':int(owner.id)*30,'pitch':-40}}
   for image,actual,metadata in env['tick_stream'](owner,state):
    self.assertEqual(image.actor[0][0],metadata['index'])
    self.assertEqual(image.camera[0],tuple(metadata['camera']['position']))
    self.assertEqual(image.camera[0][0],10+int(actual.id))
    received[actual.id].append(metadata['index'])
  self.assertTrue(all(received.values()))
  self.assertEqual(set(received['1']),{1});self.assertEqual(set(received['2']),{2});self.assertEqual(set(received['0']),{0,4})
if __name__=='__main__':unittest.main()
