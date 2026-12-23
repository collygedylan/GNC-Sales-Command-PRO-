import importlib.util
import pathlib
import unittest


ROOT = pathlib.Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location(
    "sync_weather_hold_learning", ROOT / "sync_weather_hold_learning.py"
)
MODULE = importlib.util.module_from_spec(SPEC)
assert SPEC and SPEC.loader
SPEC.loader.exec_module(MODULE)


class ConfigurationNormalizationTests(unittest.TestCase):
    def test_first_non_empty_removes_leading_bom_from_secret(self):
        self.assertEqual(
            MODULE.first_non_empty("\ufeffservice-role-key"),
            "service-role-key",
        )

    def test_first_non_empty_handles_whitespace_around_bom(self):
        self.assertEqual(
            MODULE.first_non_empty("  \ufeff  https://example.supabase.co  "),
            "https://example.supabase.co",
        )

    def test_supabase_headers_are_latin1_encodable_after_normalization(self):
        key = MODULE.first_non_empty("\ufeffexample-key")
        headers = MODULE.SupabaseRest("https://example.invalid", key).headers()
        for value in headers.values():
            value.encode("latin-1")


class FourFarmWeatherTests(unittest.TestCase):
    def test_four_station_identity_and_quality(self):
        payload = {"daily": {"time": ["2026-12-21", "2026-12-23", "2027-01-07"],
                             "temperature_2m_max": [70, 32, None],
                             "temperature_2m_min": [50, 27, 36]},
                   "hourly": {"time": ["2026-12-21T12:00"], "temperature_2m": [None]}}
        self.assertEqual([row[2] for row in MODULE.STATIONS], ["74451", "77437", "27886", "74464"])
        for station in MODULE.STATIONS:
            hours, days = MODULE.station_rows(payload, station, MODULE.date(2026, 12, 23))
            self.assertEqual([row["daily_gdd_base_50"] for row in days], [10, 0, None])
            self.assertEqual([row["observation_quality"] for row in days], ["observed", "forecast", "missing"])
            self.assertEqual(hours[0]["observation_quality"], "missing")
            self.assertTrue(all(row["station_key"] == station[1] for row in hours + days))
            self.assertTrue(all(row["farm_code"] == station[0] for row in hours + days))

    def test_learning_advances_only_through_cursor(self):
        from unittest.mock import Mock, call, patch
        db = Mock()
        db.rpc.side_effect = [{"pending": 1}, {"pending": 0}]
        with patch.dict(MODULE.os.environ, HOLD_HISTORY_REFRESH_ENABLED="true"):
            MODULE.advance_learning(db)
        self.assertEqual(db.rpc.call_args_list, [call("prod_advance_hold_learning_if_pending_v1", {})] * 2)


if __name__ == "__main__":
    unittest.main()
