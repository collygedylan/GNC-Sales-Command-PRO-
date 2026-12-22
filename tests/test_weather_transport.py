import unittest
from unittest.mock import patch
from urllib.error import URLError
from urllib.request import Request

from weather_transport import open_weather_request


@patch("weather_transport.time.sleep")
@patch("weather_transport.urllib.request.urlopen")
class WeatherTransport(unittest.TestCase):
    def test_recovers(self, fetch, sleep):
        fetch.side_effect = [URLError(TimeoutError("handshake")), "forecast"]
        self.assertEqual(open_weather_request(Request("https://example.org"), 90), "forecast")
        sleep.assert_called_once_with(2)

    def test_exhaustion(self, fetch, sleep):
        fetch.side_effect = TimeoutError()
        with self.assertRaises(TimeoutError):
            open_weather_request(Request("https://example.org"), 90)
        self.assertEqual(fetch.call_count, 3)
        self.assertEqual(sleep.call_count, 2)

    def test_no_write_replay_or_permanent_error_retry(self, fetch, sleep):
        for method, reason in [("POST", TimeoutError()), ("GET", "bad host")]:
            fetch.side_effect = URLError(reason)
            with self.assertRaises(URLError):
                open_weather_request(Request("https://example.org", method=method), 90)
        self.assertEqual(fetch.call_count, 2)
        sleep.assert_not_called()
