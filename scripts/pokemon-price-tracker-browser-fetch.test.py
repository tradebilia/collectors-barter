import asyncio
import importlib.util
import sys
import types
import unittest
from pathlib import Path


MODULE_PATH = Path(__file__).with_name("pokemon-price-tracker-browser-fetch.py")


def load_helper():
    spec = importlib.util.spec_from_file_location("pokemon_price_tracker_browser_fetch_under_test", MODULE_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class FakeResponse:
    def __init__(self, url, status=200, headers=None, body=b'{"ok":true}', body_error=None):
        self.url = url
        self.status = status
        self._headers = headers or {"content-type": "application/json"}
        self._body = body
        self._body_error = body_error

    async def all_headers(self):
        return self._headers

    async def body(self):
        if self._body_error:
            raise self._body_error
        return self._body


class FakeCDP:
    def __init__(self, requests):
        self.requests = requests
        self.sent = []
        self.handlers = {}

    async def send(self, method, params=None):
        self.sent.append((method, params))

    def on(self, event, handler):
        self.handlers[event] = handler


class FakePage:
    def __init__(self, cdp, target, response):
        self.cdp = cdp
        self.target = target
        self.response = response

    async def goto(self, url, wait_until, timeout):
        self.goto_args = (url, wait_until, timeout)
        handler = self.cdp.handlers.get("Fetch.requestPaused")
        if handler is None:
            raise AssertionError("CDP Fetch.requestPaused handler was not registered")
        for request in self.cdp.requests:
            await handler({"requestId": request.pop("requestId", "id"),
                           "resourceType": request.pop("resourceType", "Document"), "request": request})
        return self.response


class FakeContext:
    def __init__(self, cdp, target, response):
        self.cdp = cdp
        self.target = target
        self.response = response
        self.closed = False
        self.route_called = False
        self.page = FakePage(cdp, target, response)

    async def new_page(self):
        return self.page

    async def new_cdp_session(self, page):
        if page is not self.page:
            raise AssertionError("CDP must belong to this isolated page")
        return self.cdp

    async def close(self):
        self.closed = True

    def route(self, *args, **kwargs):
        self.route_called = True
        raise AssertionError("context.route must not be used")


class FakeBrowser:
    def __init__(self, context):
        self.context = context
        self.close_called = False

    async def new_context(self, **kwargs):
        self.context_args = kwargs
        return self.context

    async def close(self):
        self.close_called = True


class FakeChromium:
    def __init__(self, browser):
        self.browser = browser
        self.connect_args = None

    async def connect_over_cdp(self, *args, **kwargs):
        self.connect_args = (args, kwargs)
        return self.browser


class FakeAsyncPlaywright:
    def __init__(self, chromium):
        self.chromium = chromium

    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc, tb):
        return False


class BrowserFetchTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.helper = load_helper()
        self.target = self.helper.ORIGIN + "/api/v2/prices"

    def install_playwright(self, context, browser):
        chromium = FakeChromium(browser)
        playwright = FakeAsyncPlaywright(chromium)
        async_api = types.ModuleType("playwright.async_api")
        async_api.async_playwright = lambda: playwright
        package = types.ModuleType("playwright")
        package.async_api = async_api
        self.old_modules = {name: sys.modules.get(name) for name in ("playwright", "playwright.async_api")}
        sys.modules["playwright"] = package
        sys.modules["playwright.async_api"] = async_api
        self.addCleanup(self.restore_playwright)
        return chromium

    def restore_playwright(self):
        for name, old in self.old_modules.items():
            if old is None:
                sys.modules.pop(name, None)
            else:
                sys.modules[name] = old

    def request(self, **overrides):
        value = {"url": self.target, "method": "GET", "resourceType": "Document", "headers": {}}
        value.update(overrides)
        return value

    async def run_acquire(self, requests, response=None, request=None):
        cdp = FakeCDP(requests)
        context = FakeContext(cdp, self.target, response or FakeResponse(self.target))
        browser = FakeBrowser(context)
        self.install_playwright(context, browser)
        result = await self.helper.acquire(request or {
            "url": self.target,
            "headers": [("Accept", "application/json"), ("Authorization", "Bearer secret")],
            "timeoutMs": 5000,
            "maxBytes": 1000,
        })
        return result, cdp, context, browser

    def test_validation_rejects_wrong_host_and_public_authorization(self):
        base = {"headers": [], "timeoutMs": 1, "maxBytes": 1}
        with self.assertRaises(ValueError):
            self.helper.validate_request({**base, "url": "https://pokemonpricetracker.com/api/v2/prices"})
        with self.assertRaises(ValueError):
            self.helper.validate_request({**base, "url": self.helper.ORIGIN + "/pokemon-prices", "headers": [("Authorization", "Bearer x")]})

    def test_validation_enforces_timeout_and_body_bounds(self):
        base = {"url": self.target, "headers": []}
        for field, values in (("timeoutMs", [0, 15001]), ("maxBytes", [0, self.helper.MAX_BYTES + 1])):
            for value in values:
                with self.subTest(field=field, value=value), self.assertRaises(ValueError):
                    self.helper.validate_request({**base, "timeoutMs": 1, "maxBytes": 1, field: value})

    async def test_cdp_enable_and_only_initial_exact_document_get_is_continued(self):
        requests = [
            self.request(requestId="initial", headers={"cookie": "ignored"}),
            self.request(requestId="same-url-second"),
            self.request(requestId="post", method="POST"),
            self.request(requestId="subresource", resourceType="script"),
            self.request(requestId="external", url="https://evil.example/api"),
            self.request(requestId="redirect", redirectedFrom="initial"),
        ]
        result, cdp, context, browser = await self.run_acquire(requests)
        self.assertEqual(result["url"], self.target)
        self.assertEqual(cdp.sent[0][0], "Fetch.enable")
        self.assertEqual(cdp.sent[0][1], {"patterns": [{"urlPattern": "*", "requestStage": "Request"}]})
        continued = [item for item in cdp.sent if item[0] == "Fetch.continueRequest"]
        failed = [item for item in cdp.sent if item[0] == "Fetch.failRequest"]
        self.assertEqual(len(continued), 1)
        self.assertEqual(continued[0][1]["requestId"], "initial")
        self.assertEqual(continued[0][1]["headers"], [{"name": "Accept", "value": "application/json"}, {"name": "Authorization", "value": "Bearer secret"}])
        self.assertEqual(len(failed), 5)
        self.assertTrue(all(item[1]["errorReason"] == "BlockedByClient" for item in failed))
        self.assertFalse(context.route_called)
        self.assertFalse(browser.close_called)
        self.assertTrue(context.closed)

    async def test_context_closes_when_response_body_fails(self):
        response = FakeResponse(self.target, body_error=RuntimeError("body failed"))
        cdp = FakeCDP([self.request(requestId="initial")])
        context = FakeContext(cdp, self.target, response)
        browser = FakeBrowser(context)
        self.install_playwright(context, browser)
        with self.assertRaises(RuntimeError):
            await self.helper.acquire({"url": self.target, "headers": [], "timeoutMs": 1, "maxBytes": 100})
        self.assertTrue(context.closed)
        self.assertFalse(browser.close_called)

    async def test_content_length_and_actual_body_are_bounded(self):
        oversized_header = FakeResponse(self.target, headers={"content-length": "101"})
        with self.assertRaises(ValueError):
            await self.run_acquire([self.request(requestId="initial")], oversized_header, {"url": self.target, "headers": [], "timeoutMs": 1, "maxBytes": 100})
        oversized_body = FakeResponse(self.target, body=b"x" * 101)
        with self.assertRaises(ValueError):
            await self.run_acquire([self.request(requestId="initial")], oversized_body, {"url": self.target, "headers": [], "timeoutMs": 1, "maxBytes": 100})

    async def test_retained_header_reflection_is_rejected(self):
        response = FakeResponse(self.target, headers={"x-ratelimit-daily-remaining": "secret"})
        with self.assertRaises(ValueError):
            await self.run_acquire([self.request(requestId="initial")], response)

    async def test_recursively_decoded_json_reflection_is_rejected(self):
        response = FakeResponse(self.target, body=b'{"data":{"nested":["\\u0073ecret"]}}')
        with self.assertRaises(ValueError):
            await self.run_acquire([self.request(requestId="initial")], response)


if __name__ == "__main__":
    unittest.main()
