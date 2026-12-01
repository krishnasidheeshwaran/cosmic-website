"""Website-only signaling gateway; native WebRTC media bypasses this proxy."""
from aiohttp import web,ClientSession,ClientTimeout
async def proxy(request):
    action=request.match_info['action']
    if action not in ('offer','render'):raise web.HTTPNotFound()
    async with ClientSession(timeout=ClientTimeout(total=25)) as session:
        async with session.post('http://127.0.0.1:5001/'+action,data=await request.read(),headers={'Content-Type':'application/json'}) as response:
            return web.Response(status=response.status,body=await response.read(),content_type='application/json',headers={'Cache-Control':'no-store'})
async def health(request):
    async with ClientSession(timeout=ClientTimeout(total=5)) as session:
        async with session.get('http://127.0.0.1:5001/health') as response:
            return web.Response(status=response.status,body=await response.read(),content_type='application/json')
app=web.Application(client_max_size=65536)
app.add_routes([web.post('/worldengine/{action}',proxy),web.get('/health',health)])
web.run_app(app,host='0.0.0.0',port=5000)
