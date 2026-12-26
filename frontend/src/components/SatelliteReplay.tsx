import { useEffect, useState } from "react";
import { apiBaseUrl } from "../api";
import "./SatelliteReplay.css";

type Prediction = {presence: number; intensity: number | null; wind: number | null};
type Scene = {
  id: string; day: string; storm: string; name: string; lat: number; lon: number;
  track:Record<string,number[]>; grade: string; wind: number | null; target: number | null; prediction: Prediction;
};
type Score = {f1:number; n:number; tp:number; fp:number; fn:number; tn:number};
type Report = {
  excluded:Record<string,number>; cases: Scene[]; train:number; test:number; storms:number;
  metrics:{presence:Score; intensity:Score; wind:{n:number; mae:number; persistence:number}};
};

function ScoreCard({name,score}:{name:string;score:Score}) {
  return <div><strong>{name} F1 {score.f1.toFixed(3)}</strong>
    <span>{score.n} pairs · {score.tp} hits · {score.tn} correct negatives</span>
    <span>{score.fp} false positives · {score.fn} misses</span></div>;
}

async function encode(source: string | File) {
  const blob = typeof source === "string" ? await fetch(source).then(r => {
    if (!r.ok) throw new Error("Image unavailable");
    return r.blob();
  }) : source;
  if (blob.size > 150000) throw new Error("Use crops under 150 KB each.");
  return new Promise<string>((resolve,reject)=>{
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("Cannot read image"));
    reader.readAsDataURL(blob);
  });
}

type Point = {centre_lat:number;centre_lon:number;max_sustained_wind_kph:number};
function TrackCheck({scene}:{scene:Scene}) {
  const [forecast,setForecast] = useState<Record<string,Point>>();
  const [status,setStatus] = useState("Run track comparison");
  async function compare() {
    setStatus("Computing…");
    try {
      const sample_id = "track_"+scene.storm+"_"+scene.day.replaceAll("-","")+"T0600Z";
      const response = await fetch(apiBaseUrl+"/api/v3/inference",{
        method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({sample_id}),
        signal:AbortSignal.timeout(30000)
      });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!data.model_provenance?.is_trained_ml_model) throw new Error();
      setForecast(data);
    } catch {setStatus("Track unavailable · retry");}
  }
  return <div>
    <p>Separate track model · starts from the recorded position and intensity at 06 UTC using prior motion.</p>
    {!forecast ? <button className="op-btn-primary" disabled={status==="Computing…"} onClick={compare}>{status}</button> :
      <div style={{overflowX:"auto"}}><table><thead><tr><th>Lead</th><th>Predicted °N, °E</th><th>Recorded °N, °E</th><th>Track error</th><th>Wind, predicted / recorded</th></tr></thead>
        <tbody>{Object.entries(scene.track).map(([hour,[lat,lon,wind]])=>{
          const point = forecast["forecast_"+hour+"h"];
          const rad = Math.PI/180;
          const a = Math.sin((lat-point.centre_lat)*rad/2)**2+Math.cos(lat*rad)*Math.cos(point.centre_lat*rad)*Math.sin((lon-point.centre_lon)*rad/2)**2;
          return <tr key={hour}><td>+{hour}h</td><td>{point.centre_lat.toFixed(2)}, {point.centre_lon.toFixed(2)}</td>
            <td>{lat}, {lon}</td><td>{(12742*Math.asin(Math.sqrt(Math.min(1,a)))).toFixed(1)} km</td>
            <td>{point.max_sustained_wind_kph} / {wind} km/h</td></tr>;
        })}</tbody></table></div>}
  </div>;
}

function Replay({report}:{report:Report}) {
  const [index,setIndex] = useState(() => Math.max(0,report.cases.findIndex(c=>c.name!=="UNNAMED" && c.target!=null)));
  const [custom,setCustom] = useState(false);
  const [files,setFiles] = useState<Record<string,File|undefined>>({});
  const [result,setResult] = useState<Prediction>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const scene = report.cases[index];
  const path = (sensor:string) => "/modis/"+scene.id+sensor+".jpg";
  const clear = () => {setResult(undefined);setError("");};
  async function run() {
    setBusy(true);
    clear();
    try {
      const [terra,aqua] = await Promise.all(["Terra","Aqua"].map(sensor =>
        encode(custom ? files[sensor]! : path(sensor))));
      const response = await fetch(apiBaseUrl+"/api/v3/modis",{
        method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({terra,aqua}),
        signal:AbortSignal.timeout(90000)
      });
      if (!response.ok) throw new Error(response.status===422 ? "Check image size, coverage and contrast." : "Inference unavailable. Retry after the server starts.");
      setResult((await response.json()).prediction);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Inference unavailable");
    } finally {setBusy(false);}
  }
  return <>
    <div className="sat-actions">
      <button disabled={busy} aria-pressed={!custom} onClick={()=>{setCustom(false);clear();}}>Historical replay</button>
      <button disabled={busy} aria-pressed={custom} onClick={()=>{setCustom(true);clear();}}>Upload a pair</button>
    </div>
    {custom ? <p>Choose matching NASA GIBS MODIS corrected reflectance true-colour crops from the same day. Use 12° × 12° centred on the candidate, north up, EPSG:4326, 128 × 128 JPEG or PNG. Other products can produce misleading results.</p>
      : <label>Test image pair
        <select disabled={busy} value={index} onChange={e=>{setIndex(Number(e.target.value));clear();}}>
          {report.cases.map((c,i)=><option key={c.id} value={i}>{c.day} · {c.lat}° N, {c.lon}° E · {i+1}/{report.test}</option>)}
        </select>
      </label>}
    <div className="sat-pair">
      {["Terra","Aqua"].map(sensor=><label key={sensor}>{sensor} MODIS
        {custom ? <input type="file" disabled={busy} accept="image/jpeg,image/png" onChange={e=>{
          setFiles({...files,[sensor]:e.target.files?.[0]});clear();
        }}/> : <img width="220" height="220" src={path(sensor)} alt={sensor+" true colour on "+scene.day}/>}
      </label>)}
      <div aria-live="polite" className="sat-output">
        {!result && <><strong>{busy ? "Processing imagery" : "Model output"}</strong><p>{custom ? "Add both images to start." : "Run the model to reveal the prediction and recorded storm label."}</p></>}
        <button className="op-btn-primary" disabled={busy || (custom && !(files.Terra && files.Aqua))} onClick={run}>
          {busy ? "Scoring pixels…" : "Run satellite model"}
        </button>
        {error && <p role="alert">{error}</p>}
        {result && <>
          <p><strong>{result.presence ? (result.intensity ? "Cyclonic storm or stronger" : "Depression or deep depression") : "No storm signal"}</strong></p>
          {result.wind != null && <p>Experimental image-only next-day wind {result.wind} km/h</p>}
          {!custom && <p>Reference · {scene.grade==="control" ? "Matched control day" :
            scene.name+" ("+scene.grade+") · "+scene.wind+" km/h"}<br/>
            {scene.target != null && <>Next day {scene.target} km/h {result.wind != null && <>· absolute error {Math.abs(scene.target-result.wind).toFixed(1)} km/h</>}</>}
          </p>}
        </>}
      </div>
    </div>
    {result && !custom && Object.keys(scene.track).length>0 && <TrackCheck key={scene.id} scene={scene}/>}
  </>;
}

export default function SatelliteReplay() {
  const [report,setReport] = useState<Report>();
  const [failed,setFailed] = useState(false);
  useEffect(()=>{
    fetch("/modis/results.json").then(r=>r.json()).then(setReport).catch(()=>setFailed(true));
  },[]);
  const m = report?.metrics;
  return <section className="op-technical-panel sat-review">
    <div className="op-section-kicker">North Indian Ocean · research model</div>
    <h2>Storm detection from paired imagery</h2>
    <p>Choose a candidate location or upload matching images. The model uses pixels alone and cannot search the whole ocean.</p>
    {report && m ? <>
      <Replay report={report}/>
      <div className="sat-metrics">
        <ScoreCard name="Storm detection" score={m.presence}/>
        <ScoreCard name="Intensity class" score={m.intensity}/>
        <div><strong>Wind error {m.wind.mae} km/h</strong><span>Mean absolute error · {m.wind.n} pairs</span>
          <span>Unchanged wind baseline {m.wind.persistence} km/h</span></div>
      </div>
      {m.wind.mae > m.wind.persistence && <p>On these cases, carrying forward the recorded wind was more accurate than the image-only estimate. Use the separate track comparison to examine state-based forecasts.</p>}
      <details><summary>How the test works · {report.storms} held-out storms</summary>
        <p>Trained on {report.train} pairs before 2022, tested on {report.test} later pairs with separate storm IDs. Daily <a href="https://worldview.earthdata.nasa.gov/">NASA EOSDIS GIBS imagery</a> is matched to NOAA IBTrACS v04r01 at 06 UTC. Control crops use the same location 30 days later with no nearby date in our regional storm list. These are proxy negatives. Quality checks or unavailable images excluded {Object.values(report.excluded).reduce((a,b)=>a+b,0)} pairs before splitting.</p>
        <p>Two logistic classifiers use concentric cloud brightness, colour and texture statistics. The second separates depressions from cyclonic storms or stronger on known storm days. Ridge regression estimates next-day wind where a following record exists. Scores evaluate each stage separately. Daily composites can include imagery after 06 UTC, so the lead time varies. Results are unsuitable for warnings.</p>
        <a href="/modis/results.json" download>Download all predictions and reference labels</a>
      </details>
    </> : <p>{failed ? "Satellite benchmark unavailable" : "Loading image pairs…"}</p>}
  </section>;
}
