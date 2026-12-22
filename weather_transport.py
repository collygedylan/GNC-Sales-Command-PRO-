"""Bounded recovery for read-only weather downloads."""
import json
import time
import urllib.error
import urllib.request
from typing import Any, Dict


def open_weather_request(request, timeout):
    for delay in (2, 5):
        try:
            return urllib.request.urlopen(request, timeout=timeout)
        except (urllib.error.URLError, TimeoutError) as error:
            reason = getattr(error, "reason", error)
            if request.get_method() != "GET" or not isinstance(reason, TimeoutError):
                raise
            time.sleep(delay)
    return urllib.request.urlopen(request, timeout=timeout)


def json_request(url: str, method: str = "GET", payload: Any = None, headers: Dict[str, str] | None = None, timeout: int = 60) -> Any:
    data = None
    request_headers = dict(headers or {})
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        request_headers.setdefault("Content-Type", "application/json")
    request = urllib.request.Request(url, data=data, headers=request_headers, method=method)
    try:
        with open_weather_request(request, timeout) as response:
            raw = response.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="ignore")
        detail = body[:2000] if body else exc.reason
        raise RuntimeError(f"HTTP {exc.code} {method} {url}: {detail}") from exc
    if not raw:
        return None
    return json.loads(raw)
