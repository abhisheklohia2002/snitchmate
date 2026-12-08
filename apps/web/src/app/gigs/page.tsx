'use client';
import Link from 'next/link';
import {useRef,useState} from 'react';
import {Input} from 'antd';
import {Button as MobileButton} from 'antd-mobile';
import {Scissors,Clock3,SlidersHorizontal,X} from 'lucide-react';
import {PageTitle,useLoad} from '@/components/Shared';
import {money} from '@/lib/api';
type Gig={id:string;slug:string;title:string;description:string;category:{title:string};tailor:{shopName:string;pincode:string};packages:{tier:string;pricePaise:string;deliveryDays:number}[];images:{fileId:string}[]};
export default function Gigs(){
 const [pin,setPin]=useState(''),[filter,setFilter]=useState('');
 const filterRef=useRef<HTMLDialogElement>(null);
 const [filterError,setFilterError]=useState(false);
 const {data,loading,error}=useLoad<{items:Gig[];total:number}>('/gigs'+(filter?'?pincode='+encodeURIComponent(filter):''));
 return <div className="container">
  <PageTitle eyebrow="Tailor-made services" title="Discover tailoring gigs" lead="Explore verified local tailors, choose a package, and request a quote with doorstep pickup and delivery."/>
  <form className="card gigs-desktop-filter" style={{display:'flex',gap:12,alignItems:'end',flexWrap:'wrap'}} onSubmit={e=>{e.preventDefault();if(!pin||/^\d{6}$/.test(pin))setFilter(pin);}}>
   <label style={{flex:'1 1 240px',margin:0}}>Serviceable pincode<Input size="large" value={pin} maxLength={6} inputMode="numeric" onChange={e=>setPin(e.target.value.replace(/\D/g,'').slice(0,6))} placeholder="All areas / enter pincode"/></label>
   <button type="submit" className="btn">Find gigs</button>
   {filter&&<button type="button" className="btn secondary" onClick={()=>{setFilter('');setPin('');}}>Show all</button>}
  </form>
  <div className="gigs-mobile-filter">
   <MobileButton block onClick={()=>{setPin(filter);setFilterError(false);filterRef.current?.showModal();}}>
    <span className="gigs-filter-trigger"><SlidersHorizontal size={18} aria-hidden="true"/>{filter?`Pincode: ${filter}`:'Filter by pincode'}</span>
   </MobileButton>
  </div>
  <dialog className="gigs-mobile-sheet" ref={filterRef} aria-labelledby="gigs-filter-title" onClick={e=>{if(e.target===e.currentTarget)e.currentTarget.close();}}>
   <form onSubmit={e=>{e.preventDefault();if(pin&&!/^\d{6}$/.test(pin)){setFilterError(true);return;}setFilter(pin);filterRef.current?.close();}}>
    <div className="gigs-sheet-header"><h2 id="gigs-filter-title">Filter gigs</h2><button type="button" aria-label="Close filters" className="mobile-drawer-close" onClick={()=>filterRef.current?.close()}><X size={22}/></button></div>
    <label htmlFor="mobile-gig-pincode">Serviceable pincode</label>
    <input id="mobile-gig-pincode" value={pin} maxLength={6} inputMode="numeric" autoComplete="postal-code" aria-invalid={filterError} aria-describedby={filterError?'mobile-gig-pincode-error':undefined} onChange={e=>{setPin(e.target.value.replace(/\D/g,'').slice(0,6));setFilterError(false);}} placeholder="Enter 6-digit pincode"/>
    {filterError&&<p className="error" id="mobile-gig-pincode-error" role="alert">Enter a 6-digit pincode.</p>}
    <div className="gigs-sheet-actions"><MobileButton block onClick={()=>{setPin('');setFilter('');filterRef.current?.close();}}>Show all</MobileButton><MobileButton block color="primary" type="submit">Find gigs</MobileButton></div>
   </form>
  </dialog>
  {loading&&<p>Loading gigs…</p>}{error&&<p className="error">{error}</p>}
  {!loading&&data?.items.length===0&&<div className="empty"><h3>No gigs here yet</h3><p>Approved tailors can publish gigs from their dashboard.</p></div>}
  <div className="grid-3" style={{paddingBottom:65,marginTop:26}}>
   {data?.items.map(g=><article className="card" key={g.id}>
    <div className="service-illustration" style={{height:175,marginBottom:16}}>
     {g.images[0]?<img src={'/api/v1/gigs/'+encodeURIComponent(g.slug)+'/images/'+g.images[0].fileId} alt={g.title} style={{width:'100%',height:'100%',objectFit:'cover',borderRadius:10}}/>:<Scissors size={72}/>}
    </div>
    <span className="pill">{g.category.title}</span><h3 style={{marginTop:12}}>{g.title}</h3>
    <p>{g.description.slice(0,135)}{g.description.length>135?'…':''}</p>
    <p className="small-note">{g.tailor.shopName} · {g.tailor.pincode}</p>
    <div className="price-row"><strong>From {money(g.packages[0]?.pricePaise)}</strong><span className="small-note"><Clock3 size={14} style={{verticalAlign:'middle'}}/> {g.packages[0]?.deliveryDays} days</span></div>
    <Link href={'/gigs/'+g.slug} className="btn small">View packages →</Link>
   </article>)}
  </div>
 </div>;
}