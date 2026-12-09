import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateOrderMargin } from '../dist/operations/order-margin.js';

const base = {
  orderStatus:'COMPLETED',captures:[{amountPaise:59900n,provider:'DEV_MOCK'}],expected:59900n,tax:0n,
  refunds:[],payout:35000n,costs:{pickupPaise:6000n,returnPaise:6000n,gatewayPaise:2000n,otherPaise:2500n}
};
test('computes contribution without counting the commission or delivery twice',()=>{
  const result=calculateOrderMargin(base);
  assert.equal(result.margin,8400n);
  assert.equal(result.provider,'DEV_MOCK');
});
test('subtracts taxes and completed refunds and can show a loss',()=>{
  const result=calculateOrderMargin({...base,tax:2000n,refunds:[{status:'COMPLETED',amountPaise:10000n}]});
  assert.equal(result.refunded,10000n);
  assert.equal(result.margin,-3600n);
});
test('withholds a number on incomplete or unreconciled records',()=>{
  for(const changed of [
    {refunds:[{status:'APPROVED',amountPaise:200n}]},{costs:null},{payout:null},{tax:null},
    {orderStatus:'DELIVERED'},{expected:50000n},{captures:[...base.captures,...base.captures]},
    {refunds:[{status:'COMPLETED',amountPaise:60000n}]}
  ]) assert.equal(calculateOrderMargin({...base,...changed}).margin,null);
});
