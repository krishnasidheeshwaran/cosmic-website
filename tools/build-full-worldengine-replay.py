"""Build a continuous 600-second presentation replay from frozen RF inputs.

No fitting or RF capture. Actor truth is opened only after inference is sealed.
"""
import argparse, gzip, json, sys
from pathlib import Path
import numpy as np

p=argparse.ArgumentParser()
p.add_argument('--data-root',type=Path,required=True)
p.add_argument('--scripts',type=Path,required=True)
p.add_argument('--output',type=Path,required=True)
a=p.parse_args();sys.path.insert(0,str(a.scripts));a.output.mkdir(parents=True,exist_ok=False)
from archive_rf_chunk import sha
from learned_rf_affinity import FeatureBank,replay,compile_model
from evaluate_rf_learning_spatial import peaks
from export_shared_world import convert_frame
root=a.data_root; association=root/'learned-association-v1';modelroot=root/'rf-learning-model-v1/rf_map'
gridroot=root/'rf-learning-grid-v1';capture=root/'full-city-rf-paths-20261126-v3/capture'
selection=json.loads((association/'classwise-final/selection.json').read_text())
report=json.loads((association/'classwise-final/report.json').read_text())
map_path=next(Path(x) for x in report['sources'] if 'motion' in x and x.endswith('.json'))
grid=json.loads((gridroot/'metadata.json').read_text())['grid']
thresholds=json.loads((modelroot/'spatial-evaluation.json').read_text())['thresholds_selected_on_validation']
paths=[association/'frozen-training-cpu/training_predictions.npz',modelroot/'validation_predictions.npz',modelroot/'test_predictions.npz']
probabilities={}
for path in paths:
 with np.load(path,allow_pickle=False) as data:
  for frame,value in zip(data['frame_indices'],data['probabilities']):
   assert int(frame) not in probabilities
   probabilities[int(frame)]=value.copy()
with np.load(gridroot/'inputs.npz',allow_pickle=False) as data:
 frames=data['frame_indices'];x=data['X']
assert np.array_equal(frames,np.arange(10,12001,10))
missing=np.array([i for i,f in enumerate(frames) if int(f) not in probabilities])
print(json.dumps(dict(stage='inputs',archived=len(probabilities),missing=len(missing))),flush=True)
import torch
from torch import nn
torch.set_num_threads(4);torch.use_deterministic_algorithms(True)
checkpoint=torch.load(modelroot/'checkpoint.pt',map_location='cpu',weights_only=True)
assert checkpoint['mode']=='rf_map'
model=nn.Sequential(nn.Conv2d(14,24,3,padding=1),nn.ReLU(),nn.Conv2d(24,24,3,padding=1),nn.ReLU(),nn.Conv2d(24,2,3,padding=1))
model.load_state_dict(checkpoint['state_dict']);model.eval()
mean=checkpoint['mean'].numpy();std=checkpoint['std'].numpy()
def predict(indices):
 with torch.no_grad():
  values=(x[indices].astype('float32')-mean[None,:,None,None])/std[None,:,None,None]
  return torch.sigmoid(model(torch.from_numpy(values))).numpy()
check=np.flatnonzero((frames>=6400)&(frames<=6470));computed=predict(check)
reference=np.array([probabilities[int(frames[i])] for i in check]);difference=np.abs(computed-reference)
assert difference.max()<=.002 and difference.mean()<=2e-5
for current,old in zip(computed,reference):
 for c in range(2):assert np.array_equal(peaks(current[c],thresholds[c],grid['origin_xy_m'],grid['resolution_m']),peaks(old[c],thresholds[c],grid['origin_xy_m'],grid['resolution_m']))
for start in range(0,len(missing),8):
 batch=missing[start:start+8]
 for i,value in zip(batch,predict(batch)):probabilities[int(frames[i])]=value
print(json.dumps(dict(stage='inference_complete',frames=len(probabilities))),flush=True)
del x
values=np.array([probabilities[int(f)] for f in frames]);assert np.isfinite(values).all()
np.savez_compressed(a.output/'probabilities.npz',frame_indices=frames,probabilities=values)
samples=[(int(f),[peaks(v[c],thresholds[c],grid['origin_xy_m'],grid['resolution_m']) for c in range(2)]) for f,v in zip(frames,values)]
bank=FeatureBank(frames,values,grid,json.loads(map_path.read_text()))
models={k:compile_model(v) for k,v in json.loads((association/'pilot/models.json').read_text()).items()}
parts={name:replay(samples,bank,models,*selection['configs'][name])[0] for name in set(selection['selected'].values())}
rows=[dict(frame=int(f),classes=[parts[selection['selected'][name]][i]['classes'][c] for c,name in enumerate(('vehicle','human'))]) for i,f in enumerate(frames)]
with gzip.open(a.output/'selected-states.jsonl.gz','wt') as out:
 for row in rows:out.write(json.dumps(row,allow_nan=False)+'\n')
world=json.loads((association/'classwise-final/viewer/world-state.json').read_text())
world['frames']=[dict(frame=0,time_s=0.,objects=[])]+[convert_frame(row) for row in rows]
world['metadata'].update(mode='600-second recorded demonstration; includes training and validation intervals',inference_source_sha256=sha(a.output/'selected-states.jsonl.gz'),initial_frame='No RF sample at t=0; empty inference until first measurement at 0.5 seconds',temporal_state='Continuous causal tracking; no reset at previous split boundaries')
(a.output/'world-state.json').write_text(json.dumps(world,separators=(',',':'),allow_nan=False))
# Inference is sealed above. Ground truth is only for the separately toggled overlay.
evaluation=[]
with np.load(capture/'audit.npz',allow_pickle=False) as archive:
 truth={key:archive[key] for key in ('actor_ids','actor_kinds','position_sionna_m','yaw_sionna_rad')}
 for f in [0,*map(int,frames)]:
  objects=[dict(id=str(int(identity)),**{'class':'vehicle' if truth['actor_kinds'][c]=='moving' else 'human'},position_m=truth['position_sionna_m'][f,c].tolist(),yaw_rad=float(truth['yaw_sionna_rad'][f,c])) for c,identity in enumerate(truth['actor_ids'])]
  evaluation.append(dict(frame=f,objects=objects))
reference=dict(scope='Evaluation overlay only',frames=evaluation)
for name,data in [('rf-600-v1',world),('reference-600-v1',reference)]:
 with gzip.open(a.output/(name+'.json.gz'),'wt') as out:json.dump(data,out,separators=(',',':'),allow_nan=False)
provenance=dict(frames=len(world['frames']),duration_s=600,selection=selection['selected'],archived_probability_frames=1200-len(missing),new_probability_frames=len(missing),max_numerical_difference=float(difference.max()),inputs={str(path):sha(path) for path in [*paths,modelroot/'checkpoint.pt',association/'pilot/models.json',map_path,gridroot/'inputs.npz']},rf_sha256=sha(a.output/'rf-600-v1.json.gz'),reference_sha256=sha(a.output/'reference-600-v1.json.gz'))
(a.output/'provenance.json').write_text(json.dumps(provenance,indent=2));print(json.dumps(provenance),flush=True)
