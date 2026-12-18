#!/usr/bin/env python3
"""Exercise one production game for 10+ min; switch twice without replacing the browser tab."""
import argparse
import functools
import json
import math
import os
import statistics
import time
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import quote

from playwright.sync_api import sync_playwright
from measure import Quiet


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--dist', type=Path, default=Path('dist'))
    p.add_argument('--browser', default=os.getenv('CHROMIUM_BIN'))
    p.add_argument('--out', required=True, type=Path)
    p.add_argument('--seed', default='qa-soak')
    p.add_argument('--seconds', default=605, type=int)
    p.add_argument('--switches', default=2, type=int)
    p.add_argument('--gc-diagnostic', action='store_true', help='Separate memory experiment: force GC at each loaded world, not a normal soak')
    p.add_argument('--dpr', default=1, type=float)
    p.add_argument('--software', action='store_true')
    p.add_argument('--check-speed-a11y', action='store_true', help='Verify exact aria-pressed on the five speed controls')
    args = p.parse_args()
    if args.seconds <= 0 or args.dpr <= 0 or args.switches < 0 or not (args.dist / 'index.html').is_file():
        p.error('Positive seconds/DPR and an existing dist/index.html are required')
    args.out.parent.mkdir(parents=True, exist_ok=True)
    flags = ['--no-zygote', '--in-process-gpu', '--renderer-process-limit=1', '--num-raster-threads=1',
             '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] if args.software else []
    with ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(args.dist.resolve()))) as server, \
            args.out.open('x') as out, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        origin = f'http://127.0.0.1:{server.server_port}/#'
        errors = []

        def report(**row):
            out.write(json.dumps(row, ensure_ascii=False) + '\n')
            out.flush()

        def failure(e):
            errors.append(str(e))
            report(error=str(e))

        with pw.chromium.launch(executable_path=args.browser, args=flags) as browser:
            page = browser.new_page(viewport={'width': 1280, 'height': 720}, device_scale_factor=args.dpr)
            cdp = page.context.new_cdp_session(page)
            page.on('pageerror', failure)
            page.on('crash', lambda _: failure('renderer crashed'))

            def world(seed):
                start = time.monotonic()
                page.goto(origin + quote(seed, safe='') + '?size=small', wait_until='domcontentloaded')
                page.get_by_role('button', name='Начать игру', exact=True).click(timeout=150000)
                page.locator('.topbar__daymonth:visible').wait_for(timeout=90000)
                page.evaluate('document.fonts.ready')
                page.wait_for_timeout(500)
                return time.monotonic() - start

            def heap():
                row = {'heapBytes': cdp.send('Runtime.getHeapUsage')['usedSize']}
                if args.gc_diagnostic:
                    cdp.send('HeapProfiler.collectGarbage')
                    row['afterGcHeapBytes'] = cdp.send('Runtime.getHeapUsage')['usedSize']
                return row

            duration = world(args.seed)
            report(seed=args.seed, dpr=args.dpr, browser=browser.version, startSeconds=round(duration, 2), **(heap() if args.gc_diagnostic else {}))
            pause = page.locator('.topbar__pause')
            if args.check_speed_a11y:
                speeds = page.locator('.topbar__pip')
                for index in range(5):
                    page.keyboard.press(str(index + 1))
                    actual = speeds.evaluate_all("els => els.map(el => el.getAttribute('aria-pressed'))")
                    expected = ['true' if i == index else 'false' for i in range(5)]
                    if actual != expected:
                        raise AssertionError(f'Exact speed state: {actual} (expected {expected})')
                report(exactSpeedA11y=True)
            page.keyboard.press('5')
            if pause.get_attribute('aria-pressed') == 'true':
                page.keyboard.press('Space')
            page.evaluate('''() => {window.__soakFrames=[];let last;function frame(t){
              if(last!==undefined)window.__soakFrames.push(t-last);last=t;requestAnimationFrame(frame)
            }requestAnimationFrame(frame)}''')
            start = time.monotonic()
            while (remaining := args.seconds - (time.monotonic() - start)) > 0:
                page.wait_for_timeout(min(12, remaining) * 1000)
                frames = page.evaluate('() => window.__soakFrames.splice(0)')
                report(elapsed=round(time.monotonic()-start, 2), n=len(frames),
                       median=statistics.median(frames) if frames else None,
                       p95=sorted(frames)[math.ceil(len(frames)*.95)-1] if frames else None,
                       heapBytes=cdp.send('Runtime.getHeapUsage')['usedSize'],
                       text=page.locator('body').inner_text()[:350])
                if args.seconds - (time.monotonic() - start) > 3:
                    choice = page.locator('.choice-modal button:visible:enabled').first
                    if choice.count():
                        choice.click(force=True, timeout=10000)
                    if pause.get_attribute('aria-pressed') == 'true':
                        page.keyboard.press('Space')
            for i in range(1, args.switches + 1):
                seed = f'{args.seed}-{i}'
                elapsed = world(seed)
                report(world=seed, changeSeconds=round(elapsed, 2), **heap())
            report(done=True, errors=errors)
            if errors:
                raise RuntimeError('Browser errors; inspect the JSONL')
        server.shutdown()


if __name__ == '__main__':
    main()
