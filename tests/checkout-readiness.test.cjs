'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {liveSalesReady}=require('../payments');
const webhook={STRIPE_WEBHOOK_SECRET:'whsec_fakeExample123'};
const live={...webhook,STRIPE_SECRET_KEY:'rk_live_fakeExample123',PUBLIC_BASE_URL:'https://abyssal.example.com'};
const sandbox={...webhook,STRIPE_SECRET_KEY:'sk_test_fakeExample123'};
const fakePool={query(){}};
test('live Stripe cannot charge without verified delivery configuration',()=>{
 assert.equal(liveSalesReady(fakePool,live),true);
 assert.equal(liveSalesReady(null,live),false);
 assert.equal(liveSalesReady(fakePool,{...live,STRIPE_WEBHOOK_SECRET:''}),false);
 assert.equal(liveSalesReady(fakePool,{...live,STRIPE_WEBHOOK_SECRET:'not-a-webhook-secret'}),false);
 assert.equal(liveSalesReady(fakePool,{...live,PUBLIC_BASE_URL:''}),false);
 assert.equal(liveSalesReady(fakePool,{...live,PUBLIC_BASE_URL:'http://abyssal.example.com'}),false);
});
test('sandbox supports isolated file storage; disabled or unsigned checkout stays closed',()=>{
 assert.equal(liveSalesReady(null,sandbox),true);
 assert.equal(liveSalesReady(null,{...sandbox,STRIPE_CHECKOUT_ENABLED:'false'}),false);
 assert.equal(liveSalesReady(null,{...sandbox,STRIPE_WEBHOOK_SECRET:''}),false);
});
