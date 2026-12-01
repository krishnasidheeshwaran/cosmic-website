import nodemailer from 'nodemailer';
import {neon} from '@neondatabase/serverless';

export function database(){return neon(process.env.DATABASE_URL);}
export async function ensureSessions(sql){
 await sql`CREATE TABLE IF NOT EXISTS worldengine_visit_sessions (
  id uuid PRIMARY KEY, sequence bigint NOT NULL, snapshot text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL, initial_state text NOT NULL DEFAULT 'pending',
  final_state text NOT NULL DEFAULT 'pending', end_reason text NOT NULL DEFAULT 'inactivity expiry')`;
}
export async function saveSession(sql,{id,sequence,text,leaving}){
 return sql`INSERT INTO worldengine_visit_sessions(id,sequence,snapshot,expires_at,end_reason)
 VALUES(${id},${sequence},${text},CASE WHEN ${leaving} THEN now() ELSE now()+interval '5 minutes' END,CASE WHEN ${leaving} THEN 'page left' ELSE 'inactivity expiry' END)
 ON CONFLICT(id) DO UPDATE SET sequence=EXCLUDED.sequence,snapshot=EXCLUDED.snapshot,updated_at=now(),expires_at=EXCLUDED.expires_at,end_reason=EXCLUDED.end_reason
 WHERE worldengine_visit_sessions.sequence<EXCLUDED.sequence AND worldengine_visit_sessions.final_state='pending' AND worldengine_visit_sessions.end_reason!='page left'
 RETURNING id`;
}
export function mailTransport(){return nodemailer.createTransport({
 host:process.env.SMTP_HOST,port:Number(process.env.SMTP_PORT||587),secure:process.env.SMTP_SECURE==='true',requireTLS:process.env.SMTP_SECURE!=='true',
 auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASSWORD},connectionTimeout:8000,socketTimeout:10000
});}
export async function deliver(sql,row,kind,transport=mailTransport()){
 // Claims are durable and never automatically retried after an ambiguous SMTP result.
 // This prevents duplicate alerts from beacons, concurrent requests or worker retries.
 try{
  await transport.sendMail({from:process.env.SMTP_FROM,to:'alerts@cosmicperception.com',
   messageId:`<worldengine-${row.id}-${kind}@cosmicperception.com>`,
   subject:kind==='initial'?'World engine page visit':'World engine final session report',
   text:(kind==='final'?`Final consolidated report\nSession ended: ${row.end_reason}\n\n`:'Initial visit alert\n\n')+row.snapshot});
  if(kind==='initial')await sql`UPDATE worldengine_visit_sessions SET initial_state='sent' WHERE id=${row.id}`;
  else await sql`UPDATE worldengine_visit_sessions SET final_state='sent' WHERE id=${row.id}`;
  return true;
 }catch(error){
  console.error('World engine mail delivery needs review',kind,row.id,error.code||'unknown');
  if(kind==='initial')await sql`UPDATE worldengine_visit_sessions SET initial_state='failed' WHERE id=${row.id}`;
  else await sql`UPDATE worldengine_visit_sessions SET final_state='failed' WHERE id=${row.id}`;
  return false;
 }
}
export async function sendInitial(sql,id,transport){
 const rows=await sql`UPDATE worldengine_visit_sessions SET initial_state='sending' WHERE id=${id} AND initial_state='pending' RETURNING *`;
 for(const row of rows)await deliver(sql,row,'initial',transport);
}
export async function flushExpired(sql,transport){
 const rows=await sql`WITH candidates AS (
 SELECT id FROM worldengine_visit_sessions WHERE final_state='pending' AND initial_state IN ('sent','failed') AND expires_at<=now()
 ORDER BY expires_at LIMIT 10 FOR UPDATE SKIP LOCKED)
 UPDATE worldengine_visit_sessions s SET final_state='sending' FROM candidates c WHERE s.id=c.id RETURNING s.*`;
 const results=await Promise.all(rows.map(row=>deliver(sql,row,'final',transport)));
 return {claimed:rows.length,sent:results.filter(Boolean).length};
}
