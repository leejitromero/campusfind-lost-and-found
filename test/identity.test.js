import {test} from "node:test";
import assert from "node:assert/strict";
import {fixture,report,ownership,TEST_PASSWORD} from "../scripts/fixtures.js";
import {identityService,RELEASE_WINDOW} from "../src/services/identity.js";
import {createItem,submitClaim,reviewClaim,handover} from "../src/services/items.js";

const approval={status:"approved",verified:true,unique_detail_checked:true,additional_proof_checked:true,competing_claims_checked:true,evidence_type:"prior_photo",decision_note:"Private label matches and earlier ownership photo was checked."};
const demo={password:TEST_PASSWORD,acknowledge_demo:true};
const session="a".repeat(64);
const using=(name,run)=>test(name,async()=>{
  const f=await fixture();let now=Date.now();
  const service=identityService({db:f.db,origin:"http://localhost:3000",allowDemo:true,clock:()=>now});
  try{await run({...f,service,clock:()=>now,advance:n=>now+=n});}finally{await f.db.close();}
});
async function approved(f){
  const item=await createItem(f.db,f.staff,report());
  const c=await submitClaim(f.db,f.member,item.id,ownership());
  await reviewClaim(f.db,f.staff,c.id,approval);
  return c;
}
using("generic description and a checkbox cannot approve ownership",async f=>{
  const item=await createItem(f.db,f.staff,report());const c=await submitClaim(f.db,f.member,item.id,ownership());
  for(const missing of ["unique_detail_checked","additional_proof_checked","competing_claims_checked"])
    await assert.rejects(reviewClaim(f.db,f.staff,c.id,{...approval,[missing]:false}),e=>e.status===400);
  await assert.rejects(reviewClaim(f.db,f.staff,c.id,{...approval,evidence_type:"public_description"}),e=>e.status===400);
  assert.equal((await f.db.get("SELECT status FROM claims WHERE id=?",[c.id])).status,"pending");
});
using("two identical claims remain pending until a human reviews evidence",async f=>{
  const item=await createItem(f.db,f.staff,report());
  const a=await submitClaim(f.db,f.member,item.id,ownership());
  const b=await submitClaim(f.db,f.other,item.id,ownership());
  assert.equal(a.status,"pending");assert.equal(b.status,"pending");
  await reviewClaim(f.db,f.staff,a.id,approval);
  const audit=await f.db.get("SELECT * FROM ownership_reviews WHERE claim_id=?",[a.id]);
  assert.equal(audit.evidence_type,"prior_photo");assert.equal(audit.reviewer_id,f.staff.id);
  assert.equal((await f.db.get("SELECT status FROM claims WHERE id=?",[b.id])).status,"rejected");
});
using("approved ownership without fresh identity cannot be handed over",async f=>{
  const c=await approved(f);
  await assert.rejects(handover(f.db,f.staff,c.id,{confirmed:true}),e=>e.status===409);
  assert.equal((await f.db.get("SELECT status FROM items WHERE id=?",[c.item_id])).status,"reserved");
});
using("demo mode is opt-in, explicitly acknowledged and password protected",async f=>{
  const c=await approved(f);
  const off=identityService({db:f.db,origin:"http://localhost:3000"});
  await assert.rejects(off.demoVerify(f.member,c.id,demo),e=>e.status===403);
  await assert.rejects(f.service.demoVerify(f.member,c.id,{...demo,acknowledge_demo:false}),e=>e.status===400);
  await assert.rejects(f.service.demoVerify(f.member,c.id,{...demo,password:"wrong-password"}),e=>e.status===401);
  assert.equal(await f.db.get("SELECT * FROM release_checks WHERE claim_id=?",[c.id]),undefined);
});
using("staff and unrelated members cannot verify another claimant's pickup",async f=>{
  const c=await approved(f);
  for(const user of [f.staff,f.other]){
    await assert.rejects(f.service.demoVerify(user,c.id,demo),e=>e.status===403);
    await assert.rejects(f.service.releaseOptions(user,session,c.id),e=>e.status===403);
  }
});
using("pending claim cannot obtain a demo or device release check",async f=>{
  const item=await createItem(f.db,f.staff,report());const c=await submitClaim(f.db,f.member,item.id,ownership());
  await assert.rejects(f.service.demoVerify(f.member,c.id,demo),e=>e.status===409);
  await assert.rejects(f.service.releaseOptions(f.member,session,c.id),e=>e.status===409);
});
using("demo cannot be passed off as real verification or used in production handover",async f=>{
  const c=await approved(f);const check=await f.service.demoVerify(f.member,c.id,demo);
  assert.equal(check.method,"demo");
  await assert.rejects(handover(f.db,f.staff,c.id,{confirmed:true,accept_demo:true}),e=>e.status===409);
  await assert.rejects(handover(f.db,f.staff,c.id,{confirmed:true},{allowDemo:true}),e=>e.status===409);
  const returned=await handover(f.db,f.staff,c.id,{confirmed:true,accept_demo:true},{allowDemo:true,clock:f.clock});
  assert.equal(returned.status,"returned");
  const audit=await f.db.get("SELECT * FROM release_checks WHERE claim_id=?",[c.id]);
  assert.equal(audit.method,"demo");assert.equal(audit.consumed_by,f.staff.id);assert.ok(audit.consumed_at);
  await assert.rejects(handover(f.db,f.staff,c.id,{confirmed:true,accept_demo:true},{allowDemo:true}),e=>e.status===409);
});
using("expired verification is rejected and may be refreshed only by claimant",async f=>{
  const c=await approved(f);await f.service.demoVerify(f.member,c.id,demo);
  f.advance(RELEASE_WINDOW+1);
  await assert.rejects(handover(f.db,f.staff,c.id,{confirmed:true,accept_demo:true},{allowDemo:true,clock:f.clock}),e=>e.status===409);
  await f.service.demoVerify(f.member,c.id,demo);
  assert.equal((await handover(f.db,f.staff,c.id,{confirmed:true,accept_demo:true},{allowDemo:true,clock:f.clock})).status,"returned");
});
using("a release check cannot be transplanted to a different claimant",async f=>{
  const c=await approved(f);await f.service.demoVerify(f.member,c.id,demo);
  await f.db.run("UPDATE release_checks SET user_id=? WHERE claim_id=?",[f.other.id,c.id]);
  await assert.rejects(handover(f.db,f.staff,c.id,{confirmed:true,accept_demo:true},{allowDemo:true}),e=>e.status===409);
});
using("deactivated claimant cannot complete an already verified pickup",async f=>{
  const c=await approved(f);await f.service.demoVerify(f.member,c.id,demo);
  await f.db.run("UPDATE users SET active=0 WHERE id=?",[f.member.id]);
  await assert.rejects(handover(f.db,f.staff,c.id,{confirmed:true,accept_demo:true},{allowDemo:true}),e=>e.status===409);
});
using("concurrent handovers consume one verification only once",async f=>{
  const c=await approved(f);await f.service.demoVerify(f.member,c.id,demo);
  const results=await Promise.allSettled([f.staff,f.secondStaff].map(u=>handover(f.db,u,c.id,{confirmed:true,accept_demo:true},{allowDemo:true})));
  assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
  assert.equal(results.filter(r=>r.status==="rejected").length,1);
});
using("registration requires current password and a bounded device label",async f=>{
  await assert.rejects(f.service.registerOptions(f.member,session,{name:"Phone",password:"wrong"}),e=>e.status===401);
  await assert.rejects(f.service.registerOptions(f.member,session,{name:"",password:TEST_PASSWORD}),e=>e.status===400);
  const start=await f.service.registerOptions(f.member,session,{name:"Personal phone",password:TEST_PASSWORD});
  assert.equal(start.options.rp.id,"localhost");
  assert.equal(start.options.authenticatorSelection.userVerification,"required");
  assert.equal(start.options.attestation,"none");
  assert.ok(start.options.challenge);
});
using("registration challenges are session bound, expire and cannot be replayed",async f=>{
  let start=await f.service.registerOptions(f.member,session,{name:"Phone",password:TEST_PASSWORD});
  await assert.rejects(f.service.registerVerify(f.member,"b".repeat(64),{challenge_id:start.challenge_id,response:{}}),e=>e.status===409);
  await assert.rejects(f.service.registerVerify(f.other,session,{challenge_id:start.challenge_id,response:{}}),e=>e.status===409);
  await assert.rejects(f.service.registerVerify(f.member,session,{challenge_id:start.challenge_id,response:{}}),e=>e.status===400);
  await assert.rejects(f.service.registerVerify(f.member,session,{challenge_id:start.challenge_id,response:{}}),e=>e.status===409);
  start=await f.service.registerOptions(f.member,session,{name:"Phone",password:TEST_PASSWORD});
  f.advance(5*60*1000+1);
  await assert.rejects(f.service.registerVerify(f.member,session,{challenge_id:start.challenge_id,response:{}}),e=>e.status===409);
});
using("device status never exposes keys or credential material",async f=>{
  await f.db.run("INSERT INTO identity_credentials(id,user_id,rp_id,public_key,name) VALUES(?,?,?,?,?)",["unit-device",f.member.id,"localhost","private-key-material","My phone"]);
  const status=await f.service.status(f.member);
  assert.equal(status.credentials.length,1);assert.equal(status.credentials[0].name,"My phone");
  assert.ok(!JSON.stringify(status).includes("private-key-material"));
  assert.equal((await f.service.status(f.other)).credentials.length,0);
});
using("device removal requires password, cannot target another user and invalidates unused checks",async f=>{
  const c=await approved(f);
  await f.db.run("INSERT INTO identity_credentials(id,user_id,rp_id,public_key,name) VALUES(?,?,?,?,?)",["unit-device",f.member.id,"localhost","public-key","My phone"]);
  await f.db.run("INSERT INTO release_checks(claim_id,user_id,method,credential_id,verified_at,expires_at) VALUES(?,?,'webauthn',?,?,?)",[c.id,f.member.id,"unit-device",f.clock(),f.clock()+RELEASE_WINDOW]);
  await assert.rejects(f.service.remove(f.other,"unit-device",{password:TEST_PASSWORD}),e=>e.status===404);
  await assert.rejects(f.service.remove(f.member,"unit-device",{password:"wrong"}),e=>e.status===401);
  await f.service.remove(f.member,"unit-device",{password:TEST_PASSWORD});
  assert.equal((await f.service.status(f.member)).credentials.length,0);
  assert.equal(await f.db.get("SELECT * FROM release_checks WHERE claim_id=?",[c.id]),undefined);
});
using("release challenges are claim bound and real verification requires an owned credential",async f=>{
  const c=await approved(f);
  await assert.rejects(f.service.releaseOptions(f.member,session,c.id),e=>e.status===409);
  await f.db.run("INSERT INTO identity_credentials(id,user_id,rp_id,public_key,name) VALUES(?,?,?,?,?)",["unit-device",f.member.id,"localhost","AA==","My phone"]);
  const start=await f.service.releaseOptions(f.member,session,c.id);
  assert.equal(start.options.userVerification,"required");
  assert.equal(start.options.allowCredentials[0].id,"unit-device");
  await assert.rejects(f.service.releaseVerify(f.member,session,c.id+1,{challenge_id:start.challenge_id,response:{id:"unit-device"}}),e=>e.status===409);
  await assert.rejects(f.service.releaseVerify(f.member,session,c.id,{challenge_id:start.challenge_id,response:{id:"unknown-device"}}),e=>e.status===403);
  assert.equal(await f.db.get("SELECT * FROM release_checks WHERE claim_id=?",[c.id]),undefined);
});
