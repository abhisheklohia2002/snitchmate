import assert from 'node:assert/strict';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';

const dbUrl = new URL(process.env.DATABASE_URL);
assert.ok(['localhost','127.0.0.1'].includes(dbUrl.hostname),'Run these fixtures only against a disposable local database');
const db = new PrismaClient();
const base = 'http://127.0.0.1:4010/api/v1';
const origin = 'http://localhost:3000';
let checks = 0;
const note = message => { checks++; console.log('PASS ' + checks + ': ' + message); };
async function request(method,path,body,account,expected=method==='POST'?201:200) {
  const res = await fetch(base+path,{
    method,
    headers:{
      ...(body===undefined?{}:{'Content-Type':'application/json'}),
      ...(method==='GET'?{}:{Origin:origin}),
      ...(account?{Cookie:account.cookie}:{})
    },
    body:body===undefined?undefined:JSON.stringify(body)
  });
  const value = await res.json().catch(()=>null);
  assert.equal(res.status,expected,method+' '+path+' expected '+expected+' but got '+res.status+' '+JSON.stringify(value));
  return value;
}
async function account(suffix,name,role='customer') {
  const user=await db.user.create({data:{phone:'+9199800'+suffix,name,roles:{create:{role}}}});
  const token=randomBytes(48).toString('base64url');
  await db.session.create({data:{userId:user.id,tokenHash:createHash('sha256').update(token).digest('hex'),expiresAt:new Date(Date.now()+86400000)}});
  return {id:user.id,cookie:'sm_session='+token,phone:user.phone};
}
function fixturePhoto(owner,purpose) {
  return db.uploadedFile.create({data:{ownerId:owner.id,storageKey:'ci/'+randomUUID()+'.jpg',mimeType:'image/jpeg',sizeBytes:123,purpose,status:'VERIFIED'}});
}
async function handoff(rider,jobId,step,proofId,count=1){
  await request('POST','/courier/jobs/'+jobId+'/otp',{step},rider);
  let code;
  for(let i=0;i<30;i++){
    const log=readFileSync('/tmp/stitchmate-e2e-api.log','utf8');
    const match=[...log.matchAll(/\[DEV ONLY\] HANDOFF_OTP[^\n]*: ([0-9]{6})/g)].at(-1);
    if(match){code=match[1];break;}
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.match(code||'',/^\d{6}$/,'mock OTP was not logged for the latest handoff');
  const data={step,otp:code,itemCount:count,sealId:'SEAL-CI-123',conditionNote:'All garment pieces counted, seal intact, evidence checked',proofFileId:proofId};
  await request('POST','/courier/jobs/'+jobId+'/handoffs',{...data,itemCount:count+1},rider,409);
  const proof=await request('POST','/courier/jobs/'+jobId+'/handoffs',data,rider);
  note(step+' handoff verified with mock OTP and photo fixture');
  return proof;
}
async function run(){
  const stamp=String(Date.now()).slice(-6);
  const admin=await account(stamp+'01','CI Administrator','admin');
  const owner=await account(stamp+'02','CI Tailor');
  const customer=await account(stamp+'03','CI Customer');
  const rider=await account(stamp+'04','CI Delivery Rider');
  const outsider=await account(stamp+'05','CI Outsider');
  const category=await db.serviceCategory.findUniqueOrThrow({where:{code:'HEM'}});
  const tailor=await db.tailor.create({data:{
    ownerId:owner.id,slug:'ci-tailor-'+randomUUID().slice(0,8),shopName:'CI Local Tailor',
    description:'Private automated test workshop',pincode:'110086',address:'CI test street, Delhi',
    status:'APPROVED',verifiedAt:new Date(),zones:{create:{pincode:'110086'}},
    services:{create:{categoryId:category.id,basePricePaise:25000n,minDays:3,maxDays:7}}
  }});
  await db.userRole.create({data:{userId:owner.id,role:'tailor_owner',tailorId:tailor.id}});
  const image=await fixturePhoto(owner,'DESIGN');
  const before=await fixturePhoto(customer,'BEFORE');
  const courierProof=await fixturePhoto(rider,'HANDOFF');
  const qcProof=await fixturePhoto(owner,'QC');
  const address=await db.address.create({data:{
    userId:customer.id,label:'Home',name:'CI Customer',phone:customer.phone,line1:'CI test pickup street',
    city:'Delhi',state:'Delhi',pincode:'110086'
  }});
  const gigBody={
    tailorId:tailor.id,categoryId:category.id,title:'Perfect jeans hemming and alterations',
    description:'Precise tailoring and garment hemming for denim, cotton trousers and casual wear, with hand-finished seams.',
    imageRightsConfirmed:true,imageFileIds:[image.id],
    packages:[
      {tier:'BASIC',title:'Essential hemming',description:'Basic length alteration and secure seam finish',pricePaise:'25000',deliveryDays:7,revisions:1},
      {tier:'STANDARD',title:'Premium tailoring',description:'Length alteration, fitting check and fine finishing',pricePaise:'39000',deliveryDays:5,revisions:2},
      {tier:'PREMIUM',title:'Signature express',description:'Priority alteration with detailed hand finishing',pricePaise:'55000',deliveryDays:3,revisions:3}
    ]
  };
  await request('POST','/gigs',gigBody,customer,403);
  const gig=await request('POST','/gigs',gigBody,owner);
  assert.equal(gig.status,'DRAFT');
  assert.equal((await request('GET','/gigs')).total,0);
  await request('POST','/gigs/'+gig.id+'/publish',{},owner);
  assert.equal((await request('GET','/gigs?pincode=110086')).total,1);
  const detail=await request('GET','/gigs/'+gig.slug);
  assert.equal(detail.packages.length,3);
  note('tailor can create and publish tiered gig; listing respects drafts, ownership and service area');
  const photoAccess=await fetch(base+'/gigs/'+gig.slug+'/images/'+image.id,{redirect:'manual'});
  assert.equal(photoAccess.status,302,'published permitted image should redirect to a presigned URL');
  note('published portfolio photo has a short-lived private bucket URL');
  const beforeRating=await request('GET','/tailors/'+tailor.slug);
  assert.equal(beforeRating.rating,null);
  assert.equal(beforeRating.reviewCount,0);
  const orderData={tailorId:tailor.id,serviceType:'ALTERATION',pickupAddressId:address.id,
    returnAddressId:address.id,gigId:gig.id,gigTier:'BASIC',
    items:[{categoryId:category.id,quantity:1,instructions:'Shorten the trouser legs by three centimetres and retain original hem',fileIds:[before.id]}]};
  await request('POST','/orders',{...orderData,gigTier:'INVALID'},customer,400);
  const order=await request('POST','/orders',orderData,customer);
  const persisted=await db.order.findUniqueOrThrow({where:{id:order.id}});
  assert.equal(persisted.gigTier,'BASIC');
  assert.equal(String(persisted.gigPackagePricePaise),'25000');
  note('gig booking snapshots selected package and enforces validated tier');
  await request('POST','/orders/'+order.id+'/reviews',{score:5},customer,409);
  await request('POST','/orders/'+order.id+'/request-quote',{},customer);
  await request('POST','/tailor/requests/'+order.id+'/accept',{},owner);
  const ratePath='/admin/finance/tailor-rates/'+tailor.id;
  await request('POST',ratePath,{rateBps:2000},customer,403);
  await request('POST',ratePath,{rateBps:10001},admin,400);
  await request('POST',ratePath,{rateBps:2000},admin);
  const issued=await request('POST','/tailor/orders/'+order.id+'/quotes',{lines:[{orderItemId:order.items[0].id,description:'CI denim hem',quantity:1,unitPricePaise:'25000'}],
    logisticsPaise:'14900',taxPaise:'0',discountPaise:'0',validHours:48},owner);
  await request('POST','/orders/'+order.id+'/quotes/'+issued.id+'/accept',{},customer);
  await request('POST',ratePath,{rateBps:500},admin);
  assert.equal((await db.quoteCommission.findUniqueOrThrow({where:{quoteId:issued.id}})).rateBps,2000);
  assert.equal((await request('GET','/admin/finance/tailor-rates',undefined,admin)).tailors.find(t=>t.id===tailor.id).commissionPolicy.rateBps,500);
  assert.equal('commissionSnapshot' in issued,false);
  note('only admin can change per-tailor rates; an accepted quote keeps its snapshot');
  await request('POST','/orders/'+order.id+'/checkout',undefined,customer,400); // idempotency key required
  // Checkout with explicit stable idempotency key; normal business API, no external payment.
  const paymentRes=await fetch(base+'/orders/'+order.id+'/checkout',{method:'POST',headers:{Cookie:customer.cookie,Origin:origin,'Idempotency-Key':'ci-checkout-'+order.id}});
  assert.equal(paymentRes.status,201);
  const checkout=await paymentRes.json();
  assert.equal(checkout.simulated,true);
  await request('POST','/dev/payments/'+order.id+'/confirm',{},customer);
  note('quote acceptance and development-only payment simulation completed');
  const pickup=await request('POST','/orders/'+order.id+'/pickup-slots',{scheduledAt:new Date(Date.now()+3*3600000).toISOString()},customer);
  const partner=await request('POST','/delivery/onboarding',{displayName:'CI Rider',vehicleType:'BIKE',servicePincode:'110086'},rider);
  await request('GET','/delivery/jobs/available',undefined,rider,403);
  await request('POST','/admin/delivery-partners/'+partner.id+'/approve',{},admin);
  await request('POST','/delivery/availability',{available:true},rider);
  const available=await request('GET','/delivery/jobs/available',undefined,rider);
  assert.ok(available.some(j=>j.id===pickup.id),'inbound pickup job should be visible to approved online rider');
  await request('POST','/delivery/jobs/'+pickup.id+'/accept',{},outsider,403);
  await request('POST','/delivery/jobs/'+pickup.id+'/accept',{},rider);
  await request('POST','/delivery/jobs/'+pickup.id+'/accept',{},rider,409);
  note('admin verifies rider; only approved available rider can atomically accept delivery job');
  const trackingPath='/orders/'+order.id+'/live-location';
  const riderTracking='/courier/jobs/'+pickup.id+'/live-location';
  const fakePoint={latitude:28.685161,longitude:77.125617};
  await request('GET',trackingPath,undefined,undefined,401);
  await request('GET',trackingPath,undefined,outsider,404);
  await request('POST',riderTracking+'/start',fakePoint,rider,409);
  assert.deepEqual(await request('GET',trackingPath,undefined,customer),{inTransit:false,location:null});
  await handoff(rider,pickup.id,'SENDER_PICKUP',courierProof.id);
  assert.deepEqual(await request('GET',trackingPath,undefined,customer),{inTransit:true,location:null});
  await request('POST',riderTracking+'/start',fakePoint,admin,403);
  await request('POST',riderTracking+'/start',fakePoint,outsider,403);
  await request('POST',riderTracking+'/start',{latitude:101,longitude:0},rider,400);
  const first=await request('POST',riderTracking+'/start',fakePoint,rider);
  const shown=await request('GET',trackingPath,undefined,customer);
  assert.equal(shown.location.latitude,28.685);
  assert.equal(shown.location.longitude,77.126);
  assert.equal(shown.location.direction,'INBOUND');
  assert.ok(!JSON.stringify(shown).includes(first.sessionId));
  assert.equal((await fetch(base+trackingPath,{headers:{Cookie:customer.cookie}})).headers.get('cache-control'),'private, no-store');
  const hiddenFromOrder=await request('GET','/orders/'+order.id,undefined,customer);
  assert.ok(!JSON.stringify(hiddenFromOrder).includes(first.sessionId));
  note('customer-only, non-cacheable, approximate location is opt-in and requires verified pickup');
  const newer=await request('POST',riderTracking+'/start',fakePoint,rider);
  await request('DELETE',riderTracking+'/'+first.sessionId,undefined,rider);
  assert.ok((await request('GET',trackingPath,undefined,customer)).location);
  await request('POST',riderTracking,{...fakePoint,sessionId:first.sessionId},rider,409);
  await db.logisticsLiveLocation.update({where:{jobId:pickup.id},data:{receivedAt:new Date(Date.now()-9000)}});
  await request('POST',riderTracking,{latitude:28.6999,longitude:77.12,sessionId:newer.sessionId},rider);
  assert.equal((await request('GET',trackingPath,undefined,customer)).location.latitude,28.7);
  await db.logisticsLiveLocation.update({where:{jobId:pickup.id},data:{expiresAt:new Date(Date.now()-1000)}});
  assert.deepEqual(await request('GET',trackingPath,undefined,customer),{inTransit:true,location:null});
  await request('POST',riderTracking,{...fakePoint,sessionId:newer.sessionId},rider,409);
  const finalSession=await request('POST',riderTracking+'/start',fakePoint,rider);
  await request('DELETE',riderTracking+'/'+finalSession.sessionId,undefined,rider);
  assert.deepEqual(await request('GET',trackingPath,undefined,customer),{inTransit:true,location:null});
  const beforeDrop=await request('POST',riderTracking+'/start',fakePoint,rider);
  note('moving pin updates in place; stale sessions, stopped sessions and expired points are not shown');
  await handoff(rider,pickup.id,'RECIPIENT_DROPOFF',courierProof.id);
  assert.deepEqual(await request('GET',trackingPath,undefined,customer),{inTransit:false,location:null});
  assert.equal(await db.logisticsLiveLocation.count({where:{jobId:pickup.id}}),0);
  await request('POST',riderTracking,{...fakePoint,sessionId:beforeDrop.sessionId},rider,409);
  note('verified drop-off clears live location and prevents further sharing for that leg');
  assert.equal((await request('GET','/orders/'+order.id,undefined,customer)).status,'MATERIAL_RECEIVED');
  await request('POST','/tailor/orders/'+order.id+'/receipt',{accepted:true,note:'All fabric received intact'},owner);
  await request('POST','/tailor/orders/'+order.id+'/progress',{itemId:order.items[0].id,status:'READY_FOR_QC',note:'Alterations complete',fileId:qcProof.id},owner);
  await request('POST','/tailor/orders/'+order.id+'/ready-for-qc',{},owner);
  await request('POST','/admin/orders/'+order.id+'/approve-qc',{},admin);
  note('tailor confirms material, completes production, and admin approves QC');
  const availableOut=await request('GET','/delivery/jobs/available',undefined,rider);
  const outbound=availableOut.find(j=>j.direction==='OUTBOUND');
  assert.ok(outbound,'QC should generate return delivery job');
  await request('POST','/delivery/jobs/'+outbound.id+'/accept',{},rider);
  await handoff(rider,outbound.id,'SENDER_PICKUP',courierProof.id);
  await request('POST','/courier/jobs/'+outbound.id+'/live-location/start',fakePoint,rider);
  assert.equal((await request('GET',trackingPath,undefined,customer)).location.direction,'OUTBOUND');
  await handoff(rider,outbound.id,'RECIPIENT_DROPOFF',courierProof.id);
  assert.equal(await db.logisticsLiveLocation.count({where:{jobId:outbound.id}}),0);
  note('return leg uses a separate, opt-in location session and clears after delivery');
  await request('POST','/orders/'+order.id+'/confirm-delivery',{},customer);
  const reviewPath='/orders/'+order.id+'/reviews';
  await request('POST',reviewPath,{score:5},owner,403);
  await request('POST',reviewPath,{score:6},customer,400);
  const responses=await Promise.all([1,2].map(()=>fetch(base+reviewPath,{
   method:'POST',headers:{'Content-Type':'application/json',Origin:origin,Cookie:customer.cookie},
   body:JSON.stringify({score:5,text:'Great tailoring and pickup service'})
  })));
  assert.deepEqual(responses.map(r=>r.status).sort(),[201,409]);
  const profile=await request('GET','/tailors/'+tailor.slug);
  assert.equal(profile.rating,5);
  assert.equal(profile.reviewCount,1);
  assert.equal('reviews' in profile,false);
  assert.ok(!JSON.stringify(profile).includes(customer.id));
  note('verified order review is limited to its customer, de-duplicated and aggregated on the public tailor profile');
  const finalGig=await request('GET','/gigs/'+gig.slug);
  assert.equal(finalGig.rating,5);
  assert.equal(finalGig.reviewCount,1);
  note('finished garment delivered to customer; customer confirmation and gig review recorded');
  const finalOrder=await db.order.findUniqueOrThrow({where:{id:order.id},include:{logistics:{include:{handoffs:true}}}});
  assert.equal(finalOrder.status,'COMPLETED');
  assert.equal(finalOrder.logistics.length,2);
  assert.equal(finalOrder.logistics.every(j=>j.handoffs.length===2),true);
  note('both physical delivery legs have exactly two authenticated custody handoffs');
  const financePath='/admin/finance/orders/'+order.id;
  const preparePath='/admin/payouts/'+order.id+'/prepare';
  await request('GET',financePath,undefined,customer,403);
  await request('POST',preparePath,{},admin,409);
  await db.orderStatusEvent.updateMany({where:{orderId:order.id,to:'DELIVERED'},data:{createdAt:new Date(Date.now()-8*86400000)}});
  const payout=await request('POST',preparePath,{},admin);
  assert.equal(payout.commissionPaise,'5000');
  assert.equal(payout.netPaise,'20000');
  assert.equal((await request('POST',preparePath,{},admin)).id,payout.id);
  assert.equal((await request('GET',financePath,undefined,admin)).margin,null);
  const costs={pickupPaise:'6000',returnPaise:'6000',gatewayPaise:'1000',otherPaise:'0'};
  await request('POST',financePath+'/costs',{...costs,revision:0},customer,403);
  await request('POST',financePath+'/costs',{...costs,pickupPaise:'-1',revision:0},admin,400);
  await request('POST',financePath+'/costs',{...costs,revision:0},admin);
  await request('POST',financePath+'/costs',{...costs,revision:0},admin,409);
  assert.equal((await request('GET','/admin/finance/orders/'+finalOrder.orderNumber,undefined,admin)).margin,'6900');
  await request('POST',financePath+'/costs',{...costs,otherPaise:'100',revision:1},admin);
  assert.equal((await request('GET',financePath,undefined,admin)).margin,'6800');
  assert.equal(await db.auditLog.count({where:{resourceId:order.id,action:'ORDER_OPERATING_COSTS_RECORDED'}}),2);
  await request('POST',ratePath,{rateBps:null},admin);
  assert.equal(await db.tailorCommission.count({where:{tailorId:tailor.id}}),0);
  note('completed order uses the original commission, with administrator-only cost edits and audit history');
  console.log('E2E PASS: '+checks+' real PostgreSQL + Nest HTTP assertions, mock OTP and mock payment, fixture media metadata');
}
try{await run();}finally{await db.$disconnect();}