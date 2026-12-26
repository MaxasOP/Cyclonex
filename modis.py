"""CPU-only inference on paired, co-located NASA GIBS MODIS daytime scenes."""
import json
from pathlib import Path
from functools import lru_cache

import numpy as np
from PIL import Image

MODEL = Path(__file__).parent / "models" / "modis.json"
Y, X = np.indices((128,128)) - 63.5
R = np.hypot(X,Y)
RINGS = [(R >= i) & (R < i+8) for i in range(0,64,8)]


def extract(image):
    if image.size != (128,128):
        raise ValueError("Use a 128 by 128 pixel MODIS crop.")
    rgb = np.asarray(image.convert("RGB"), dtype=float)/255
    gray = rgb.mean(axis=2)
    valid = gray > .035
    if valid.mean() < .80 or gray.std() < .035:
        raise ValueError("Insufficient coverage or contrast.")
    gy,gx = np.gradient(gray)
    texture = np.hypot(gx,gy)
    features = []
    for ring in RINGS:
        mask = ring & valid
        if mask.sum() < ring.sum()*.6:
            raise ValueError("Incomplete coverage around the centre.")
        pixels = gray[mask]
        features.extend([pixels.mean(),pixels.std(),(pixels>.75).mean(),
                         texture[mask].mean(), np.ptp(rgb[mask],axis=1).mean()])
    return np.array(features)


def pair(terra, aqua):
    a,b = extract(terra),extract(aqua)
    return np.concatenate([(a+b)/2,abs(a-b)])


@lru_cache(maxsize=1)
def weights():
    return json.loads(MODEL.read_text())


def predict(vector, model=None):
    model = model or weights()
    result = {}
    for name,m in model.items():
        z = (vector-m["mean"])/m["scale"]
        score = float(z @ m["coef"] + m["intercept"])
        result[name] = round(max(0,score),1) if name=="wind" else int(score>=0)
    return result
