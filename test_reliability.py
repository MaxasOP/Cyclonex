import unittest
from unittest.mock import patch, Mock
from datetime import datetime, timezone
import requests
import main, zone_service, cloud_store


class ReliabilityTests(unittest.TestCase):
    def test_met_fallback(self):
        response = Mock()
        response.json.return_value = {"properties":{"timeseries":[{
            "time":datetime.now(timezone.utc).isoformat(),
            "data":{"instant":{"details":{"wind_speed":5,"wind_from_direction":0,
            "air_temperature":26,"air_pressure_at_sea_level":1010,"relative_humidity":87}}}}]}}
        with patch("main.requests.get",side_effect=[requests.Timeout,response]):
            result = main._read_weather(19,85)
        self.assertEqual(result["wind_speed_kph"],18)
        self.assertIsNone(result["surface_pressure_hpa"])
        self.assertEqual(result["sea_level_pressure_hpa"],1010)

    def test_snapshot(self):
        with patch("zone_service.requests.post",side_effect=requests.Timeout), patch("storage.get_cached_zones"), patch("storage.save_cached_zones"):
            zone_service._MEMORY_ZONE_CACHE.clear()
            for lat,lon in [(21.62,87.51),(19.81,85.83),(18.35,72.98),(20.85,86.95),(23.2,68.6),(17.68,83.21),(20.75,71.05)]:
                result = zone_service.fetch_zones(lat-.055,lon-.06,lat+.055,lon+.06)
                self.assertEqual(result["metadata"]["status"],"SNAPSHOT")
                self.assertTrue(result["features"])

    def test_scenario_roundtrip(self):
        record = {"id":"acdd53c4-d14f-4e32-803d-a06342c006cb","created_at":"2026-11-01T00:00:00Z",
                  "risk_grid":{"features":[{"value":0}]}}
        with patch("cloud_store.request") as request:
            cloud_store.save(record)
            request.return_value = [request.call_args.kwargs["body"]]
            self.assertEqual(cloud_store.read(record["id"]),record)
            self.assertIsNone(cloud_store.read("invalid"))

    def test_no_silent_local_fallback(self):
        with patch("cloud_store.requests.request",side_effect=requests.Timeout):
            with self.assertRaises(cloud_store.StorageUnavailable):
                cloud_store.request("news_sources")
