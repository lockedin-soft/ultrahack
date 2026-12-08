"""Isolated UI acceptance checks and an actual 20–45 second synthetic replay clip.

Run against npm start. Requires Python Playwright and its Chromium installation.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

out = Path(__file__).resolve().parents[1] / "recordings"
out.mkdir(exist_ok=True)
base = "http://127.0.0.1:4173"

def value(hhmm):
    return f"2026-12-09T{hhmm}:00+01:00"

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    context = browser.new_context(
        viewport={"width": 1440, "height": 1100},
        record_video_dir=str(out / "raw"),
        record_video_size={"width": 1440, "height": 1100},
    )
    page = context.new_page()
    errors = []
    external = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", lambda request: external.append(request.url) if not request.url.startswith(base + "/") else None)
    try:
        page.goto(base)
        expect(page.locator(".pin")).to_have_count(3)
        expect(page.locator("#source-e01")).to_contain_text("Regional centre duty controller")
        expect(page.locator("#previous")).to_be_disabled()
        page.locator("#next").click()
        expect(page.locator("#time")).to_have_value(value("13:32"))
        page.locator("#previous").click()
        expect(page.locator("#time")).to_have_value(value("13:30"))
        page.wait_for_timeout(3000)

        page.locator("#time").select_option(value("14:05"))
        expect(page.locator('[data-asset="substation-b"]')).to_have_attribute("data-status", "back_in_service_pending_regional_confirmation")
        expect(page.locator('[data-kind="potentially_stale_team"]')).to_contain_text("maintenance-c")
        expect(page.locator("#source-e10")).to_have_count(0)
        page.wait_for_timeout(4000)

        page.locator("#time").select_option(value("14:21"))
        expect(page.locator(".pin")).to_have_count(3)
        expect(page.locator('[data-kind="active_conflict"]')).to_contain_text("Hold e10")
        expect(page.locator("#source-e06")).to_contain_text("Event 14:05 · Received 14:05")
        expect(page.locator("#source-e10")).to_contain_text("NOT SENT")
        expect(page.locator("#asset-substation-b")).to_contain_text("Nora Example")
        expect(page.locator("#asset-substation-b")).to_contain_text("Coherence 0.3")
        page.screenshot(path=str(out / "desktop-conflict.png"), full_page=True)
        page.wait_for_timeout(5000)
        page.locator('[data-draft="hold:e10"]').click()
        expect(page.locator("#draft-preview")).to_contain_text("AWAITING HUMAN REVIEW · NOT SENT")
        expect(page.locator("#draft-preview")).to_contain_text("regional confirmation is pending")
        page.locator("#draft-preview").scroll_into_view_if_needed()
        page.wait_for_timeout(5000)

        page.locator("#time").select_option(value("14:25"))
        page.locator("h1").scroll_into_view_if_needed()
        expect(page.locator('[data-asset="substation-b"]')).to_have_attribute("data-status", "back_in_service")
        expect(page.locator('[data-asset="line-aster"]')).to_have_attribute("data-status", "back_in_service")
        expect(page.locator('[data-kind="historical_stale_report"]')).to_contain_text("13:55")
        expect(page.locator('[data-kind="active_conflict"]')).to_have_count(1)
        expect(page.locator("#followups")).to_contain_text("Client D")
        page.wait_for_timeout(4000)
        page.locator('[data-draft="client:client-d"]').click()
        page.locator("#draft-preview").scroll_into_view_if_needed()
        expect(page.locator("#draft-preview")).to_contain_text("No call is recorded as completed")
        page.wait_for_timeout(4000)
        video = page.video
    finally:
        context.close()  # Flush recording before saving or transcoding it.
    video.save_as(str(out / "demo.webm"))
    video.delete()

    mobile = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    try:
        page = mobile.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(base)
        page.locator("#time").select_option(value("14:07"))
        expect(page.locator('[data-asset="substation-sable"]')).to_have_attribute("data-status", "out_of_service")
        expect(page.locator('[data-kind="unconfirmed_contradiction"]')).to_have_count(1)
        page.locator("#time").select_option(value("14:10"))
        expect(page.locator('[data-kind="unconfirmed_contradiction"]')).to_have_count(0)
        page.locator("#time").select_option(value("14:28"))
        expect(page.locator('[data-kind="potentially_stale_team"]')).to_have_count(0)
        expect(page.locator('[data-kind="active_conflict"]')).to_have_count(1)
        page.locator("#time").select_option(value("14:29"))
        expect(page.locator('[data-kind="active_conflict"]')).to_have_count(0)
        expect(page.locator("#next")).to_be_disabled()
        page.locator("#time").select_option(value("14:21"))
        expect(page.locator("#source-e12")).to_have_count(0)
        expect(page.locator("#followups")).to_be_empty()
        expect(page.locator(".pin")).to_have_count(3)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), "Mobile horizontal overflow"
        page.screenshot(path=str(out / "mobile-conflict.png"), full_page=True)
        page.locator('#asset-substation-b a[href="#source-e06"]').click()
        expect(page.locator("#source-e06")).to_be_in_viewport()
        assert not errors, errors
        assert not external, external
    finally:
        mobile.close()
        browser.close()
print("PASS: desktop/mobile replay, three pins, sourced status, stale team/press conflict, uncertain/confirmed restoration, receipt/withdrawal, delayed evidence, human-review drafts, rewind, source navigation and no external requests/page errors.")
print("Recording saved after context close: recordings/demo.webm")
