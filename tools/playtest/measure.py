#!/usr/bin/env python3
"""Measure a *local production build*, using an ephemeral Chromium profile (never a real save)."""
import argparse
import functools
import json
import math
import os
import statistics
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import quote

from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass


def percentile(data, quantile):
    return round(sorted(data)[math.ceil(len(data) * quantile) - 1], 2) if data else None


def play_scene(page, url):
    t0 = time.perf_counter()
    page.goto(url, wait_until='domcontentloaded')
    start = page.get_by_role('button', name='Начать игру', exact=True)
    start.wait_for(timeout=150_000)
    setup_ms = round((time.perf_counter() - t0) * 1000)
    start.click(timeout=60_000)
    page.locator('.topbar__daymonth:visible').wait_for(timeout=90_000)
    page.evaluate('document.fonts.ready')
    day = page.locator('.topbar__daymonth').inner_text()
    return {'menuReadyMs': setup_ms, 'hudReadyMs': round((time.perf_counter() - t0) * 1000), 'day': day}


def smoke_keys(page):
    pause = page.locator('.topbar__pause')
    if pause.get_attribute('aria-pressed') != 'true':
        page.keyboard.press('Space')
    # Pointer and keyboard are real events. Measure handler-to-DOM, not network or monitor latency.
    page.evaluate('''() => {
      const p=document.querySelector('.topbar__pause'); window.__qaPauseMs=null;
      addEventListener('keydown', function handle(e) {
        if(e.code !== 'Space') return;
        removeEventListener('keydown',handle,true); const t=performance.now();
        const ob=new MutationObserver(() => {window.__qaPauseMs=performance.now()-t;ob.disconnect()});
        ob.observe(p,{attributes:true,attributeFilter:['aria-pressed']});
      },true);
    }''')
    page.keyboard.press('Space'); page.wait_for_function('window.__qaPauseMs !== null', timeout=15000)
    latency=page.evaluate('window.__qaPauseMs'); page.keyboard.press('Space')
    for key in ['1','2','3','4','5']:
        page.keyboard.press(key)
        pressed = page.locator('.topbar__pip--on')
        if pressed.count() != int(key):
            raise AssertionError('speed selection: '+key)
    page.keyboard.press('F3'); debug=page.locator('.debug:visible'); debug.wait_for()
    mode=debug.locator('.debug__row').filter(has_text='Режим карты').locator('.debug__value').first
    prev=mode.inner_text(); page.keyboard.press('m'); changed=mode.inner_text()
    if prev==changed: raise AssertionError('M did not change debug map mode')
    field=debug.locator('input[type="text"]'); field.focus(); page.keyboard.type('m5p')
    if field.input_value()!='m5p' or mode.inner_text()!=changed: raise AssertionError('text input consumed a shortcut')
    field.blur(); page.keyboard.press('F3'); debug.wait_for(state='hidden')
    return {'pauseHandlerToDOMms': round(latency,2),'fiveSpeeds':True,'mapModeAndTextFocus':True}


def atlas_keys(page):
    atlas = page.locator('.atlas-style')
    pause = page.locator('.topbar__pause')
    style = atlas.get_attribute('aria-pressed')
    clock = pause.get_attribute('aria-pressed')
    atlas.focus(); page.keyboard.press('Space')
    space = {'atlas': atlas.get_attribute('aria-pressed'), 'pause': pause.get_attribute('aria-pressed')}
    if space['atlas'] != style or space['pause'] == clock:
        raise AssertionError(f'Focused atlas consumed Space: atlas {style}, pause {clock}, after {space}')
    atlas.focus(); page.keyboard.press('Enter')
    enter = {'atlas': atlas.get_attribute('aria-pressed'), 'pause': pause.get_attribute('aria-pressed')}
    if enter['atlas'] == style or enter['pause'] != space['pause']:
        raise AssertionError(f'Enter did not exclusively toggle the atlas: {space} -> {enter}')
    return {'initial': {'atlas': style, 'pause': clock}, 'afterSpace': space, 'afterEnter': enter}


def decision_keys(page):
    pause = page.locator('.topbar__pause')
    page.keyboard.press('5')
    if pause.get_attribute('aria-pressed') == 'true': page.keyboard.press('Space')
    dialog = page.locator('.choice-modal:visible')
    first = dialog.locator('.choice-modal__option:enabled').first
    # No injected save or hidden game state: wait for a real early decision at x30.
    first.wait_for(timeout=240000)
    title = dialog.locator('.choice-modal__title').inner_text()
    name = first.locator('.choice-modal__name').inner_text()
    first.focus(); page.keyboard.press('Space')
    if not dialog.count() or dialog.locator('.choice-modal__title').inner_text() != title:
        raise AssertionError('Space resolved an actual pending decision')
    first.focus(); page.keyboard.press('Enter')
    page.wait_for_function("""title => !document.querySelector('.choice-modal:not([hidden])') ||
      document.querySelector('.choice-modal__title')?.innerText !== title""",arg=title,timeout=10000)
    return {'event': title, 'option': name, 'spaceKeptDecision': True, 'enterSelected': True}


def sample(page, seconds):
    return page.evaluate('''async ms => {
      const samples=[]; const start=performance.now(); let last;
      return await new Promise(resolve=>{function frame(now){if(last!==undefined)samples.push(now-last);last=now;
        if(now-start>=ms)resolve(samples);else requestAnimationFrame(frame)}requestAnimationFrame(frame)})
    }''',seconds*1000)


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--dist',type=Path,default=Path('dist'));ap.add_argument('--browser',default=os.getenv('CHROMIUM_BIN'))
    ap.add_argument('--seed',default='qa-soak');ap.add_argument('--size',choices=['small','medium','large'],default='small')
    ap.add_argument('--viewports',default='1280x720,1600x900,1920x1080');ap.add_argument('--seconds',type=int,default=5)
    ap.add_argument('--dpr',type=float,default=1,help='Device scale factor, recorded with the results');ap.add_argument('--capture',action='store_true',help='Also save full size screenshots (can stall software GPUs)')
    ap.add_argument('--decision-keys',action='store_true',help='Wait for a live choice, then verify Space does not select and Enter does')
    ap.add_argument('--atlas-keys',action='store_true',help='Check focused atlas cannot steal Space; Enter changes atlas only')
    ap.add_argument('--software',action='store_true',help='Use ANGLE SwiftShader; not a GPU benchmark')
    ap.add_argument('--out',type=Path,required=True);args=ap.parse_args()
    if not (args.dist/'index.html').is_file(): ap.error('Build the production dist first: npm run build')
    if args.seconds<1: ap.error('seconds must be positive')
    sizes=[tuple(map(int,s.split('x'))) for s in args.viewports.split(',')];args.out.mkdir(parents=True,exist_ok=True)
    server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(args.dist.resolve())))
    Thread(target=server.serve_forever,daemon=True).start(); url=f'http://127.0.0.1:{server.server_port}/#{quote(args.seed,safe="")}?size={args.size}'
    try:
        with sync_playwright() as pw:
            flags=(['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist',
                    '--in-process-gpu','--no-zygote','--renderer-process-limit=1','--num-raster-threads=1'] if args.software else [])
            for width,height in sizes:
                with pw.chromium.launch(executable_path=args.browser,headless=True,args=flags) as browser:
                    context=browser.new_context(viewport={'width':width,'height':height},device_scale_factor=args.dpr)
                    page=context.new_page(); errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
                    meta=play_scene(page,url)
                    if args.capture: page.screenshot(path=str(args.out/f'{width}x{height}.png'),timeout=45000)
                    renderer=page.evaluate('''() => {const cs=[...document.querySelectorAll('canvas')];
                      for(const c of cs) { const g=c.getContext('webgl2'); if(!g)continue;
                        const e=g.getExtension('WEBGL_debug_renderer_info'); return e?g.getParameter(e.UNMASKED_RENDERER_WEBGL):g.getParameter(g.RENDERER) }return null}''')
                    times=sample(page,args.seconds); keys=smoke_keys(page)
                    if args.atlas_keys: keys['focusedAtlasKeys']=atlas_keys(page)
                    if args.decision_keys: keys['focusedDecisionKeys']=decision_keys(page)
                    cdp=context.new_cdp_session(page); heap=cdp.send('Runtime.getHeapUsage')['usedSize']
                    row={**meta,'seed':args.seed,'dpr':args.dpr,'size':args.size,'viewport':[width,height], 'browser':browser.version,
                         'renderer':renderer,'jsHeapBytes':heap,'frameCount':len(times),
                         'rafMedianMs':round(statistics.median(times),2) if times else None,'rafP95Ms':percentile(times,.95),
                         'errors':errors,**keys}
                    print(json.dumps(row,ensure_ascii=False),flush=True);(args.out/f'{width}x{height}.json').write_text(json.dumps(row,ensure_ascii=False,indent=2)+'\n')
                    context.close()
                    if not renderer or errors or len(times)<2: raise RuntimeError('No valid WebGL samples or page errors')
    finally: server.shutdown(); server.server_close()


if __name__=='__main__': main()
