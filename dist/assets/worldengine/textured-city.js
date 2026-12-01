import * as THREE from './vendor/three.module.js';

export async function loadTexturedCity(scene, report) {
 const base='/assets/worldengine/city-v1/';
 const response=await fetch(base+'manifest.json');
 if(!response.ok)throw Error('Textured scene manifest unavailable');
 const manifest=await response.json();
 const textures=new Map();
 const pendingTextures=[];
 const loader=new THREE.TextureLoader();
 const textureFor=name=>{
  if(!textures.has(name)){
   let resolveTexture,rejectTexture;
   pendingTextures.push(new Promise((resolve,reject)=>{resolveTexture=resolve;rejectTexture=reject;}));
   const texture=loader.load(base+name,resolveTexture,undefined,rejectTexture);
   texture.colorSpace=THREE.SRGBColorSpace;
   texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
   texture.anisotropy=4;
   textures.set(name,texture);
  }
  return textures.get(name);
 };
 let completed=0;
 const queue=[...manifest.assets];
 async function worker(){
  while(queue.length){
   const asset=queue.shift();
   const response=await fetch(base+asset.file);
   if(!response.ok)throw Error('Scene geometry unavailable');
   const buffer=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
   const materials=asset.materials.map(m=>new THREE.MeshStandardMaterial({
    map:m.texture?textureFor(m.texture):null,
    color:m.texture?0xffffff:0xabb1b5,alphaTest:asset.asset.includes('/Vegetation/')?.45:0,roughness:.85,side:THREE.DoubleSide
   }));
   for(const part of asset.parts){
    const geometry=new THREE.BufferGeometry();
    for(const [field,attribute,size] of [['positions','position',3],['normals','normal',3],['uv','uv',2]]){
     const value=part[field];
     let array;
     if(field==='positions'){
      const packed=new Uint16Array(buffer,value.offset,value.count);array=new Float32Array(value.count);
      for(let j=0;j<array.length;j++)array[j]=value.minimum[j%3]+packed[j]/65535*value.span[j%3];
     }else if(field==='normals'){array=new Int8Array(buffer,value.offset,value.count);}
     else array=new Float32Array(buffer,value.offset,value.count);
     geometry.setAttribute(attribute,new THREE.BufferAttribute(array,size,field==='normals'));
    }
    geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(buffer,part.indices.offset,part.indices.count),1));
    const mesh=new THREE.InstancedMesh(geometry,materials[part.material]||materials[0],asset.instances.length);
    const transform=new THREE.Object3D();
    for(const [i,instance] of asset.instances.entries()){
     transform.position.fromArray(instance.sionna_position_m);
     const [yaw,pitch,roll]=instance.sionna_orientation_rad;
     transform.rotation.set(roll,pitch,yaw,'ZYX');
     transform.scale.fromArray(instance.sionna_scaling);
     transform.updateMatrix();
     mesh.setMatrixAt(i,transform.matrix);
    }
    mesh.computeBoundingSphere();
    scene.add(mesh);
   }
   completed++;
   report(completed,manifest.assets.length);
  }
 }
 await Promise.all(Array.from({length:8},worker));
 await Promise.all(pendingTextures);
 return manifest;
}
