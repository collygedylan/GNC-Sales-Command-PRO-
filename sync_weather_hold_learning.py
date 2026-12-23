#!/usr/bin/env python3
"""Synchronize four local Open-Meteo stations and advance verified hold publications."""

from __future__ import annotations

import os
import sys
import urllib.parse
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, Iterable, List
from zoneinfo import ZoneInfo
from weather_transport import json_request

STATIONS = (
    ("10-PH", "park_hill_ok", "74451", 35.8601, -94.9388, "America/Chicago"),
    ("20-TX", "el_campo_tx", "77437", 29.1966, -96.2697, "America/Chicago"),
    ("40-NC", "tarboro_nc", "27886", 35.8968, -77.5358, "America/New_York"),
    ("60-HL", "tahlequah_ok", "74464", 35.7976, -95.2525, "America/Chicago"),
)
OPEN_METEO_FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
OPEN_METEO_ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"
HOURLY_FIELDS = [
    "temperature_2m",
    "relative_humidity_2m",
    "precipitation",
    "wind_speed_10m",
    "wind_direction_10m",
]
DAILY_FIELDS = [
    "temperature_2m_max",
    "temperature_2m_min",
    "precipitation_sum",
    "wind_speed_10m_max",
    "wind_direction_10m_dominant",
]


def normalize_config_text(value: Any) -> str:
    """Return configuration text safe for URLs and HTTP headers.

    GitHub Actions secrets can accidentally acquire a UTF-8 byte-order mark
    when copied from a file.  Python's HTTP stack encodes header values as
    latin-1, so an otherwise invisible leading BOM aborts the request before
    any weather or learning work begins.  Strip only boundary whitespace and
    BOM markers; do not alter the credential contents themselves.
    """
    if value is None:
        return ""
    return str(value).strip().lstrip("\ufeff").strip()


def first_non_empty(*values: Any, default: str = "") -> str:
    for value in values:
        text = normalize_config_text(value)
        if text:
            return text
    return normalize_config_text(default)


def env_int(name: str, default: int) -> int:
    raw = first_non_empty(os.environ.get(name))
    if not raw:
        return default
    return int(raw)


def env_bool(name: str, default: bool = False) -> bool:
    raw = first_non_empty(os.environ.get(name))
    if not raw:
        return default
    return raw.lower() in {"1", "true", "yes", "y", "on"}


def fetch_open_meteo_hourly(latitude: float, longitude: float, timezone_name: str, past_days: int) -> Dict[str, Any]:
    forecast_days = max(1, min(16, env_int("WEATHER_FORECAST_DAYS", 16)))
    query = {
        "latitude": str(latitude),
        "longitude": str(longitude),
        "hourly": ",".join(HOURLY_FIELDS),
        "daily": ",".join(DAILY_FIELDS),
        "temperature_unit": "fahrenheit",
        "wind_speed_unit": "mph",
        "precipitation_unit": "inch",
        "timezone": timezone_name,
        "past_days": str(max(1, min(92, past_days))),
        "forecast_days": str(forecast_days),
    }
    url = OPEN_METEO_FORECAST_URL + "?" + urllib.parse.urlencode(query)
    try:
        return json_request(url, timeout=90)
    except RuntimeError as exc:
        if past_days > 14 and "HTTP 400" in str(exc):
            print(f"Open-Meteo rejected {past_days} past days; retrying with 14 days.", file=sys.stderr)
            return fetch_open_meteo_hourly(latitude, longitude, timezone_name, 14)
        raise


def fetch_open_meteo_archive_hourly(latitude: float, longitude: float, timezone_name: str, start_date: date, end_date: date) -> Dict[str, Any]:
    query = {
        "latitude": str(latitude),
        "longitude": str(longitude),
        "hourly": ",".join(HOURLY_FIELDS),
        "daily": ",".join(DAILY_FIELDS),
        "temperature_unit": "fahrenheit",
        "wind_speed_unit": "mph",
        "precipitation_unit": "inch",
        "timezone": timezone_name,
        "start_date": start_date.isoformat(),
        "end_date": end_date.isoformat(),
    }
    url = OPEN_METEO_ARCHIVE_URL + "?" + urllib.parse.urlencode(query)
    return json_request(url, timeout=120)


def iter_date_chunks(start_date: date, end_date: date, chunk_days: int) -> Iterable[tuple[date, date]]:
    safe_chunk_days = max(1, int(chunk_days or 1))
    current = start_date
    while current <= end_date:
        chunk_end = min(end_date, current + timedelta(days=safe_chunk_days - 1))
        yield current, chunk_end
        current = chunk_end + timedelta(days=1)


def subtract_years(value: date, years: int) -> date:
    safe_years = max(1, int(years or 1))
    try:
        return value.replace(year=value.year - safe_years)
    except ValueError:
        return value.replace(year=value.year - safe_years, month=2, day=28)


def parse_local_hour(value: str, timezone_name: str) -> datetime:
    local_zone = ZoneInfo(timezone_name)
    parsed = datetime.fromisoformat(str(value))
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=local_zone)
    return parsed.astimezone(timezone.utc)


def hourly_rows_from_response(payload: Dict[str, Any], station_key: str, latitude: float, longitude: float, timezone_name: str) -> List[Dict[str, Any]]:
    hourly = payload.get("hourly") if isinstance(payload, dict) else {}
    times = list(hourly.get("time") or [])
    temperatures = list(hourly.get("temperature_2m") or [])
    humidity = list(hourly.get("relative_humidity_2m") or [])
    precipitation = list(hourly.get("precipitation") or [])
    wind_speed = list(hourly.get("wind_speed_10m") or [])
    wind_direction = list(hourly.get("wind_direction_10m") or [])
    rows: List[Dict[str, Any]] = []
    seen_observed_at: Dict[str, int] = {}

    for index, local_time in enumerate(times):
        temperature_f = temperatures[index] if index < len(temperatures) else None
        humidity_value = humidity[index] if index < len(humidity) else None
        precipitation_value = precipitation[index] if index < len(precipitation) else None
        wind_speed_value = wind_speed[index] if index < len(wind_speed) else None
        wind_direction_value = wind_direction[index] if index < len(wind_direction) else None
        observed_at = parse_local_hour(str(local_time), timezone_name)
        if temperature_f is None:
            gdd_base_50 = 0.0
            chill_hours = 0.0
        else:
            temp = float(temperature_f)
            gdd_base_50 = max(temp - 50.0, 0.0) / 24.0
            chill_hours = 1.0 if 32.0 <= temp <= 45.0 else 0.0

        row = {
            "unique_id": f"{station_key}:{observed_at.strftime('%Y%m%dT%H%M%SZ')}",
            "station_key": station_key,
            "latitude": latitude,
            "longitude": longitude,
            "timezone": timezone_name,
            "observed_at": observed_at.isoformat(),
            "local_time": str(local_time),
            "temperature_f": temperature_f,
            "relative_humidity": humidity_value,
            "precipitation_in": precipitation_value,
            "wind_speed_mph": wind_speed_value,
            "wind_direction_deg": wind_direction_value,
            "gdd_base_50": round(gdd_base_50, 5),
            "chill_hours": chill_hours,
            "source": "open-meteo",
            "raw": {
                "open_meteo_local_time": str(local_time),
                "temperature_unit": "fahrenheit",
                "gdd_base": 50,
                "chill_hour_rule": "32F_to_45F",
            },
        }

        duplicate_index = seen_observed_at.get(row["unique_id"])
        if duplicate_index is not None:
            # Open-Meteo can return a duplicate converted UTC hour around DST
            # transitions. Keep one row per Supabase unique timestamp so the
            # batch upsert never tries to update the same row twice.
            rows[duplicate_index] = row
        else:
            rows.append(row)
            seen_observed_at[row["unique_id"]] = len(rows) - 1
    return rows


def daily_gdd_base_50(high_f: Any, low_f: Any) -> float | None:
    if high_f is None or low_f is None:
        return None
    return round(max(((float(high_f) + float(low_f)) / 2.0) - 50.0, 0.0), 5)


def daily_rows_from_response(payload: Dict[str, Any], station_key: str, latitude: float, longitude: float, timezone_name: str) -> List[Dict[str, Any]]:
    daily = payload.get("daily") if isinstance(payload, dict) else {}
    dates = list(daily.get("time") or [])
    highs = list(daily.get("temperature_2m_max") or [])
    lows = list(daily.get("temperature_2m_min") or [])
    precipitation = list(daily.get("precipitation_sum") or [])
    wind_speed = list(daily.get("wind_speed_10m_max") or [])
    wind_direction = list(daily.get("wind_direction_10m_dominant") or [])
    rows: List[Dict[str, Any]] = []

    for index, local_date in enumerate(dates):
        high_f = highs[index] if index < len(highs) else None
        low_f = lows[index] if index < len(lows) else None
        precipitation_value = precipitation[index] if index < len(precipitation) else None
        wind_speed_value = wind_speed[index] if index < len(wind_speed) else None
        wind_direction_value = wind_direction[index] if index < len(wind_direction) else None
        rows.append(
            {
                "unique_id": f"{station_key}:{local_date}",
                "station_key": station_key,
                "latitude": latitude,
                "longitude": longitude,
                "timezone": timezone_name,
                "date": str(local_date),
                "temperature_high_f": high_f,
                "temperature_low_f": low_f,
                "daily_gdd_base_50": daily_gdd_base_50(high_f, low_f),
                "precipitation_in": precipitation_value,
                "wind_speed_mph": wind_speed_value,
                "wind_direction_deg": wind_direction_value,
                "source": "open-meteo",
                "raw": {
                    "open_meteo_local_date": str(local_date),
                    "temperature_unit": "fahrenheit",
                    "gdd_formula": "max(((high_f + low_f) / 2) - 50, 0)",
                },
            }
        )
    return rows


class SupabaseRest:
    def __init__(self, url: str, service_key: str):
        self.url = url.rstrip("/")
        self.service_key = service_key

    def headers(self, prefer: str = "") -> Dict[str, str]:
        headers = {
            "apikey": self.service_key,
            "Authorization": f"Bearer {self.service_key}",
            "Content-Type": "application/json",
        }
        if prefer:
            headers["Prefer"] = prefer
        return headers

    def upsert(self, table: str, rows: List[Dict[str, Any]], on_conflict: str = "unique_id", batch_size: int = 500) -> int:
        if not rows:
            return 0
        total = 0
        for start in range(0, len(rows), batch_size):
            batch = rows[start : start + batch_size]
            query = urllib.parse.urlencode({"on_conflict": on_conflict})
            endpoint = f"{self.url}/rest/v1/{urllib.parse.quote(table, safe='')}?{query}"
            json_request(
                endpoint,
                method="POST",
                payload=batch,
                headers=self.headers("resolution=merge-duplicates,return=minimal"),
                timeout=90,
            )
            total += len(batch)
        return total

    def rpc(self, function_name: str, payload: Dict[str, Any] | None = None) -> Any:
        endpoint = f"{self.url}/rest/v1/rpc/{urllib.parse.quote(function_name, safe='')}"
        return json_request(
            endpoint,
            method="POST",
            payload=payload or {},
            headers=self.headers("return=representation"),
            timeout=120,
        )


def station_rows(payload, station, today):
    farm, key, postal, lat, lon, zone = station
    hours = hourly_rows_from_response(payload, key, lat, lon, zone)
    days = daily_rows_from_response(payload, key, lat, lon, zone)
    for row in hours + days:
        row.update(farm_code=farm, postal_code=postal)
        day = row.get("date") or row["local_time"][:10]
        row["observation_quality"] = "forecast" if day >= today.isoformat() else "observed"
        if row.get("date") and row["daily_gdd_base_50"] is None:
            row["observation_quality"] = "missing"
        if row.get("observed_at") and row["temperature_f"] is None:
            row.update(observation_quality="missing", gdd_base_50=None, chill_hours=None)
    return hours, days


def publish_weather(db, station, today, payload):
    hours, days = station_rows(payload, station, today)
    if not days or not hours:
        raise ValueError(f"Empty station response for {station[1]}")
    db.upsert("ph_weather_daily", days)
    db.upsert("ph_weather_hourly", hours, batch_size=1000)
    return len(days), len(hours)


def backfill_history(db, station, today, recent):
    _, key, _, lat, lon, zone = station
    start = subtract_years(today, max(0, min(15, env_int("WEATHER_HISTORY_YEARS", 10))))
    end = today - timedelta(days=recent+1)
    if start > end:
        return
    ready = db.rpc("prod_weather_history_coverage_v1", {
        "p_station": key, "p_start": str(start), "p_end": str(end)
    })
    if not ready and not env_bool("WEATHER_HISTORY_FORCE", False):
        return
    for first, last in iter_date_chunks(start, end, max(30, min(365, env_int("WEATHER_HISTORY_CHUNK_DAYS", 365)))):
        if not env_bool("WEATHER_HISTORY_FORCE", False) and not any(str(first) <= day <= str(last) for day in ready):
            continue
        payload = fetch_open_meteo_archive_hourly(lat, lon, zone, first, last)
        publish_weather(db, station, today, payload)


def sync_station(db, station):
    _, key, _, lat, lon, zone = station
    today = datetime.now(ZoneInfo(zone)).date()
    recent = max(7, min(92, env_int("WEATHER_LOOKBACK_DAYS", 8)))
    payload = fetch_open_meteo_hourly(lat, lon, zone, recent)
    counts = publish_weather(db, station, today, payload)
    print(f"{key}: {counts[0]} days and {counts[1]} hours refreshed.")
    backfill_history(db, station, today, recent)


def advance_learning(db):
    if not env_bool("HOLD_HISTORY_REFRESH_ENABLED", True):
        return
    for _ in range(8):
        receipt = db.rpc("prod_advance_hold_learning_if_pending_v1", {})
        print("Learning receipt", receipt)
        if receipt.get("status") in ("busy", "current") or receipt.get("pending") == 0:
            return
    raise RuntimeError("Bounded learning pass complete with more work pending")


def run() -> int:
    url = first_non_empty(os.environ.get("SUPABASE_URL")).rstrip("/")
    key = first_non_empty(os.environ.get("SUPABASE_SERVICE_ROLE_KEY"), os.environ.get("SUPABASE_KEY"))
    if url != "https://kzrnyjsosryejjejliii.supabase.co" or not key:
        raise RuntimeError("Production Supabase URL and service key required")
    db = SupabaseRest(url, key)
    failed = []
    for station in STATIONS:
        try:
            sync_station(db, station)
        except (RuntimeError, ValueError, OSError) as exc:
            failed.append(station[1])
            print(f"{station[1]} weather failed: {exc}", file=sys.stderr)
    advance_learning(db)
    if failed:
        raise RuntimeError("Weather incomplete for " + ", ".join(failed))
    return 0


if __name__ == "__main__":
    raise SystemExit(run())
