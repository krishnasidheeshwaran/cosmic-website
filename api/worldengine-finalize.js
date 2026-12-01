import {timingSafeEqual} from 'node:crypto';
import {database,ensureSessions,flushExpired} from '../lib/worldengine-alerts.js';
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST'){res.statusCode=405;res.end();return;}
 const expected=process.env.WORLDENGINE_REPORT_SECRET;
 const actual=req.headers.authorization||'';
 if(!expected||Buffer.byteLength(actual)!==Buffer.byteLength('Bearer '+expected)||!timingSafeEqual(Buffer.from(actual),Buffer.from('Bearer '+expected))){res.statusCode=403;res.end();return;}
 try{const sql=database();await ensureSessions(sql);const result=await flushExpired(sql);res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));}
 catch(error){console.error('Session finalizer failed',error.code||'unknown');res.statusCode=503;res.end();}
}
