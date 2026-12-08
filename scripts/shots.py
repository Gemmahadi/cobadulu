"""Screenshot + video the CobaDulu demo flow (server must run on :3000).

Outputs (app/screenshots/):
  01-landing-desktop.png, 02-landing-mobile.png,
  03-flow-trying.png (progress overlay), 04-result-desktop.png,
  05-result-mobile.png, demo-flow.webm (video draft, NOT the final demo video)
Run: python3 scripts/shots.py
"""
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "screenshots"
OUT.mkdir(exist_ok=True)
BASE = "http://localhost:3000/"

with sync_playwright() as p:
    browser = p.chromium.launch()
    # --- desktop landing ---
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    page = ctx.new_page()
    page.goto(BASE, wait_until="networkidle")
    page.wait_for_timeout(800)
    page.screenshot(path=str(OUT / "01-landing-desktop.png"))
    ctx.close()

    # --- mobile landing ---
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True)
    page = ctx.new_page()
    page.goto(BASE, wait_until="networkidle")
    page.wait_for_timeout(800)
    page.screenshot(path=str(OUT / "02-landing-mobile.png"))
    ctx.close()

    # --- demo flow with video ---
    ctx = browser.new_context(
        viewport={"width": 1280, "height": 800},
        record_video_dir=str(OUT),
        record_video_size={"width": 1280, "height": 800},
    )
    page = ctx.new_page()
    page.goto(BASE, wait_until="networkidle")
    page.wait_for_timeout(500)
    page.click("#sampleBtn")
    page.wait_for_timeout(600)
    page.click('.card[data-id="batik-mega-mendung"]')
    page.check("#consentBox")
    page.wait_for_timeout(300)
    page.click("#tryBtn")
    page.wait_for_timeout(150)
    page.screenshot(path=str(OUT / "03-flow-trying.png"))
    page.wait_for_selector("#resultPanel:not([hidden])", timeout=30000)
    page.wait_for_timeout(800)
    page.screenshot(path=str(OUT / "04-result-desktop.png"))
    page.evaluate("document.querySelector('#resultPanel').scrollIntoView()")
    page.wait_for_timeout(400)
    page.locator("#resultPanel").screenshot(path=str(OUT / "04b-result-panel.png"))
    video_path = page.video.path()
    ctx.close()

    # --- mobile result ---
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True)
    page = ctx.new_page()
    page.goto(BASE, wait_until="networkidle")
    page.click("#sampleBtn")
    page.wait_for_timeout(500)
    page.click('.card[data-id="denim-jacket"]')
    page.check("#consentBox")
    page.click("#tryBtn")
    page.wait_for_selector("#resultPanel:not([hidden])", timeout=30000)
    page.wait_for_timeout(600)
    page.screenshot(path=str(OUT / "05-result-mobile.png"))
    ctx.close()
    browser.close()

print("video draft:", video_path)
for f in sorted(OUT.iterdir()):
    print(f"{f.name}  {f.stat().st_size} bytes")
