"""Bounded OSM map API fallback for mapped ways when Overpass is unavailable."""
import requests


def mapped_ways(south, west, north, east, tag_keys):
    if north - south > 0.04 or east - west > 0.04:
        return None
    try:
        with requests.get("https://api.openstreetmap.org/api/0.6/map.json",
                params={"bbox": f"{west},{south},{east},{north}"},
                headers={"User-Agent": "Cyclonex/1.0 (+https://github.com/MaxasOP/Cyclonex)"},
                timeout=(3, 8), stream=True) as response:
            response.raise_for_status()
            import json
            body = bytearray()
            for chunk in response.iter_content(65536):
                body.extend(chunk)
                if len(body) > 5_000_000:
                    return None
            elements = json.loads(body)["elements"]
        nodes = {e["id"]: {"lat": e["lat"], "lon": e["lon"]} for e in elements if e["type"] == "node"}
        ways = []
        for e in elements:
            if e["type"] == "way" and tag_keys.intersection(e.get("tags", {})):
                ids = e.get("nodes", [])
                if len(ids) >= 4 and ids[0] == ids[-1] and all(n in nodes for n in ids):
                    ways.append({**e, "geometry": [nodes[n] for n in ids]})
                if len(ways) == 200:
                    break
        return {"elements": ways}
    except (requests.RequestException, ValueError, TypeError, KeyError):
        return None
