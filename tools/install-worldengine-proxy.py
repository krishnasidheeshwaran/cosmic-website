from pathlib import Path
path=Path('/home/ubuntu/cosmic-demo-bridge/rtc_bridge.py')
source=path.read_text()
backup=path.with_name('rtc_bridge.before_worldengine.py')
if not backup.exists():
    backup.write_text(source)
addition="""
async def worldengine_proxy(request):
    from aiohttp import ClientSession, ClientTimeout
    data=await request.read()
    if len(data)>65536:
        return web.Response(status=413)
    try:
        async with ClientSession(timeout=ClientTimeout(total=20)) as session:
            async with session.post('http://127.0.0.1:5001/'+('offer' if request.path.endswith('/offer') else 'render'),data=data,headers={'Content-Type':'application/json'}) as upstream:
                return web.Response(body=await upstream.read(),status=upstream.status,content_type='application/json',headers={'Cache-Control':'no-store'})
    except Exception:
        return web.json_response({'error':'Native renderer unavailable'},status=503)

"""
if 'async def worldengine_proxy' not in source:
    source=source.replace('app=web.Application(',addition+'app=web.Application(')
    source=source.replace("web.get('/health',health),","web.post('/worldengine/offer',worldengine_proxy),web.post('/worldengine/render',worldengine_proxy),web.get('/health',health),")
    path.write_text(source)
