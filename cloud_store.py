"""Server-only Supabase Data API. No service-role key or database password required."""
import base64
import gzip
import json
import os
import uuid

import requests

URL = os.getenv("SUPABASE_URL", "").rstrip("/")
KEY = os.getenv("SUPABASE_PUBLISHABLE_KEY")
TOKEN = os.getenv("CYCLONEX_STORAGE_TOKEN")
enabled = bool(URL and KEY and TOKEN)
if (URL or KEY or TOKEN) and (not enabled or not URL.startswith("https://")):
    raise RuntimeError("Incomplete Supabase configuration")


class StorageUnavailable(RuntimeError):
    pass


def request(table, method="GET", *, params=None, body=None, prefer=""):
    headers = {"apikey": KEY, "x-cyclonex-key": TOKEN, "Prefer": prefer}
    try:
        response = requests.request(method, f"{URL}/rest/v1/{table}", headers=headers,
                                    params=params, json=body, timeout=(4, 15), allow_redirects=False)
        if not 200 <= response.status_code < 300:
            raise StorageUnavailable(f"{table} storage returned {response.status_code}")
        return response.json() if response.content else []
    except (requests.RequestException, ValueError) as exc:
        raise StorageUnavailable(f"{table} storage unavailable") from exc


def save(record):
    raw = json.dumps(record, separators=(",", ":"), allow_nan=False).encode()
    payload = base64.b64encode(gzip.compress(raw, compresslevel=3)).decode()
    request("scenarios", "POST", body={"id":record["id"], "created_at":record["created_at"], "payload":payload},
            prefer="resolution=ignore-duplicates")


def read(scenario_id):
    try:
        uid = str(uuid.UUID(scenario_id))
    except ValueError:
        return None
    rows = request("scenarios", params={"id":"eq."+uid,"select":"payload"})
    return json.loads(gzip.decompress(base64.b64decode(rows[0]["payload"]))) if rows else None


def articles(query, tag, limit):
    params = {"order":"published_at.desc.nullslast,scraped_at.desc,id", "limit":limit}
    def pattern(value):
        return '"' + ("*"+value+"*").replace(chr(92),chr(92)*2).replace('"',chr(92)+'"') + '"'
    if query:
        params["or"] = "(" + ",".join(f"{field}.ilike.{pattern(query)}" for field in ("title","snippet","cyclone_tag")) + ")"
    if tag and tag != "ALL":
        params["cyclone_tag"] = "ilike.*"+tag+"*"
    return [dict(row,published_at=row["published_at"] or "") for row in request("news_articles", params=params)]


def save_articles(rows):
    fields = "id source_id source_name title url snippet published_at impact_level cyclone_tag scraped_at".split()
    batch = {row[0]:dict(zip(fields,row)) for row in rows}
    for row in batch.values():
        row["published_at"] = row["published_at"] or None
    if batch:
        request("news_articles", "POST", body=list(batch.values()), prefer="resolution=merge-duplicates")
