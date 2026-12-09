'use client';

import {useState,type FormEvent} from 'react';
import {useAuth} from '@/components/Auth';
import {Alert,useLoad} from '@/components/Shared';
import {api,money,post,textStatus} from '@/lib/api';

const costLabels = {
  pickupPaise:'Pickup rider cost', returnPaise:'Return rider cost',
  gatewayPaise:'Payment processing cost', otherPaise:'Other order costs (packaging, rework)'
} as const;
type CostKey = keyof typeof costLabels;
const keys = Object.keys(costLabels) as CostKey[];
type Costs = Record<CostKey,string>;
const empty = {pickupPaise:'',returnPaise:'',gatewayPaise:'',otherPaise:''};
type OrderMoney = {
  id:string;orderNumber:string;status:string;provider:string|null;reason:string|null;
  captured:string;refunded:string;deliveryFee:string|null;tax:string|null;margin:string|null;
  costs:(Costs & {revision:number})|null;
  payout:{netPaise:string;commissionPaise:string;status:string}|null;
};

function parseHundredths(value:string,maxWholeDigits:number) {
  const parts=/^(0|[1-9]\d*)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if(!parts?.[1]||parts[1].length>maxWholeDigits) throw new Error('Enter non-negative amounts with up to two decimal places.');
  return (BigInt(parts[1])*100n+BigInt((parts[2]??'').padEnd(2,'0'))).toString();
}

export function Earnings(){
 const {user}=useAuth();
 return <><OrderEarnings/>{user?.roles.includes('admin')&&<TailorRates/>}</>;
}

function OrderEarnings(){
 const [lookup,setLookup]=useState(''),[order,setOrder]=useState<OrderMoney|null>(null);
 const [costs,setCosts]=useState<Costs>(empty),[problem,setProblem]=useState(''),[saved,setSaved]=useState(''),[busy,setBusy]=useState(false);
 async function load(key:string) {
  const item=await api<OrderMoney>('/admin/finance/orders/'+encodeURIComponent(key.trim()));
  setOrder(item);
  setCosts(item.costs?Object.fromEntries(keys.map(key=>{
   const paise=BigInt(item.costs![key]);return [key,`${paise/100n}.${String(paise%100n).padStart(2,'0')}`];
  })) as Costs:empty);
 }
 async function find(event:FormEvent) {
  event.preventDefault();setBusy(true);setProblem('');setSaved('');setOrder(null);
  try{await load(lookup);}catch(error){setProblem((error as Error).message);}finally{setBusy(false);}
 }
 async function save(event:FormEvent) {
  event.preventDefault();if(!order)return;
  setBusy(true);setSaved('');setProblem('');
  try{
   const amounts=Object.fromEntries(keys.map(key=>[key,parseHundredths(costs[key],9)]));
   const result=await post<{revision:number}>('/admin/finance/orders/'+order.id+'/costs',{revision:order.costs?.revision??0,...amounts});
   setOrder({...order,costs:{...amounts as Costs,revision:result.revision},margin:null,reason:'Reload the order to refresh its margin.'});
   setSaved('Order costs saved.');
   try{await load(order.id);}catch{setProblem('Costs were saved. Reload the order to refresh the calculation.');}
  }catch(error){setProblem((error as Error).message);}finally{setBusy(false);}
 }
 return <section className="card" aria-labelledby="order-margin-title">
  <h3 id="order-margin-title">Per-order earnings</h3>
  <p className="small-note">This is order contribution before fixed overhead, not a bank settlement or net business profit. Captures may include test payments.</p>
  <Alert error={problem} success={saved}/>
  <form className="field-grid" onSubmit={find}>
   <label>Order number or UUID<input required maxLength={36} value={lookup} onChange={event=>setLookup(event.target.value)} disabled={busy}/></label>
   <div style={{alignSelf:'end'}}><button className="btn small" disabled={busy}>Find order</button></div>
  </form>
  {order&&<>
   <div className="table-scroll"><table>
    <caption>{order.orderNumber} · {textStatus(order.status)}</caption>
    <tbody>
     <tr><th scope="row">Recorded capture</th><td>{money(order.captured)} {order.provider==='DEV_MOCK'?'(simulation)':order.provider==='RAZORPAY'?'(Razorpay; test/live not recorded)':''}</td></tr>
     <tr><th scope="row">Delivery charged (included above)</th><td>{money(order.deliveryFee)}</td></tr>
     <tr><th scope="row">Tax excluded from contribution</th><td>{money(order.tax)}</td></tr>
     <tr><th scope="row">Recorded refunds</th><td>{money(order.refunded)}</td></tr>
     <tr><th scope="row">Tailor payable</th><td>{money(order.payout?.netPaise)} {order.payout&&'· '+textStatus(order.payout.status)}</td></tr>
     <tr><th scope="row">Commission (already reflected in payable)</th><td>{money(order.payout?.commissionPaise)}</td></tr>
     <tr><th scope="row">Order contribution</th><td>{order.reason??money(order.margin)}</td></tr>
    </tbody>
   </table></div>
   <form onSubmit={save}>
    <fieldset disabled={busy} style={{border:0,padding:0,margin:0}}>
     <legend>Actual costs in ₹</legend>
     <p className="small-note">Enter all four amounts. Use 0 only when there was no cost. Do not add refunds or tailor payout here.</p>
     <div className="field-grid">{keys.map(key=><label key={key}>{costLabels[key]}<input required inputMode="decimal" maxLength={12} value={costs[key]} onChange={event=>setCosts({...costs,[key]:event.target.value})}/></label>)}</div>
     <button className="btn small">Save actual costs</button>
    </fieldset>
   </form>
  </>}
 </section>;
}

type Rates={defaultRateBps:number;hasMore:boolean;tailors:{id:string;shopName:string;status:string;commissionPolicy:{rateBps:number}|null}[]};
function TailorRates(){
 const [search,setSearch]=useState(''),[query,setQuery]=useState('');
 const {data,error,loading,refresh}=useLoad<Rates>('/admin/finance/tailor-rates?q='+encodeURIComponent(query));
 const [id,setId]=useState(''),[rate,setRate]=useState(''),[busy,setBusy]=useState(false),[problem,setProblem]=useState(''),[saved,setSaved]=useState('');
 const tailor=data?.tailors.find(t=>t.id===id);
 async function save(event:FormEvent){
  event.preventDefault();if(!tailor)return;
  setBusy(true);setProblem('');setSaved('');
  try{
   const rateBps=rate.trim()===''?null:Number(parseHundredths(rate,3));
   if(rateBps!==null&&rateBps>10000)throw new Error('Commission must be between 0% and 100%.');
   await post('/admin/finance/tailor-rates/'+tailor.id,{rateBps});
   setSaved('Commission updated for '+tailor.shopName+'.');refresh();
  }catch(error){setProblem((error as Error).message);}finally{setBusy(false);}
 }
 return <section className="card" aria-labelledby="tailor-rate-title">
  <h3 id="tailor-rate-title">Tailor commission rates</h3>
  <p className="small-note">Rates apply to newly issued quotes only. Leave the field blank to use the default{data?` (${data.defaultRateBps/100}%)`:''}.</p>
  <Alert error={problem||error} success={saved}/>
  <form className="field-grid" onSubmit={event=>{
   event.preventDefault();setId('');setRate('');setSaved('');setProblem('');setQuery(search.trim());
  }}>
   <label>Find tailor by shop name<input value={search} onChange={event=>setSearch(event.target.value)} maxLength={100}/></label>
   <div style={{alignSelf:'end'}}><button className="btn small" disabled={busy||loading}>Find tailor</button></div>
  </form>
  {data?.hasMore&&<p className="small-note">Showing the first 100 results. Search by shop name to narrow the list.</p>}
  <form onSubmit={save}>
   <fieldset disabled={busy||loading} style={{border:0,padding:0,margin:0}}>
    <div className="field-grid">
     <label>Tailor<select required value={id} onChange={event=>{
      const next=event.target.value;const savedRate=data?.tailors.find(t=>t.id===next)?.commissionPolicy?.rateBps;
      setId(next);setRate(savedRate===undefined?'':String(savedRate/100));setSaved('');setProblem('');
     }}><option value="">Choose tailor</option>{data?.tailors.map(t=><option key={t.id} value={t.id}>{t.shopName} · {textStatus(t.status)} · {t.id.slice(0,8)}</option>)}</select></label>
     <label>Commission %<input inputMode="decimal" maxLength={6} value={rate} onChange={event=>setRate(event.target.value)}/></label>
    </div>
    <button className="btn small" disabled={!tailor}>Save rate for future quotes</button>
   </fieldset>
  </form>
 </section>;
}
