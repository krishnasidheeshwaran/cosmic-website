import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {neon} from '@neondatabase/serverless';
import {ensureSessions,saveSession,sendInitial,flushExpired} from '../lib/worldengine-alerts.js';
const db=neon(process.env.DATABASE_URL),name='worldengine_test_'+randomUUID().replaceAll('-','');
const sql=(strings,...values)=>{const parts=strings.map(s=>s.replaceAll('worldengine_visit_sessions',name));parts.raw=parts;return db(parts,...values)};
const messages=[],transport={sendMail:async m=>{messages.push(m)}};
const id=randomUUID();
try{
 await ensureSessions(sql);
 await saveSession(sql,{id,sequence:1,text:'initial',leaving:false});
 await Promise.all([sendInitial(sql,id,transport),sendInitial(sql,id,transport)]);
 assert.equal(messages.length,1);
 await saveSession(sql,{id,sequence:3,text:'latest cumulative activity',leaving:false});
 await saveSession(sql,{id,sequence:2,text:'stale activity',leaving:false});
 await sendInitial(sql,id,transport);await flushExpired(sql,transport);assert.equal(messages.length,1);
 await saveSession(sql,{id,sequence:4,text:'final activity',leaving:true});
 await saveSession(sql,{id,sequence:5,text:'late heartbeat',leaving:false});
 await Promise.all([flushExpired(sql,transport),flushExpired(sql,transport)]);
 assert.equal(messages.length,2);assert.match(messages[1].text,/final activity/);assert.doesNotMatch(messages[1].text,/late heartbeat/);
 await flushExpired(sql,transport);assert.equal(messages.length,2);
 const idle=randomUUID();await saveSession(sql,{id:idle,sequence:1,text:'last saved activity',leaving:false});await sendInitial(sql,idle,transport);
 await sql`UPDATE worldengine_visit_sessions SET expires_at=now()-interval '1 second' WHERE id=${idle}`;
 await flushExpired(sql,transport);assert.equal(messages.length,4);assert.match(messages[3].text,/inactivity expiry/);
 console.log('Database tests passed: one initial + one final, concurrent deduplication, stale updates, page exit and inactivity expiry. SMTP mocked.');
}finally{await db.query('DROP TABLE IF EXISTS '+name);}
