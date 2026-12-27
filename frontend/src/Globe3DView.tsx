import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { illustrativeTracks } from "./illustrativeTracks";
import "./globe.css";

type Position = { lat: number; lng: number };
type Point = Position & {
  label: string;
  windSpeedKph: number;
  pressureHpa: number;
  uncertaintyKm?: number | null;
};
type Props = {
  center: Position;
  storm: Pick<Point, "windSpeedKph" | "pressureHpa"> & { preset: string; loading: boolean };
  trajectory?: Point[];
  locationName?: string;
  onExit3DGlobe: () => void;
  onSelectPreset?: (key: string) => void;
};

function direction({lat, lng}: Position) {
  return new THREE.Vector3().setFromSphericalCoords(1, (90-lat)*Math.PI/180, (90+lng)*Math.PI/180);
}

function createEarth(host: HTMLDivElement, fallback: () => void) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  host.append(renderer.domElement);
  renderer.domElement.addEventListener("webglcontextlost", fallback);
  const camera = new THREE.PerspectiveCamera(42, 1, .001, 100);
  const scene = new THREE.Scene();
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.minDistance = 1.12;
  controls.autoRotateSpeed = .6;
  const draw = () => renderer.render(scene, camera);
  let disposed = false;
  const texture = new THREE.TextureLoader().load("/earth-blue-marble.jpg", () => {
    if (!disposed) draw();
  }, undefined, fallback);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(1, 144, 96), new THREE.MeshBasicMaterial({map:texture}));
  const path = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({color:0x00ffda}));
  const eye = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.RingGeometry(.60,1,48),new THREE.MeshBasicMaterial({color:0xffffff}));
  const dot = new THREE.Mesh(new THREE.CircleGeometry(.65,48),new THREE.MeshBasicMaterial({color:0xb51739}));
  dot.renderOrder = 1;
  eye.add(rim,dot);
  scene.add(sphere,path,eye);
  let distance = 3;
  function resize() {
    const {clientWidth:w,clientHeight:h} = host;
    if (!w || !h) return;
    camera.aspect = w/h;
    camera.updateProjectionMatrix();
    const fit = 1/Math.sin(Math.atan(Math.tan(21*Math.PI/180)*Math.min(1,w/h)*.91));
    if (Math.abs(camera.position.length()-distance)<.001) camera.position.setLength(fit);
    distance = controls.maxDistance = fit;
    renderer.setPixelRatio(Math.min(devicePixelRatio,2));
    renderer.setSize(w,h);
    controls.update();
    render();
  }
  function render() {
    eye.scale.setScalar(Math.min(.04, 7*(camera.position.length()-1)/Math.max(host.clientHeight,1)));
    draw();
  }
  camera.position.set(0,0,3);
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  controls.addEventListener("change",render);
  resize();
  return {
    track(points:Point[]) {
      path.geometry.dispose();
      const samples: THREE.Vector3[] = [];
      for(let i=1;i<points.length;i++){
        const a=direction(points[i-1]), b=direction(points[i]);
        if(a.distanceTo(b)<1e-7) continue;
        if(!samples.length) samples.push(a.clone().multiplyScalar(1.001));
        for(let j=1;j<=48;j++) samples.push(a.clone().lerp(b,j/48).normalize().multiplyScalar(1.001));
      }
      path.geometry = samples.length ? new THREE.TubeGeometry(new THREE.CatmullRomCurve3(samples),samples.length,.0015,8) : new THREE.BufferGeometry();
      render();
    },
    focus(point:Point, zoom?:number) {
      const axis=direction(point);
      eye.position.copy(axis).multiplyScalar(1.004);
      eye.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1),axis);
      const radius = zoom ?? camera.position.length();
      camera.position.copy(axis).multiplyScalar(radius);
      controls.update();
      render();
    },
    spin(enabled:boolean) {
      controls.autoRotate = enabled;
      renderer.setAnimationLoop(enabled ? () => controls.update() : null);
    },
    dispose(){
      disposed=true;
      renderer.setAnimationLoop(null);
      observer.disconnect();
      controls.dispose();
      for(const mesh of [sphere,path,rim,dot]){
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      texture.dispose();
      renderer.domElement.removeEventListener("webglcontextlost",fallback);
      renderer.domElement.remove();
      renderer.dispose();
    }
  };
}

const coordinate = (v:number,positive:string,negative:string) => Math.abs(v).toFixed(2)+"°"+(v<0?negative:positive);

export default function Globe3DView({center,storm,trajectory=[],locationName,onExit3DGlobe,onSelectPreset}:Props) {
  const [replay,setReplay]=useState(false);
  const [step,setStep]=useState(0);
  const [playing,setPlaying]=useState(false);
  const [speed,setSpeed]=useState(1);
  const [spin,setSpin]=useState(false);
  const [flat,setFlat]=useState(false);
  const host=useRef<HTMLDivElement>(null);
  const earth=useRef<ReturnType<typeof createEarth>|null>(null);
  const stages=illustrativeTracks[storm.preset as keyof typeof illustrativeTracks];
  const history=replay && stages;
  const points:Point[]=history ? history.map(p=>({...p,label:(p.timeOffsetHours>0?"+":"")+p.timeOffsetHours+"h"})) :
    [{...center,...storm,label:"0h input"},...trajectory];
  const index=Math.min(step,points.length-1);
  const point=points[index];
  const last=points.length-1;
  const trackKey=JSON.stringify(points.map(p=>[p.lat,p.lng]));

  useEffect(()=>{
    if(flat || !host.current) return;
    try { earth.current=createEarth(host.current,()=>setFlat(true)); }
    catch { setFlat(true); }
    return ()=>{earth.current?.dispose();earth.current=null;};
  },[flat]);
  useEffect(()=>{earth.current?.track(points);},[trackKey]);
  useEffect(()=>{earth.current?.focus(point);},[point.lat,point.lng,trackKey]);
  useEffect(()=>{earth.current?.spin(spin);},[spin]);
  useEffect(()=>{setStep(0);setPlaying(false);setSpin(false);},[trackKey,storm.preset,replay]);
  useEffect(()=>{
    if(!playing) return;
    if(index>=last){setPlaying(false);return;}
    const timer=setTimeout(()=>setStep(index+1),2000/speed);
    return ()=>clearTimeout(timer);
  },[index,last,playing,speed]);
  function seek(i:number){setPlaying(false);setSpin(false);setStep(i);earth.current?.focus(points[i]);}
  return <section className="storm-atlas" aria-label="Storm globe">
    <div className="atlas-stage">
      <div className="atlas-earth" ref={host}>
        {flat && <svg viewBox="0 0 360 180" aria-label="Flat map fallback">
          <image href="/earth-blue-marble.jpg" width="360" height="180"/>
          {points.map((p,i)=><circle key={i} cx={180+p.lng} cy={90-p.lat} r={index===i?2:1} fill={index===i?"red":"cyan"} stroke="white" strokeWidth=".4"/>)}
        </svg>}
      </div>
      <div className="atlas-controls">
        {flat ? "3D unavailable · Flat map" : <>
          <button onClick={()=>{setSpin(false);earth.current?.focus(point,1.24)}}>Focus eye</button>
          <button onClick={()=>{setSpin(false);earth.current?.focus(point,100)}}>Full globe</button>
          <button aria-pressed={spin} onClick={()=>setSpin(!spin)}>{spin?"Stop rotation":"Rotate"}</button>
        </>}
      </div>
      <div className="atlas-player">
        <div>{points.map((p,i)=><button key={i} aria-pressed={i===index} onClick={()=>seek(i)}>{p.label.split(" ")[0]}</button>)}</div>
        <div>
          <button disabled={!index} onClick={()=>seek(index-1)} aria-label="Previous step">←</button>
          <button disabled={!last} onClick={()=>{if(index===last)setStep(0);setSpin(false);setPlaying(!playing)}}>{playing?"Pause":index===last && last?"Restart":"Play"}</button>
          <button disabled={index===last} onClick={()=>seek(index+1)} aria-label="Next step">→</button>
          <select aria-label="Playback speed" value={speed} onChange={e=>setSpeed(+e.target.value)}>{[1,2,4].map(n=><option key={n} value={n}>{n}×</option>)}</select>
        </div>
      </div>
    </div>
    <aside>
      <button onClick={onExit3DGlobe}>← Back to risk map</button>
      <label>Scenario<select disabled={storm.loading} value={storm.preset} onChange={e=>{setReplay(false);onSelectPreset?.(e.target.value);if(e.target.value==="custom")onExit3DGlobe()}}>
        {[...Object.keys(illustrativeTracks),"tauktae","custom"].map(k=><option key={k} value={k}>{k[0].toUpperCase()+k.slice(1)}</option>)}
      </select></label>
      {stages && <div className="atlas-modes">{["Forecast","Replay"].map((name,i)=><button key={name} aria-pressed={replay===!!i} onClick={()=>setReplay(!!i)}>{name}</button>)}</div>}
      <div aria-live="polite">
        <small>{history?"Illustrative replay · "+history[index].statusType:point.label}</small>
        <h2>{locationName?.split(" (")[0] || storm.preset}</h2>
        <p>{coordinate(point.lat,"N","S")} · {coordinate(point.lng,"E","W")}</p>
        <dl>
          <dt>Wind</dt><dd>{point.windSpeedKph} km/h</dd>
          <dt>Pressure</dt><dd>{point.pressureHpa} hPa</dd>
          {point.uncertaintyKm!=null && <><dt>Track error</dt><dd>{point.uncertaintyKm} km</dd></>}
        </dl>
      </div>
      <p>{history?"Illustrative stages relative to landfall. These values are separate from the model forecast.":storm.loading?"Updating scenario…":!last?"Forecast unavailable. Return to the risk map to update the scenario.":"Hours from the scenario input. Track error reflects historical model performance. This is a screening estimate, not an official warning."}</p>
      {!flat && <p>Drag to turn the globe. Scroll or pinch to zoom. The red marker shows the selected position.</p>}
    </aside>
  </section>;
}
