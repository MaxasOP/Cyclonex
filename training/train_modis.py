"""Run python -m training.train_modis after python training/collect_scenes.py."""
import json
import shutil
from collections import Counter
import numpy as np
from PIL import Image
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.metrics import f1_score, confusion_matrix
from sklearn.preprocessing import StandardScaler

from modis import MODEL, pair, predict
from training.collect_scenes import CACHE, ROOT, cases

PUBLIC = ROOT.parent / "frontend" / "public" / "modis"


def files(c):
    return [CACHE/(c["id"]+s+".jpg") for s in ("Terra","Aqua")]


def load():
    rows = []
    counts = Counter()
    for c in cases():
        a,b = files(c)
        try:
            with Image.open(a) as first, Image.open(b) as second:
                vector = pair(first,second)
        except (ValueError,OSError) as e:
            counts[str(e) if isinstance(e,ValueError) else "missing"] += 1
            continue
        c["presence"] = int(c["grade"] != "control")
        c["intensity"] = int(c["grade"] not in ("D","DD")) if c["presence"] else None
        rows.append((c,vector))
    return rows,counts


def train(rows):
    model = {}
    for task,key in [("presence","presence"),("intensity","intensity"),("wind","target")]:
        subset = [(v,c[key]) for c,v in rows if c[key] is not None]
        x,y = zip(*subset)
        scaler = StandardScaler().fit(x)
        estimator = Ridge(alpha=300) if task=="wind" else LogisticRegression(C=.04,class_weight="balanced")
        estimator.fit(scaler.transform(x),y)
        model[task] = dict(mean=scaler.mean_.tolist(),scale=scaler.scale_.tolist(),
                           coef=estimator.coef_.flatten().tolist(),
                           intercept=float(np.ravel(estimator.intercept_)[0]))
    return model


def evaluate(rows,model):
    results = [dict(c,prediction=predict(v,model)) for c,v in rows]
    metrics = {}
    for task in ["presence","intensity"]:
        sample = [c for c in results if c[task] is not None]
        y = [c[task] for c in sample]
        p = [c["prediction"][task] for c in sample]
        tn,fp,fn,tp = confusion_matrix(y,p,labels=[0,1]).ravel().tolist()
        metrics[task] = dict(f1=round(f1_score(y,p),3),tp=tp,tn=tn,fp=fp,fn=fn,n=len(y))
    sample = [c for c in results if c["target"] is not None]
    metrics["wind"] = dict(n=len(sample),
        mae=round(float(np.mean([abs(c["prediction"]["wind"]-c["target"]) for c in sample])),1),
        persistence=round(float(np.mean([abs(c["wind"]-c["target"]) for c in sample])),1))
    return results,metrics


if __name__=="__main__":
    rows,excluded = load()
    train_rows = [(c,v) for c,v in rows if c["storm"][:4] < "2022" and c["day"] < "2022"]
    test_rows = [(c,v) for c,v in rows if c["storm"][:4] >= "2022" and c["day"] >= "2022"]
    assert not {c["storm"] for c,_ in train_rows} & {c["storm"] for c,_ in test_rows}
    if excluded["missing"]:
        raise RuntimeError("Incomplete download. Rerun training/collect_scenes.py to retry missing pairs.")
    model = train(train_rows)
    results,metrics = evaluate(test_rows,model)
    print(len(train_rows),len(results),excluded,metrics)
    PUBLIC.mkdir(exist_ok=True)
    for c in results:
        for file in files(c):
            shutil.copyfile(file,PUBLIC/file.name)
    MODEL.write_text(json.dumps(model))
    report = dict(metrics=metrics,train=len(train_rows),test=len(results),
                  storms=len({c["storm"] for c in results if c["presence"]}),
                  excluded=excluded,cases=results)
    (PUBLIC/"results.json").write_text(json.dumps(report,indent=2))
