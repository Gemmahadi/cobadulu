"""Render catalogue garment SVGs + sample person SVG to PNG (600x800).

Clothsy only accepts JPEG/PNG uploads, so the SVG art drawn in code is
rasterised here. Run: python3 scripts/render-garments.py
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
TARGETS = sorted((ROOT / "public" / "garments").glob("*.svg")) + sorted(
    (ROOT / "public" / "samples").glob("*.svg")
)

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 600, "height": 800})
    for svg in TARGETS:
        png = svg.with_suffix(".png")
        page.goto(svg.as_uri())
        page.locator("svg").screenshot(path=str(png))
        print(f"{svg.name} -> {png.name} ({png.stat().st_size} bytes)")
    browser.close()
print("OK")
