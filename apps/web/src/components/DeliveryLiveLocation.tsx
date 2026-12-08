'use client';
import {useEffect,useRef,useState} from 'react';
import type {CircleMarker,Map as LeafletMap} from 'leaflet';
import {api,post} from '@/lib/api';

type Point={latitude:number;longitude:number;receivedAt:string;expiresAt:string;direction:string};
type Tracking={inTransit:boolean;location:Point|null};
const refreshMs=8500;
const approximate=(v:number)=>Math.round(v*1000)/1000;

export function RiderLocationSharing({jobId}:{jobId:string}){
 const [mode,setMode]=useState<'off'|'starting'|'sharing'>('off');
 const [error,setError]=useState('');
 const control=useRef<{version:number;timer?:number;session?:string}>({version:0});
 const endpoint=`/courier/jobs/${encodeURIComponent(jobId)}/live-location`;
 useEffect(()=>{
  const current=control.current;
  function release(){
   current.version++;
   window.clearTimeout(current.timer);
   if(current.session){
    const id=current.session;current.session=undefined;
    void api(`${endpoint}/${id}`,{method:'DELETE',keepalive:true}).catch(()=>{});
   }
  }
  function pause(){if(document.hidden){release();setMode('off');setError('Sharing paused when you left this screen.');}}
  document.addEventListener('visibilitychange',pause);
  window.addEventListener('pagehide',release);
  return ()=>{document.removeEventListener('visibilitychange',pause);window.removeEventListener('pagehide',release);release();};
 },[endpoint]);
 function stop(message=''){
  const current=control.current;
  current.version++;window.clearTimeout(current.timer);
  const id=current.session;current.session=undefined;
  if(id)void api(`${endpoint}/${id}`,{method:'DELETE',keepalive:true}).catch(()=>{});
  setMode('off');setError(message);
 }
 function start(){
  if(!navigator.geolocation){setError('Location is unavailable on this browser. You can still complete the handoff.');return;}
  const current=control.current,version=++current.version;
  setMode('starting');setError('');
  function sample(){
   if(current.version!==version||document.hidden)return;
   navigator.geolocation.getCurrentPosition(async position=>{
    if(current.version!==version||document.hidden)return;
    const point={latitude:approximate(position.coords.latitude),longitude:approximate(position.coords.longitude)};
    try{
     if(!current.session){
      const result=await post<{sessionId:string}>(`${endpoint}/start`,point);
      if(current.version!==version||document.hidden){void api(`${endpoint}/${result.sessionId}`,{method:'DELETE',keepalive:true}).catch(()=>{});return;}
      current.session=result.sessionId;setMode('sharing');
     }else{
      await post(endpoint,{...point,sessionId:current.session});
     }
     if(current.version===version)current.timer=window.setTimeout(sample,refreshMs);
    }catch{if(current.version===version)stop('Location sharing stopped. You can try again while the parcel is in transit.');}
   },failure=>{
    if(current.version===version)stop(failure.code===1?'Location permission was not granted. You can still complete the handoff.':'Your phone could not get a recent location. Try again when you have a signal.');
   },{enableHighAccuracy:false,maximumAge:4000,timeout:9000});
  }
  sample();
 }
 return <section className="card sm-live-card">
  <h3>Share live location</h3>
  <p className="small-note">Optional. The customer sees your latest approximate position for this leg only. Keep this page open; sharing stops on drop-off or when you leave the screen.</p>
  <button type="button" className="btn secondary small" onClick={()=>mode==='off'?start():stop()}>{mode==='sharing'?'Stop sharing location':mode==='starting'?'Cancel location request':'Start sharing location'}</button>
  <p className="small-note" role="status">{error||(mode==='sharing'?'Sharing your approximate location with this order’s customer.':mode==='starting'?'Waiting for your phone to share a location.':'Not sharing.')}</p>
 </section>;
}

function DeliveryMap({point}:{point:Point}){
 const root=useRef<HTMLDivElement>(null);
 const map=useRef<LeafletMap|null>(null);
 const marker=useRef<CircleMarker|null>(null);
 const latest=useRef(point);
 const [failed,setFailed]=useState(false);
 useEffect(()=>{
  let gone=false;
  void import('leaflet').then(L=>{
   if(gone||!root.current)return;
   const {latitude,longitude}=latest.current;
   const instance=L.map(root.current,{scrollWheelZoom:false,maxZoom:14}).setView([latitude,longitude],13);
   map.current=instance;
   const tiles=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:14,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'});
   tiles.on('tileerror',()=>{if(!gone)setFailed(true);});
   tiles.addTo(instance);
   marker.current=L.circleMarker([latitude,longitude],{radius:10,color:'#fff',weight:3,fillColor:'#1d6950',fillOpacity:1}).addTo(instance).bindTooltip('Approximate rider location');
  }).catch(()=>{if(!gone)setFailed(true);});
  return ()=>{gone=true;map.current?.remove();map.current=null;marker.current=null;};
 },[]);
 useEffect(()=>{
  latest.current=point;
  const {latitude,longitude}=point;
  marker.current?.setLatLng([latitude,longitude]);
  map.current?.panTo([latitude,longitude],{animate:false});
 },[point]);
 return <>
  <div ref={root} className="stitchmate-map sm-live-map" role="region" aria-label="Map showing the rider’s approximate location"/>
  {failed&&<p className="small-note" role="status">Some map tiles could not load. The delivery milestones are still available below.</p>}
 </>;
}

export function CustomerLiveDelivery({orderId,active}:{orderId:string;active:boolean}){
 const [data,setData]=useState<Tracking|null>(null);
 const [openMap,setOpenMap]=useState(false);
 useEffect(()=>{
  if(!active)return;
  let gone=false;
  let timer:number|undefined;
  let controller:AbortController|undefined;
  async function read(){
   if(gone||document.hidden||controller)return;
   controller=new AbortController();
   const safetyTimer=window.setTimeout(()=>controller?.abort(),5000);
   try{
    const next=await api<Tracking>(`/orders/${encodeURIComponent(orderId)}/live-location`,{signal:controller.signal});
    if(!gone&&!document.hidden){
     const p=next.location;
     setData({...next,location:p&&Date.parse(p.expiresAt)>Date.now()?p:null});
    }
   }catch{if(!gone)setData(null);}
   finally{window.clearTimeout(safetyTimer);controller=undefined;if(!gone&&!document.hidden)timer=window.setTimeout(read,refreshMs);}
  }
  function visibility(){window.clearTimeout(timer);if(document.hidden){controller?.abort();setData(null);}else void read();}
  document.addEventListener('visibilitychange',visibility);
  void read();
  return ()=>{gone=true;window.clearTimeout(timer);controller?.abort();document.removeEventListener('visibilitychange',visibility);};
 },[orderId,active]);
 const point=active?data?.location:null;
 useEffect(()=>{
  if(!point)return;
  const expiry=window.setTimeout(()=>setData(previous=>previous?.location?.receivedAt===point.receivedAt?{...previous,location:null}:previous),Math.max(0,Date.parse(point.expiresAt)-Date.now()));
  return ()=>window.clearTimeout(expiry);
 },[point]);
 if(!active)return null;
 return <section className="card sm-live-card" aria-label="Live delivery tracking">
  <h3>Live delivery tracking</h3>
  {!point?<p role="status">{data?.inTransit?'Rider location is unavailable right now. Check the delivery milestones below.':'Rider location appears after pickup if the rider chooses to share it.'}</p>:<>
   <p role="status">Approximate rider location · updated {new Date(point.receivedAt).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'})}.</p>
   {openMap?<><DeliveryMap point={point}/><button type="button" className="btn secondary small" onClick={()=>setOpenMap(false)}>Hide map</button></>:<button type="button" className="btn secondary small" onClick={()=>setOpenMap(true)}>Show live map</button>}
  </>}
 </section>;
}
