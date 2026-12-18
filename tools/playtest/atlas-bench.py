#!/usr/bin/env python3
"""Measure a local Vite development checkout with a disposable Chromium profile.
Requires an installed Python Playwright, Chrome executable, and an already running Vite server.
Does not write to the checkout or run a player session. Compare results on identical machines.
"""
import argparse
import json
from urllib.parse import quote, urlsplit

from playwright.sync_api import sync_playwright


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", required=True, help="Local development server, e.g. http://127.0.0.1:5173")
    parser.add_argument("--chrome", required=True, help="Path to a local Chrome/Chromium executable")
    parser.add_argument("--seed", default="Riverbend")
    parser.add_argument("--width", type=int, default=760)
    parser.add_argument("--height", type=int, default=428)
    parser.add_argument("--frames", type=int, default=7)
    parser.add_argument("--swiftshader", action="store_true", help="Use software WebGL2; never compare against hardware numbers")
    args = parser.parse_args()
    url = urlsplit(args.url)
    if url.scheme != "http" or url.hostname not in ("127.0.0.1", "localhost", "::1"):
        parser.error("--url must be a local HTTP server")
    if min(args.width, args.height, args.frames) < 1:
        parser.error("Viewport and sample count must be positive")

    # Read-only observer on Vite's locally served main module. No source on disk is rewritten.
    def observer(route):
        response = route.fetch()
        source = response.text()
        original = "const view = new MapView(app);"
        if source.count(original) != 1:
            raise RuntimeError("Unknown application bootstrap; refusing to alter it")
        replacement = original + """
        window.__atlasProbe = async frames => {
          const gl=app.renderer.gl, w=gl.drawingBufferWidth, h=gl.drawingBufferHeight;
          const px=new Uint8Array(w*h*4);
          app.renderer.render(app.stage);
          gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,px);
          const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',px))]
            .map(i=>i.toString(16).padStart(2,'0')).join('');
          return {hash,w,h,cam:view.camera,stats:view.benchmark(frames)};
        };"""
        route.fulfill(response=response, body=source.replace(original, replacement))

    flags = []
    if args.swiftshader:
        flags = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
                 "--in-process-gpu", "--no-zygote", "--ignore-gpu-blocklist", "--num-raster-threads=2"]
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=args.chrome, args=flags)
        page = browser.new_page(viewport={"width": args.width, "height": args.height})
        page.route("**/src/main.ts*", observer)
        page.add_init_script("localStorage.setItem('settlement:atlas-ink:v1','1')")
        page.goto(args.url.rstrip("/") + "/#" + quote(args.seed) + "?size=small", wait_until="domcontentloaded")
        page.locator("dialog[open] [type=submit]").click(timeout=150000)
        page.locator(".topbar--paused").wait_for(timeout=150000)
        page.mouse.move(7, 7)
        page.evaluate("async()=>{await document.fonts.ready; for(let i=0;i<8;i++) await new Promise(requestAnimationFrame);}")
        result = page.evaluate("frames => window.__atlasProbe(frames)", args.frames)
        print(json.dumps(result, indent=2))
        browser.close()


if __name__ == "__main__":
    main()
