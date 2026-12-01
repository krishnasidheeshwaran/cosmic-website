export default async function handler(req,res) {
 res.setHeader('Cache-Control','no-store');
 res.setHeader('Content-Type','application/json');
 if(req.method!=='POST'){res.statusCode=405;res.end('{}');return;}
 if(req.headers.origin && new URL(req.headers.origin).host!==req.headers.host){res.statusCode=403;res.end('{}');return;}
 try{
  let body=req.body;
  if(body===undefined){let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>4096){res.statusCode=413;res.end('{}');return;}}body=JSON.parse(raw);}
  if(typeof body==='string')body=JSON.parse(body);
  const encoded=JSON.stringify(body);
  if(encoded.length>4096){res.statusCode=413;res.end('{}');return;}
  const upstream=await fetch('http://34.231.145.179:5000/worldengine/render',{
   method:'POST',headers:{'Content-Type':'application/json'},body:encoded,signal:AbortSignal.timeout(18000)
  });
  res.statusCode=upstream.status;
  res.end(await upstream.text());
 }catch{res.statusCode=503;res.end(JSON.stringify({error:'Native CARLA renderer unavailable'}));}
}
