"""Screenshot igv.html pages: python screenshot.py <url> <out.png> [wait_ms].

Run with: uv run -q --with playwright python screenshot.py ... (needs a Playwright Chromium)
"""

import glob
import os
import sys

from playwright.sync_api import sync_playwright

url, out = sys.argv[1], sys.argv[2]
wait = int(sys.argv[3]) if len(sys.argv) > 3 else 8000
exe = sorted(glob.glob(os.path.expanduser("~/.cache/ms-playwright/chromium-*/chrome-linux*/chrome")))[-1]
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=exe)
    page = b.new_page(viewport={"width": 1500, "height": 900})
    page.goto(url)
    page.wait_for_timeout(wait)
    page.screenshot(path=out, full_page=True)
    b.close()
