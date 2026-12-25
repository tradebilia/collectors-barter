"""Development-only official-provider GET transport; requests arrive on private stdin."""
import asyncio
import json
import re
import signal
import sys
from urllib.parse import urlsplit

ORIGIN = "https://www.pokemonpricetracker.com"
MAX_BYTES = 1_000_000


def validate_request(request):
    url = request.get("url", "")
    parts = urlsplit(url)
    if (parts.scheme != "https" or parts.netloc != "www.pokemonpricetracker.com"
            or parts.username or parts.password or parts.fragment):
        raise ValueError("Unsafe provider transport URL")
    api = parts.path.startswith("/api/v2/")
    if not api and parts.path != "/pokemon-prices":
        raise ValueError("Unsupported provider transport path")
    headers = dict(request.get("headers", []))
    if any(key.lower() not in {"accept", "authorization"} for key in headers):
        raise ValueError("Unsupported provider transport header")
    if not api and any(key.lower() == "authorization" for key in headers):
        raise ValueError("Public discovery cannot carry API authorization")
    timeout = request.get("timeoutMs")
    maximum = request.get("maxBytes")
    if not isinstance(timeout, int) or not 1 <= timeout <= 15_000:
        raise ValueError("Invalid provider transport deadline")
    if not isinstance(maximum, int) or not 1 <= maximum <= MAX_BYTES:
        raise ValueError("Invalid provider transport body limit")
    return url, headers, timeout, maximum


def reject_credential_reflection(body, headers, authorization):
    credential = re.sub(r"^Bearer\s+", "", authorization, flags=re.I)
    if not credential:
        return
    pending = [body, *headers.keys(), *headers.values()]
    try:
        pending.append(json.loads(body))
    except (ValueError, RecursionError):
        pass  # Non-JSON responses remain original provider observations.
    checked = 0
    while pending:
        checked += 1
        if checked > 100_000:
            raise ValueError("Provider response inspection exceeds limit")
        value = pending.pop()
        if isinstance(value, str) and credential in value:
            raise ValueError("Provider transport reflected a credential")
        if isinstance(value, dict):
            pending.extend(value.keys())
            pending.extend(value.values())
        elif isinstance(value, list):
            pending.extend(value)


async def acquire(request):
    from playwright.async_api import async_playwright

    url, headers, timeout, maximum = validate_request(request)
    async with async_playwright() as playwright:
        browser = await playwright.chromium.connect_over_cdp(
            "http://127.0.0.1:9222", timeout=min(timeout, 3_000)
        )
        context = await browser.new_context(
            java_script_enabled=False, service_workers="block", accept_downloads=False
        )
        try:
            page = await context.new_page()
            cdp = await context.new_cdp_session(page)
            first_request = True

            async def allow_exact_get(event):
                nonlocal first_request
                incoming = event.get("request", {})
                request_id = event["requestId"]
                if (not first_request or incoming.get("url") != url
                        or incoming.get("method") != "GET"
                        or event.get("resourceType") != "Document"):
                    await cdp.send("Fetch.failRequest", {
                        "requestId": request_id, "errorReason": "BlockedByClient"
                    })
                    return
                first_request = False
                await cdp.send("Fetch.continueRequest", {
                    "requestId": request_id,
                    "headers": [{"name": key, "value": value} for key, value in headers.items()]
                })

            # Playwright routing can auto-follow redirects with overridden headers.
            # Browser-level interception pauses every request before transmission.
            cdp.on("Fetch.requestPaused", allow_exact_get)
            await cdp.send("Fetch.enable", {"patterns": [
                {"urlPattern": "*", "requestStage": "Request"}
            ]})
            response = await page.goto(url, wait_until="commit", timeout=timeout)
            if response is None or response.url != url:
                raise ValueError("Provider transport response URL changed")
            response_headers = await response.all_headers()
            declared = response_headers.get("content-length")
            if declared and declared.isdecimal() and int(declared) > maximum:
                raise ValueError("Provider transport body exceeds limit")
            body = await response.body()
            if len(body) > maximum:
                raise ValueError("Provider transport body exceeds limit")
            authorization = next((value for key, value in headers.items()
                                  if key.lower() == "authorization"), "")
            retained_headers = {key: value for key, value in response_headers.items()
                                if key.lower() == "content-type"
                                or key.lower() == "retry-after"
                                or key.lower().startswith(("x-api-calls-", "x-ratelimit-"))}
            text = body.decode("utf-8", errors="replace")
            reject_credential_reflection(text, retained_headers, authorization)
            return {"url": url, "status": response.status, "headers": retained_headers,
                    "body": text}
        finally:
            # Only this request's isolated context belongs to us, not the shared browser.
            await context.close()


async def main(request):
    timeout = request.get("timeoutMs", 0)
    task = asyncio.create_task(acquire(request))
    loop = asyncio.get_running_loop()
    for signum in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(signum, task.cancel)
    return await asyncio.wait_for(task, timeout=max(0.001, timeout / 1000))


if __name__ == "__main__":
    try:
        raw = sys.stdin.buffer.read(20_001)
        if len(raw) > 20_000:
            raise ValueError("Provider transport request exceeds limit")
        request = json.loads(raw)
        validate_request(request)
        result = asyncio.run(main(request))
        sys.stdout.write(json.dumps(result, ensure_ascii=False) + "\n")
    except (Exception, asyncio.CancelledError):
        # Never print exception details: browser errors can contain request headers.
        sys.stderr.write("Isolated provider browser transport failed.\n")
        sys.exit(1)
