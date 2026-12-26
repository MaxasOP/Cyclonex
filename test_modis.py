import base64
import json
import unittest
from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient
from PIL import Image
from sklearn.metrics import confusion_matrix, f1_score

from main import app
from modis import pair, predict
from training.collect_scenes import cases

PUBLIC = Path(__file__).parent / "frontend" / "public" / "modis"


class ModisTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = json.loads((PUBLIC / "results.json").read_text())
        cls.client = TestClient(app)

    def test_published_replay_and_scores(self):
        expected = {c["id"]:c for c in cases()}
        rows = self.report["cases"]
        self.assertEqual(len(rows), self.report["test"])
        self.assertEqual(len({c["id"] for c in rows}),len(rows))
        for c in rows:
            self.assertGreaterEqual(c["storm"][:4], "2022")
            self.assertGreaterEqual(c["day"][:4], "2022")
            for key,value in expected[c["id"]].items():
                self.assertEqual(c[key],value)
            with Image.open(PUBLIC/(c["id"]+"Terra.jpg")) as a, Image.open(PUBLIC/(c["id"]+"Aqua.jpg")) as b:
                self.assertEqual(predict(pair(a,b)),c["prediction"])
        for task in ["presence","intensity"]:
            selected = [r for r in rows if r[task] is not None]
            y = [r[task] for r in selected]
            p = [r["prediction"][task] for r in selected]
            m = self.report["metrics"][task]
            self.assertEqual(round(f1_score(y,p),3),m["f1"])
            self.assertEqual(confusion_matrix(y,p).tolist(),[[m["tn"],m["fp"]],[m["fn"],m["tp"]]])
        targets = [r for r in rows if r["target"] is not None]
        for field in ["mae","persistence"]:
            errors = [abs((r["prediction"]["wind"] if field=="mae" else r["wind"])-r["target"]) for r in targets]
            self.assertAlmostEqual(np.mean(errors),self.report["metrics"]["wind"][field],delta=.051)

    def test_scoring_and_suppression(self):
        for signal in (0,1):
            c = next(r for r in self.report["cases"] if r["prediction"]["presence"]==signal)
            body = {s.lower():base64.b64encode((PUBLIC/(c["id"]+s+".jpg")).read_bytes()).decode()
                    for s in ("Terra","Aqua")}
            result = self.client.post("/api/v3/modis",json=body)
            self.assertEqual(result.status_code,200)
            self.assertEqual(result.json()["prediction"],c["prediction"] if signal else
                             dict(presence=0,intensity=None,wind=None))

    def test_invalid_input(self):
        self.assertEqual(self.client.post("/api/v3/modis",json={"terra":"bad","aqua":"bad"}).status_code,422)
        for size in (32,128):
            blank = Image.new("RGB",(size,size))
            with self.assertRaises(ValueError):
                pair(blank,blank)
