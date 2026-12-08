const assert=require('node:assert/strict');
const {chromium}=require(process.env.UI_PLAYWRIGHT_ROOT+'/node_modules/playwright');
const orderId='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const jobId='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
const sessionId='cccccccc-cccc-4ccc-accc-cccccccccccc';
const app='http://127.0.0.1:3000';
const fixturePhoto=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAIAAAUAAYoz3IsAAAAASUVORK5CYII=','base64');

async function stub(page,role){
 await page.route('**/api/v1/**',route=>route.fulfill({status:200,json:{items:[],unreadCount:0}}));
 await page.route('**/api/v1/auth/me',route=>route.fulfill({status:200,json:{id:'dddddddd-dddd-4ddd-addd-dddddddddddd',name:'Test User',phone:'+919999999999',roles:[role],tailorIds:[]}}));
}
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],executablePath:process.env.UI_CHROMIUM_PATH||undefined});
 try{
  const context=await browser.newContext({viewport:{width:390,height:844},geolocation:{latitude:28.685161,longitude:77.125617},permissions:['geolocation']});
  const rider=await context.newPage();
  await stub(rider,'courier');
  let starts=0,stops=0,jobStatus='ASSIGNED';
  const pickupAddress={name:'Fixture Customer',phone:'+919999999999',line1:'Dummy address',city:'Delhi',pincode:'110086'};
  await rider.route('**/api/v1/delivery/me',route=>route.fulfill({status:200,json:{id:'p',displayName:'Test Rider',servicePincode:'110086',vehicleType:'BIKE',status:'APPROVED',available:true}}));
  await rider.route('**/api/v1/delivery/jobs/available',route=>route.fulfill({status:200,json:[]}));
  await rider.route('**/api/v1/delivery/jobs',route=>route.fulfill({status:200,json:[{id:jobId,direction:'INBOUND',status:jobStatus,packageId:'TEST-123',sealId:null,scheduledAt:null,order:{orderNumber:'TEST-001',tailor:{shopName:'Fixture Tailor',address:'Dummy workshop',pincode:'110086'},pickupAddress,returnAddress:pickupAddress,items:[{quantity:1}]}}]}));
  await rider.route(`**/api/v1/courier/jobs/${jobId}/live-location/start`,route=>{
   starts++;assert.deepEqual(route.request().postDataJSON(),{latitude:28.685,longitude:77.126});
   return route.fulfill({status:201,json:{sessionId}});
  });
  await rider.route(`**/api/v1/courier/jobs/${jobId}/live-location/${sessionId}`,route=>{stops++;assert.equal(route.request().method(),'DELETE');return route.fulfill({status:200,json:{shared:false}});});
  await rider.goto(app+'/delivery');
  await rider.getByText('Collect parcel',{exact:true}).waitFor();
  assert.equal(await rider.getByRole('button',{name:'Start sharing location'}).count(),0);
  jobStatus='PICKED_UP';await rider.reload();
  await rider.getByRole('button',{name:'Start sharing location'}).waitFor();
  assert.equal(starts,0);
  await rider.getByRole('button',{name:'Start sharing location'}).click();
  await rider.getByText('Sharing your approximate location with this order’s customer.').waitFor();
  const stop=rider.waitForResponse(res=>res.url().endsWith('/'+sessionId)&&res.request().method()==='DELETE');
  await rider.getByRole('button',{name:'Stop sharing location'}).click();
  await stop;assert.equal(starts,1);assert.equal(stops,1);
  await rider.getByText('Not sharing.',{exact:true}).waitFor();
  console.log('PASS rider: sharing unavailable before pickup, opt-in, client-side rounding, and manual stop');
  await context.close();

  const customer=await browser.newPage({viewport:{width:390,height:844}});
  await stub(customer,'customer');
  let publishing=true,tiles=0;
  await customer.route('https://tile.openstreetmap.org/**',route=>{tiles++;return route.fulfill({status:200,contentType:'image/png',body:fixturePhoto});});
  await customer.route(`**/api/v1/orders/${orderId}`,route=>route.fulfill({status:200,json:{id:orderId,orderNumber:'TEST-001',status:'INBOUND_TRANSIT',paymentStatus:'PAID',createdAt:new Date().toISOString(),serviceType:'ALTERATION',tailor:{shopName:'Fixture Tailor'},items:[],quotes:[],events:[],logistics:[],disputes:[]}}));
  await customer.route(`**/api/v1/orders/${orderId}/live-location`,route=>route.fulfill({status:200,json:{inTransit:true,location:publishing?{latitude:28.685,longitude:77.126,direction:'INBOUND',receivedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+12000).toISOString()}:null}}));
  await customer.goto(app+'/orders/'+orderId);
  const show=customer.getByRole('button',{name:'Show live map'});
  await show.waitFor();assert.equal(tiles,0,'Do not request third-party tiles until a customer opens the map');
  const firstTile=customer.waitForRequest(r=>r.url().startsWith('https://tile.openstreetmap.org/'));
  await show.click();
  await firstTile;
  const map=customer.getByRole('region',{name:'Map showing the rider’s approximate location'});
  await map.locator('.leaflet-interactive').waitFor();
  assert.ok(tiles>0);
  publishing=false;
  await customer.getByText('Rider location is unavailable right now.',{exact:false}).waitFor({timeout:22000});
  assert.equal(await map.count(),0,'Unshared location must remove the map and marker');
  console.log('PASS customer: optional map renders a pin, never loads tiles before opening, and removes the point when sharing stops');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
