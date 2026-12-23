import asyncio, sys, time, json, threading, http.server, functools, os
PAGE=os.environ.get('PAGE','index.html')
def _serve():
    h=functools.partial(http.server.SimpleHTTPRequestHandler,directory=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    http.server.SimpleHTTPRequestHandler.log_message=lambda *a:None
    http.server.ThreadingHTTPServer(('127.0.0.1',8123),h).serve_forever()
threading.Thread(target=_serve,daemon=True).start()
from playwright.async_api import async_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
views = sys.argv[1].split(',') if len(sys.argv) > 1 else ['hero']
setp = json.loads(sys.argv[2]) if len(sys.argv) > 2 else None
W, H = 1280, 760

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome',
            args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--allow-file-access-from-files'])
        pg = await b.new_page(viewport={'width': W, 'height': H})
        pg.on('console', lambda m: print('CONSOLE', m.type, m.text[:3000] if 'Shader' in m.text else m.text[:400]) if (m.type=='error' or 'merge' in m.text or 'impostors' in m.text or 'suburbs' in m.text or m.text.startswith('town') or m.text.startswith('TEST')) else None)
        pg.on('pageerror', lambda e: print('PAGEERROR', e))
        async def route(r):
            rel = r.request.url.split('three@0.170.0/')[1]
            await r.fulfill(path=f'{ROOT}/node_modules/three/{rel}', headers={'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/javascript'})
        await pg.route('**/cdn.jsdelivr.net/npm/three@0.170.0/**', route)
        t0 = time.time()
        await pg.goto(f'http://127.0.0.1:8123/{PAGE}?test')
        await pg.wait_for_function('window.__ready', timeout=300000)
        r = await pg.evaluate('window.__ready')
        print('ready', r, round(time.time() - t0, 1), 's')
        if r != True:
            await b.close(); return
        if setp:
            await pg.evaluate(f'window.__set({json.dumps(setp)})')
        if len(sys.argv)>3:
            await pg.evaluate(sys.argv[3])
        for v in views:
            t1 = time.time()
            await pg.evaluate(f'window.__shot("{v}")')
            await pg.screenshot(path=f'{ROOT}/shots/{v}.jpg', type='jpeg', quality=88)
            print('shot', v, round(time.time() - t1, 1), 's', await pg.evaluate('JSON.stringify(window.__bench(2))'))
        if os.environ.get('EVAL_AFTER'):
            print('EVAL', await pg.evaluate(os.environ['EVAL_AFTER']))
        await b.close()

asyncio.run(main())
