#!/usr/bin/env python3
"""A regression for losing between-month progress by visiting a different map. No real saves."""
import argparse
import functools
import os
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright
from measure import Quiet, play_scene


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--dist', type=Path, default=Path('dist')); p.add_argument('--browser', default=os.getenv('CHROMIUM_BIN'))
    p.add_argument('--software', action='store_true'); a = p.parse_args()
    if not (a.dist / 'index.html').is_file(): p.error('Build the production dist first: npm run build')
    server = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(a.dist.resolve())))
    Thread(target=server.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{server.server_port}/#switch-a?size=small'
    flags = ['--in-process-gpu', '--no-zygote', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] if a.software else []
    try:
        with sync_playwright() as pw, pw.chromium.launch(executable_path=a.browser,headless=True,args=flags) as browser:
            page = browser.new_page(viewport={'width': 1060, 'height': 720}, device_scale_factor=.5)
            print('Started',play_scene(page, url),flush=True)
            page.keyboard.press('2')
            day = page.locator('.topbar__daymonth'); page.wait_for_function("document.querySelector('.topbar__daymonth').textContent!=='1 марта'", timeout=90000)
            page.keyboard.press('Space'); before = day.inner_text(); speed = page.locator('.topbar__mult').inner_text()
            assert speed == '×2' and before != '1 марта', (before,speed)
            # Use the actual seed picker: unlike reloading, this navigation does not fire pagehide.
            page.keyboard.press('F3'); field = page.locator('.debug__input:visible'); field.fill('switch-b'); field.press('Enter'); print('Switched from',before,speed,flush=True)
            page.get_by_role('button',name='Начать игру',exact=True).wait_for(timeout=150000)
            page.goto(url, wait_until='commit'); day.wait_for(state='visible',timeout=150000)
            after = day.inner_text(); actual = page.locator('.topbar__mult').inner_text()
            print(f'Before leaving: {before}, {speed}; after returning: {after}, {actual}', flush=True)
            if (after,actual) != (before,speed): raise AssertionError('The old world lost its uncommitted days or speed')
    finally: server.shutdown(); server.server_close()


if __name__ == '__main__': main()
