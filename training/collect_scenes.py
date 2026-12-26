"""Collect matched daily NASA GIBS imagery for the North Indian Ocean benchmark."""
import csv
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from pathlib import Path
from io import BytesIO
import requests
from PIL import Image

ROOT = Path(__file__).resolve().parent
CACHE = ROOT / "scene_cache"
WMS = "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi"

def cases():
    with (ROOT / "ibtracs_ni_reference.csv").open() as f:
        rows = list(csv.DictReader(f))
    by_time = {(r["SID"], r["ISO_TIME"]): r for r in rows}
    dates = {r["ISO_TIME"][:10] for r in rows}
    for r in rows:
        t = datetime.fromisoformat(r["ISO_TIME"])
        if t.hour != 6:
            continue
        future = by_time.get((r["SID"], str(t + timedelta(days=1))))
        for shift in (0, 30):
            day = (t + timedelta(days=shift)).date().isoformat()
            if shift and any((t + timedelta(days=shift+i)).date().isoformat() in dates for i in (-1,0,1)):
                continue
            track = {}
            if not shift:
                for hours in (6,12,24):
                    row = by_time.get((r["SID"], str(t + timedelta(hours=hours))))
                    if row:
                        track[str(hours)] = [float(row["NEWDELHI_LAT"]),float(row["NEWDELHI_LON"]),
                                             round(float(row["NEWDELHI_WIND"])*1.852,1)]
            yield dict(track=track,id=r["SID"]+"_"+day, day=day, storm=r["SID"], name=r["NAME"],
                       lat=float(r["NEWDELHI_LAT"]), lon=float(r["NEWDELHI_LON"]),
                       grade="control" if shift else r["NEWDELHI_GRADE"],
                       wind=None if shift else round(float(r["NEWDELHI_WIND"])*1.852,1),
                       target=None if shift or not future else round(float(future["NEWDELHI_WIND"])*1.852,1))

def url(c, sensor):
    x,y=c["lon"],c["lat"]
    return (WMS+"?SERVICE=WMS&REQUEST=GetMap&VERSION=1.1.1&LAYERS=MODIS_"+sensor+
            "_CorrectedReflectance_TrueColor&STYLES=&FORMAT=image/jpeg&SRS=EPSG:4326"+
            f"&BBOX={x-6},{y-6},{x+6},{y+6}&WIDTH=128&HEIGHT=128&TIME={c['day']}")

def fetch(job):
    c,sensor=job
    file=CACHE/(c["id"]+sensor+".jpg")
    if file.exists():
        return True
    try:
        response=requests.get(url(c,sensor),timeout=18)
        response.raise_for_status()
        im=Image.open(BytesIO(response.content))
        im.load()
        if im.size!=(128,128):
            return False
        file.write_bytes(response.content)
        return True
    except (requests.RequestException,OSError):
        return False

if __name__=="__main__":
    CACHE.mkdir(exist_ok=True)
    jobs=[(c,s) for c in cases() for s in ("Terra","Aqua")]
    print(len(jobs))
    with ThreadPoolExecutor(5) as pool:
        print(sum(pool.map(fetch,jobs)), "images downloaded")
