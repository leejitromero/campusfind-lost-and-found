import {esc, heading, field} from "./ui.js";

export const identityReady = (claim) => Boolean(claim.identity_method && !claim.identity_consumed_at && claim.identity_expires_at > Date.now());
export function identityNotice(c) {
  if (c.status === "returned" && c.identity_method) return `<p class="identity-state ${c.identity_method === "demo" ? "demo-state" : ""}">${c.identity_method === "demo" ? "Demo simulation recorded — no fingerprint was scanned." : "Device verification recorded at pickup."}</p>`;
  if (c.status !== "approved") return "";
  return `<div class="identity-state ${c.identity_method === "demo" ? "demo-state" : ""}"><b>${identityReady(c) ? (c.identity_method === "demo" ? "DEMO ONLY: simulated pickup check" : "Device verified for pickup") : "Pickup identity check needed"}</b><p>${identityReady(c) ? "Valid for 10 minutes from verification; staff must still check ID and physically hand over the item." : "The claimant must verify their registered device in My claims before staff can complete handover."}</p></div>`;
}
export const evidenceChecklist = `<div class="subhead"><h3>Before approving</h3><p>Color, capacity and the public description are not proof of ownership. If evidence is inconclusive, close this form and keep the claim pending.</p></div><label>Supporting evidence type<select name="evidence_type"><option value="prior_photo">Earlier photo of the item</option><option value="receipt">Receipt with identifying details</option><option value="serial_number">Serial number / identifying record</option><option value="other_evidence">Other independently checked evidence</option></select></label><label class="check-label"><input type="checkbox" name="unique_detail_checked">A private identifying detail matches the actual item.</label><label class="check-label"><input type="checkbox" name="additional_proof_checked">I checked supporting evidence beyond the public description.</label><label class="check-label"><input type="checkbox" name="competing_claims_checked">I compared the other pending claims for this item.</label>`;

export function identityUI({api,send,getUser,showDialog,closeDialog,navigate,notify,requireLogin,errorBox,button}) {
  const client = () => {
    if (!window.isSecureContext || !window.PublicKeyCredential || !window.SimpleWebAuthnBrowser) throw Error("Device verification needs a supported browser on HTTPS or http://localhost. Use Edge or Chrome with a passkey-capable device.");
    return window.SimpleWebAuthnBrowser;
  };
  async function view() {
    if (!getUser()) return requireLogin("Protect your pickup with a device check.");
    const status=await api("/api/identity");
    return heading("Your device. Your pickup.","Register a passkey once, then verify it when an approved item is ready for collection.")+
      `<div class="identity-intro"><div class="identity-symbol" aria-hidden="true">◎</div><div><h2>Fingerprint / device verification</h2><p>Your device may use a fingerprint, face or PIN. CampusFind receives a signed device confirmation, never your fingerprint image.</p><p>This confirms access to your account's registered device; ownership is checked separately by staff.</p></div></div>`+
      (status.demo_enabled ? `<div class="identity-state demo-state"><b>Local presentation demo is enabled</b><p>The separate demo button simulates the pickup step after a password check. It never scans or matches fingerprints and is disabled in production.</p></div>` : "")+
      `<div class="form-layout"><form class="panel" data-form="identity-register"><h2>Register a device</h2><p>Use a personal device or security key. On a shared presentation computer, prefer your phone's passkey.</p>${field("Device name","name","text","",'required minlength="3" maxlength="60" placeholder="e.g. My phone"')}${field("Current account password","password","password","",'required autocomplete="current-password" maxlength="128"')}<label class="check-label"><input name="consent" type="checkbox" required>I understand this registers a device credential and does not prove item ownership.</label>${errorBox}<button class="button" type="submit">Register fingerprint / passkey</button><p class="muted">Approve the Windows Hello, phone or security-key prompt. Local and live sites require separate registration.</p></form><section class="panel"><h2>Registered devices</h2>${status.credentials.length ? status.credentials.map(c=>`<div class="identity-device"><div><b>${esc(c.name)}</b><small>Added ${esc(c.created_at.slice(0,10))}</small></div>${button("Remove","remove-device","secondary",c.id)}</div>`).join("") : '<p>No device registered yet.</p>'}<ol><li>Register your device here.</li><li>Wait for staff to approve your claim.</li><li>Open My claims and choose Verify pickup.</li><li>Verify near collection time; staff then confirms handover.</li></ol></section></div>`;
  }
  async function pickup(id) {
    const [{data},status]=await Promise.all([api("/api/claims"),api("/api/identity")]);
    const c=data.find(c=>c.id===Number(id)&&c.claimant_id===getUser()?.id);
    if(!c || c.status!=="approved") throw Error("Only your own approved claim can be verified for pickup.");
    showDialog("Verify your pickup",`<p class="dialog-description">${esc(c.item_title)} · Claim #${c.id}</p><div class="identity-intro"><div class="identity-symbol" aria-hidden="true">◎</div><p>Use the device registered to your account. Your device controls whether you use a fingerprint, face or PIN.</p></div><p>Staff already reviewed ownership. This check is valid for 10 minutes and does not release the item automatically.</p><div class="form-actions">${status.credentials.length ? button("Verify with fingerprint / passkey","verify-device","",id) : button("Register my device","identity-page","")}</div><div id="identity-error" class="error" role="alert" hidden></div>${status.demo_enabled ? `<div class="identity-state demo-state"><b>Presentation simulation</b><p>No scanner? Demonstrate the step using your password; the result will be marked DEMO ONLY.</p>${button("Use demo simulation","demo-identity","secondary",id)}</div>` : ""}`,"PICKUP IDENTITY CHECK");
  }
  async function action(action,id,target) {
    if(action==="identity-page"){closeDialog();await navigate("identity");return true;}
    if(action==="pickup-identity"){await pickup(id);return true;}
    if(action==="remove-device") {
      showDialog("Remove registered device",`<p>Removing this device also invalidates its unused pickup checks.</p><form data-form="identity-remove" data-id="${esc(id)}">${field("Current account password","password","password","",'required autocomplete="current-password"')}${errorBox}<button class="button danger" type="submit">Remove device</button></form>`);return true;
    }
    if(action==="demo-identity"){
      showDialog("Demo pickup simulation",`<div class="identity-state demo-state"><b>DEMO ONLY — no fingerprint is captured or matched.</b><p>This is a classroom simulation using your current account password.</p></div><form data-form="identity-demo" data-id="${esc(id)}">${field("Current account password","password","password","",'required autocomplete="current-password"')}<label class="check-label"><input type="checkbox" name="acknowledge_demo" required>I understand this is a simulation, not biometric verification.</label>${errorBox}<button class="button" type="submit">Simulate pickup check</button></form>`);return true;
    }
    if(action!=="verify-device")return false;
    target.disabled=true;
    const error=document.querySelector("#identity-error");
    try{
      const webauthn=client();
      const start=await send(`/api/claims/${id}/identity/options`,"POST",{});
      const response=await webauthn.startAuthentication({optionsJSON:start.options});
      await send(`/api/claims/${id}/identity/verify`,"POST",{challenge_id:start.challenge_id,response});
      closeDialog();notify("Device verified. Ask staff to complete handover within 10 minutes.");await navigate("claims");
    }catch(e){if(error){error.textContent=friendly(e);error.hidden=false;}else throw e;}
    finally{target.disabled=false;}
    return true;
  }
  async function submit(kind,data,form){
    if(!kind.startsWith("identity-"))return false;
    if(kind==="identity-register"){
      const webauthn=client();
      const start=await send("/api/identity/register/options","POST",{name:data.name,password:data.password});
      form.elements.password.value="";
      const response=await webauthn.startRegistration({optionsJSON:start.options});
      await send("/api/identity/register/verify","POST",{challenge_id:start.challenge_id,response});
      notify("Device registered. Verify each approved pickup from My claims.");
    }else if(kind==="identity-remove"){
      await send("/api/identity/devices/"+encodeURIComponent(form.dataset.id),"DELETE",{password:data.password});
      closeDialog();notify("Device removed.");
    }else if(kind==="identity-demo"){
      await send(`/api/claims/${form.dataset.id}/identity/demo`,"POST",{password:data.password,acknowledge_demo:form.elements.acknowledge_demo.checked});
      closeDialog();notify("DEMO ONLY: simulation recorded; no fingerprint scanned.");await navigate("claims");return true;
    }
    await navigate("identity");return true;
  }
  return {view,action,submit};
}
export function friendly(error){
  return ["NotAllowedError","AbortError"].includes(error.name) ? "Device prompt cancelled or timed out. No verification was recorded; try again when ready." : error.message;
}
