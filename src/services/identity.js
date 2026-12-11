import { randomBytes } from "node:crypto";
import {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import { checkPassword, tokenHash } from "./auth.js";
import { fail, text } from "../utils/validation.js";

export const RELEASE_WINDOW = 10 * 60 * 1000;
const CHALLENGE_WINDOW = 5 * 60 * 1000;

// A passkey verifies the claimant's account/device, never ownership of an object.
// Fingerprints and PINs remain inside the authenticator, not in this database.
export function identityService({ db, origin, allowDemo = false, clock = Date.now }) {
  const rpID = new URL(origin).hostname;
  const credentials = (user) => db.all(
    "SELECT * FROM identity_credentials WHERE user_id=? AND rp_id=?", [user.id, rpID],
  );
  async function passwordCheck(user, password) {
    const row = await db.get("SELECT password_hash,active FROM users WHERE id=?", [user.id]);
    fail(!row?.active || !await checkPassword(password, row.password_hash), 401,
      "Enter your current account password to continue.");
  }
  async function ownApprovedClaim(tx, user, claimId) {
    const c = await tx.get("SELECT c.*,i.status item_status FROM claims c JOIN items i ON i.id=c.item_id WHERE c.id=?", [claimId]);
    fail(!c, 404, "Claim not found.");
    fail(c.claimant_id !== user.id, 403, "Only the claimant may verify this pickup.");
    fail(c.status !== "approved" || c.item_status !== "reserved", 409,
      "Staff must approve ownership before pickup verification.");
    return c;
  }
  async function saveChallenge(user, session, purpose, challenge, claimId = null) {
    const id = randomBytes(24).toString("hex");
    await db.transaction(async (tx) => {
      await tx.run("DELETE FROM identity_challenges WHERE expires_at<? OR (user_id=? AND session_hash=? AND purpose=?)", [clock(), user.id, tokenHash(session), purpose]);
      await tx.run("INSERT INTO identity_challenges(id,user_id,session_hash,purpose,claim_id,challenge,expires_at) VALUES(?,?,?,?,?,?,?)", [id,user.id,tokenHash(session),purpose,claimId,challenge,clock()+CHALLENGE_WINDOW]);
    });
    return id;
  }
  async function consumeChallenge(user, session, purpose, id, claimId = null) {
    fail(typeof id !== "string" || !/^[a-f0-9]{48}$/.test(id), 400, "Invalid verification challenge.");
    return db.transaction(async (tx) => {
      const c = await tx.get("SELECT * FROM identity_challenges WHERE id=?", [id]);
      fail(!c || c.user_id !== user.id || c.session_hash !== tokenHash(session) || c.purpose !== purpose || c.claim_id !== claimId || c.expires_at <= clock(), 409,
        "Verification expired or belongs to another session. Start again.");
      await tx.run("DELETE FROM identity_challenges WHERE id=?", [id]);
      return c;
    });
  }
  async function recordCheck(tx, user, claimId, method, credentialId = null) {
    fail(!(await tx.get("SELECT active FROM users WHERE id=?",[user.id]))?.active,403,"This claimant account is inactive.");
    await ownApprovedClaim(tx,user,claimId);
    const now = clock();
    await tx.run("INSERT INTO release_checks(claim_id,user_id,method,credential_id,verified_at,expires_at) VALUES(?,?,?,?,?,?) ON CONFLICT(claim_id) DO UPDATE SET user_id=excluded.user_id,method=excluded.method,credential_id=excluded.credential_id,verified_at=excluded.verified_at,expires_at=excluded.expires_at,consumed_at=NULL,consumed_by=NULL", [claimId,user.id,method,credentialId,now,now+RELEASE_WINDOW]);
    return { method, verified_at: now, expires_at: now+RELEASE_WINDOW };
  }
  return {
    allowDemo,
    async status(user) {
      return { demo_enabled: allowDemo, credentials: (await credentials(user)).map(({id,name,created_at}) => ({id,name,created_at})), release_window_minutes: 10 };
    },
    async registerOptions(user, session, data) {
      await passwordCheck(user,data.password);
      const name = text(data.name,"Device name",3,60);
      const existing = await credentials(user);
      fail(existing.length >= 5,409,"You may register up to five devices. Remove an unused device first.");
      const options = await generateRegistrationOptions({
        rpName:"CampusFind",rpID,userName:user.email,userDisplayName:user.name,
        userID: new Uint8Array(Buffer.from(`campusfind:${user.id}`)),
        attestationType:"none",timeout:60000,supportedAlgorithmIDs:[-7,-257],
        excludeCredentials:existing.map(c=>({id:c.id,transports:JSON.parse(c.transports)})),
        authenticatorSelection:{residentKey:"preferred",userVerification:"required"},
      });
      // Store the chosen display name server-side with the challenge, not client authority.
      const id = await saveChallenge(user,session,"register",JSON.stringify({challenge:options.challenge,name}));
      return { challenge_id:id,options };
    },
    async registerVerify(user, session, data) {
      const saved = await consumeChallenge(user,session,"register",data.challenge_id);
      const {challenge,name} = JSON.parse(saved.challenge);
      let verification;
      try {
        verification = await verifyRegistrationResponse({response:data.response,expectedChallenge:challenge,expectedOrigin:origin,expectedRPID:rpID,requireUserVerification:true});
      } catch { fail(true,400,"Device registration could not be verified. Start again and approve the device prompt."); }
      fail(!verification.verified || !verification.registrationInfo,400,"Device registration failed.");
      const c = verification.registrationInfo.credential;
      await db.transaction(async tx=>{
        fail((await tx.get("SELECT COUNT(*) n FROM identity_credentials WHERE user_id=? AND rp_id=?",[user.id,rpID])).n>=5,409,"Device limit reached.");
        await tx.run("INSERT INTO identity_credentials(id,user_id,rp_id,public_key,counter,transports,name) VALUES(?,?,?,?,?,?,?)",[c.id,user.id,rpID,Buffer.from(c.publicKey).toString("base64"),c.counter,JSON.stringify(c.transports || []),name]);
      });
      return {registered:true,name};
    },
    async releaseOptions(user, session, claimId) {
      await ownApprovedClaim(db,user,claimId);
      const rows = await credentials(user);
      fail(!rows.length,409,"Register your device in Identity check first.");
      const options = await generateAuthenticationOptions({rpID,timeout:60000,userVerification:"required",allowCredentials:rows.map(c=>({id:c.id,transports:JSON.parse(c.transports)}))});
      return {challenge_id:await saveChallenge(user,session,"release",options.challenge,claimId),options};
    },
    async releaseVerify(user, session, claimId, data) {
      const saved = await consumeChallenge(user,session,"release",data.challenge_id,claimId);
      fail(typeof data.response?.id !== "string" || !data.response.id || data.response.id.length > 1500,400,"Invalid device response.");
      const row = await db.get("SELECT * FROM identity_credentials WHERE id=? AND user_id=? AND rp_id=?",[data.response?.id || "",user.id,rpID]);
      fail(!row,403,"Use a device registered to your own account.");
      let verification;
      try {
        verification = await verifyAuthenticationResponse({response:data.response,expectedChallenge:saved.challenge,expectedOrigin:origin,expectedRPID:rpID,requireUserVerification:true,credential:{id:row.id,publicKey:new Uint8Array(Buffer.from(row.public_key,"base64")),counter:row.counter,transports:JSON.parse(row.transports)}});
      } catch { fail(true,400,"Device verification failed. Try again using your registered passkey."); }
      fail(!verification.verified,400,"Device verification failed.");
      return db.transaction(async tx=>{
        const changed=await tx.run("UPDATE identity_credentials SET counter=? WHERE id=? AND user_id=? AND counter=?",[verification.authenticationInfo.newCounter,row.id,user.id,row.counter]);
        fail(changed.changes!==1,409,"Device changed during verification. Start again.");
        return recordCheck(tx,user,claimId,"webauthn",row.id);
      });
    },
    async demoVerify(user, claimId, data) {
      fail(!allowDemo,403,"Demo verification is disabled on this server.");
      fail(data.acknowledge_demo!==true,400,"Confirm this is a simulation, not a fingerprint scan.");
      await passwordCheck(user,data.password);
      return db.transaction(tx=>recordCheck(tx,user,claimId,"demo"));
    },
    async remove(user, credentialId, data) {
      await passwordCheck(user,data.password);
      await db.transaction(async tx=>{
        const row=await tx.get("SELECT id FROM identity_credentials WHERE id=? AND user_id=? AND rp_id=?",[credentialId,user.id,rpID]);
        fail(!row,404,"Registered device not found.");
        await tx.run("DELETE FROM identity_credentials WHERE id=?",[row.id]);
        await tx.run("DELETE FROM release_checks WHERE credential_id=? AND consumed_at IS NULL",[row.id]);
        await tx.run("DELETE FROM identity_challenges WHERE user_id=?",[user.id]);
      });
      return {removed:true};
    },
  };
}
