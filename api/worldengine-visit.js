import nodemailer from 'nodemailer';
import {neon} from '@neondatabase/serverless';
import {createHash} from 'node:crypto';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const finish = status => { res.statusCode = status; res.end(); };
  if (req.method !== 'POST') return finish(405);
  if (!req.headers.origin || new URL(req.headers.origin).host !== req.headers.host) return finish(403);
  if (!req.headers['content-type']?.startsWith('application/json')) return finish(415);
  try {
    let body = req.body;
    if (body === undefined) {
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 4096) return finish(413);
      }
      body = JSON.parse(raw);
    }
    if (typeof body === 'string') body = JSON.parse(body);
    if (JSON.stringify(body).length > 4096) return finish(413);
    const clean = value => String(value || 'Unavailable').slice(0, 500);
    const now = new Date();
    let zone = clean(body.timezone);
    let local;
    try { local = now.toLocaleString('en-GB', {timeZone: zone}); }
    catch { zone = 'Unavailable'; local = 'Unavailable'; }
    if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASSWORD || !process.env.SMTP_FROM) return finish(503);
    if (!process.env.DATABASE_URL) return finish(503);
    const sql = neon(process.env.DATABASE_URL);
    await sql`CREATE TABLE IF NOT EXISTS worldengine_alert_limits (key text PRIMARY KEY, started timestamptz NOT NULL DEFAULT now(), attempts integer NOT NULL DEFAULT 1)`;
    const key = createHash('sha256').update(String(req.headers['x-vercel-forwarded-for'] || req.socket?.remoteAddress || 'unknown')).digest('hex');
    const [limit] = await sql`INSERT INTO worldengine_alert_limits(key) VALUES (${key}) ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN worldengine_alert_limits.started < now()-interval '1 minute' THEN 1 ELSE worldengine_alert_limits.attempts+1 END, started=CASE WHEN worldengine_alert_limits.started < now()-interval '1 minute' THEN now() ELSE worldengine_alert_limits.started END RETURNING attempts`;
    if(limit.attempts>20) return finish(429);
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true', requireTLS: process.env.SMTP_SECURE !== 'true',
      auth: {user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD},
      connectionTimeout: 8000, socketTimeout: 10000
    });
    const geo = ['city','country-region','country'].map(key => clean(req.headers['x-vercel-ip-'+key])).join(', ');
    await transport.sendMail({
      from: process.env.SMTP_FROM, to: 'alerts@cosmicperception.com',
      subject: body.kind==='engagement'?'World engine engagement summary':'World engine page visit',
      text: [
        'Page: /worldengine', 'Session: '+clean(body.sessionId), 'Report: '+clean(body.reason), 'Session started (UTC, browser reported): '+clean(body.startedAt), 'UTC: '+now.toISOString(),
        'IST: '+now.toLocaleString('en-GB',{timeZone:'Asia/Kolkata'}),
        'Visitor local: '+local+' ('+zone+', browser reported)',
        'Approximate location: '+geo,
        'IP: '+clean(req.headers['x-vercel-forwarded-for']),
        'Browser: '+clean(req.headers['user-agent']),
        'Device: '+clean(body.device), 'Viewport: '+clean(body.viewport),
        'Language: '+clean(body.language), 'Referrer origin: '+clean(body.referrer),
        ...engagementLines(body.engagement)
      ].join('\n')
    });
    return finish(204);
  } catch (error) {
    console.error('World engine alert failed', error.code || 'unknown');
    return finish(502);
  }
}

export function engagementLines(data) {
  if (!data || typeof data !== 'object') return [];
  const number = x => Number.isFinite(Number(x)) ? Math.max(0, Math.min(31536000, Math.round(Number(x)))) : 0;
  const c = data.counts || {}, g = data.guide || {};
  const steps = Array.isArray(g.practiced) ? new Set(g.practiced.filter(x => [1,2,3,4,5].includes(x))).size : 0;
  return [
    '', 'Cumulative engagement for this session (browser reported; do not add reports together):',
    'Total elapsed: '+number(data.elapsed_s)+' seconds',
    'Visible-tab time: '+number(data.visible_s)+' seconds (not a guarantee of attention)',
    'Walkthrough completed: '+(g.completed===true?'Yes - 5/5':'No - '+steps+'/5'),
    'Guide opened: '+number(g.shown)+'; skipped: '+number(g.skipped),
    'Play clicks: '+number(c.play)+'; Pause clicks: '+number(c.pause),
    'Reset view clicks: '+number(c.reset)+'; Top view clicks: '+number(c.top),
    'Ground-truth enabled: '+number(c.truth_on)+'; disabled: '+number(c.truth_off)+'; currently: '+(data.truth_enabled===true?'on':'off'),
    'Playback speed changes: '+number(c.speed_changes)+'; current speed: '+(data.speed==='2'?'2x':'1x'),
    'Tab hide / page leave events: '+number(c.tab_hides),
    'Exit reports are best effort; browser termination or network loss may prevent delivery.'
  ];
}
