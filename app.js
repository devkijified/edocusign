"use strict";
/* E-Docu Sign public static version. Data lives in IndexedDB on this device. */
const $app = document.getElementById("app");
const $modal = document.getElementById("modal-root");
const FIELD_TYPES = ["Signature", "Initials", "Date", "Name", "Text"];
const DEFAULT_SIZE = { Signature:[28,9], Initials:[13,7], Date:[20,6], Name:[24,6], Text:[26,6] };
function uid(p){ return (p||"id") + Math.random().toString(36).slice(2,10) + Date.now().toString(36).slice(-4); }
function token(){ let a=new Uint8Array(18); crypto.getRandomValues(a); return Array.from(a,b=>b.toString(16).padStart(2,"0")).join(""); }
function esc(s){ return String(s||"").replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function toast(msg){ const t=document.getElementById("toast"); t.textContent=msg; t.hidden=false; setTimeout(()=>t.hidden=true,2400); }
function todayStr(){ return new Date().toLocaleDateString("en-GB",{day:"2-digit",month:"short",year:"numeric"}); }

/* IndexedDB wrapper */
function dbOpen(){ return new Promise((res,rej)=>{ const r=indexedDB.open("edocusign",1);
  r.onupgradeneeded=()=>{ r.result.createObjectStore("docs",{keyPath:"id"}); };
  r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error); }); }
async function dbAll(){ const db=await dbOpen(); return new Promise((res,rej)=>{ const q=db.transaction("docs").objectStore("docs").getAll(); q.onsuccess=()=>res(q.result||[]); q.onerror=()=>rej(q.error); }); }
async function dbPut(doc){ const db=await dbOpen(); return new Promise((res,rej)=>{ const q=db.transaction("docs","readwrite").objectStore("docs").put(doc); q.onsuccess=()=>res(); q.onerror=()=>rej(q.error); }); }
async function dbGet(id){ const all=await dbAll(); return all.find(d=>d.id===id); }
async function dbDelete(id){ const db=await dbOpen(); return new Promise((res,rej)=>{ const q=db.transaction("docs","readwrite").objectStore("docs").delete(id); q.onsuccess=()=>res(); q.onerror=()=>rej(q.error); }); }
async function findByToken(tok){ const all=await dbAll(); for(const d of all){ const s=d.signers.find(x=>x.token===tok); if(s) return {doc:d, signer:s}; } return null; }
function docStatus(d){ const n=d.signers.filter(s=>s.signedAt).length; if(d.signers.length && n===d.signers.length) return "Completed"; if(n>0) return "Partially signed"; return "Waiting to sign"; }

/* PDF rendering: pdf.js API and worker are both pinned to 3.11.174 in index.html */
async function renderPages(container, pdfData, doc, opts){
  if(!window.pdfjsLib){ container.innerHTML = '<p class="error">The PDF viewer library could not load. Check your connection and reload the page.</p>'; return; }
  const pdf = await pdfjsLib.getDocument({ data: pdfData.slice(0) }).promise;
  container.innerHTML = "";
  for(let p=1; p<=pdf.numPages; p++){
    const page = await pdf.getPage(p);
    const vp = page.getViewport({ scale: 1.4 });
    const wrap = document.createElement("div"); wrap.className="pagewrap"; wrap.dataset.page=p;
    const cv = document.createElement("canvas"); cv.width=vp.width; cv.height=vp.height;
    wrap.appendChild(cv); container.appendChild(wrap);
    await page.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise;
    (doc.fields||[]).filter(f=>f.page===p && (!opts.signerId || f.signerId===opts.signerId)).forEach(f=>{
      const el=document.createElement("div"); el.className="field"+(fieldFilled(f)?" filled":"");
      el.style.left=f.x+"%"; el.style.top=f.y+"%"; el.style.width=f.w+"%"; el.style.height=f.h+"%";
      const signer=doc.signers.find(s=>s.id===f.signerId);
      el.innerHTML = f.image ? '<img alt="signature" src="'+f.image+'">' :
        '<span class="fname">'+esc(signer?signer.name:"Signer")+'</span>'+esc(f.value||f.type);
      el.title = f.type+" for "+(signer?signer.name:"");
      el.addEventListener("pointerdown", ev=>opts.onField(ev, f, wrap, el));
      wrap.appendChild(el);
    });
    if(opts.onPageClick){ wrap.addEventListener("click", ev=>{ if(ev.target===cv) opts.onPageClick(ev, p, wrap); }); }
  }
}
function fieldFilled(f){ return !!(f.image || (f.value && f.value.trim())); }

/* Clipboard with fallback */
async function copyText(text, btn){
  let ok=false;
  try{ await navigator.clipboard.writeText(text); ok=true; }catch(e){
    const ta=document.createElement("textarea"); ta.value=text; document.body.appendChild(ta); ta.select();
    try{ ok=document.execCommand("copy"); }catch(_){ ok=false; } ta.remove();
  }
  if(btn){ const old=btn.textContent; btn.textContent = ok?"Copied":"Copy failed"; setTimeout(()=>btn.textContent=old,1800); }
  toast(ok?"Copied":"Copy was blocked. Long press the link to copy it.");
  return ok;
}

/* ---------------- Admin console ---------------- */
let draft = null; /* {title, fileName, pdfData, signers:[], fields:[]} */
let placeType = "Signature", placeSignerId = null;

async function viewAdmin(){
  $modal.innerHTML=""; draft=null;
  const docs=(await dbAll()).sort((a,b)=>b.createdAt-a.createdAt);
  $app.innerHTML = `
  <h1>Admin console</h1>
  <p class="muted">Create a document, state the signatures you need, and send each signer their own link. That link is all you send out.</p>
  <section class="card"><h2>Documents</h2>
    ${docs.length? "" : '<p class="muted">No documents yet. Create your first one below.</p>'}
    ${docs.map(d=>`<div class="docitem"><div><strong>${esc(d.title)}</strong><br>
      <span class="small muted">${esc(d.fileName)} · ${d.signers.length} signer(s) · ${new Date(d.createdAt).toLocaleString()}</span></div>
      <div class="row"><span class="pill ${docStatus(d)==="Completed"?"done":"wait"}">${docStatus(d)}</span>
      <button class="secondary" data-open="${d.id}">Open</button>
      <button class="secondary" data-dl="${d.id}">Download signed PDF</button>
      <button class="danger" data-del="${d.id}">Delete</button></div></div><hr style="border:0;border-top:1px solid #eef1f4;margin:12px 0">`).join("")}
  </section>
  <section class="card"><h2>Create a signing document</h2>
    <label for="dtitle">Document title</label>
    <input type="text" id="dtitle" placeholder="Example: Services Agreement">
    <label for="dpdf">PDF waiting to be signed</label>
    <input type="file" id="dpdf" accept="application/pdf">
    <h3>Signers</h3>
    <div id="signer-rows"></div>
    <div class="row"><button class="secondary" id="add-signer" type="button">Add signer</button>
    <button id="create-doc" type="button">Create document and place fields</button></div>
    <p class="small muted">Placeholders to try: John Doe and Jane Doe. Add each person who must sign, then place their fields on the PDF pages in the next step.</p>
  </section>
  <section class="card"><h2>Received a signing link?</h2>
    <p class="small muted">Paste a signing code or a full signing link to open it on this device.</p>
    <div class="linkbox"><input type="text" id="open-code" placeholder="Paste code or link"><button class="secondary" id="open-code-btn">Open signing page</button></div>
  </section>`;
  const rows=document.getElementById("signer-rows");
  function addRow(name,email){ const div=document.createElement("div"); div.className="grid signer-row";
    div.innerHTML=`<input type="text" placeholder="Full name, example: John Doe" value="${esc(name||"")}">
                  <input type="email" placeholder="Email, example: john.doe@example.com" value="${esc(email||"")}">`;
    rows.appendChild(div); }
  addRow("John Doe",""); addRow("Jane Doe","");
  document.getElementById("add-signer").onclick=()=>addRow("","");
  document.getElementById("open-code-btn").onclick=()=>{ const v=document.getElementById("open-code").value.trim();
    const tok=(v.split("/sign/")[1]||v).replace(/[^a-zA-Z0-9]/g,""); if(tok) location.hash="#/sign/"+tok; };
  $app.querySelectorAll("[data-del]").forEach(b=>b.onclick=async()=>{ if(confirm("Delete this document?")){ await dbDelete(b.dataset.del); viewAdmin(); }});
  $app.querySelectorAll("[data-open]").forEach(b=>b.onclick=()=>viewDoc(b.dataset.open));
  $app.querySelectorAll("[data-dl]").forEach(b=>b.onclick=async()=>downloadSigned(await dbGet(b.dataset.dl)));
  document.getElementById("create-doc").onclick=async()=>{
    const title=document.getElementById("dtitle").value.trim();
    const file=document.getElementById("dpdf").files[0];
    const signers=[...rows.querySelectorAll(".signer-row")].map((r,i)=>{ const ins=r.querySelectorAll("input");
      return { id:uid("s"), name:ins[0].value.trim(), email:ins[1].value.trim(), token:token(), signedAt:null }; }).filter(s=>s.name);
    if(!title) return toast("Add a document title");
    if(!file) return toast("Choose a PDF file");
    if(!signers.length) return toast("Add at least one signer");
    const buf=await file.arrayBuffer();
    draft={ id:uid("doc"), title, fileName:file.name, pdfData:buf, signers, fields:[], createdAt:Date.now() };
    await dbPut(draft); viewDoc(draft.id, true);
  };
}

/* Document detail: place fields, share links, status */
async function viewDoc(id, placing){
  const doc=await dbGet(id); if(!doc){ $app.innerHTML='<p class="error">Document not found on this device.</p>'; return; }
  if(!placeSignerId && doc.signers[0]) placeSignerId=doc.signers[0].id;
  $app.innerHTML=`
  <p><a href="#/">&larr; Back to console</a></p>
  <h1>${esc(doc.title)}</h1>
  <p><span class="pill ${docStatus(doc)==="Completed"?"done":"wait"}">${docStatus(doc)}</span>
     <span class="small muted"> ${esc(doc.fileName)}</span></p>
  <section class="card"><h2>1. Place the fields</h2>
    <p class="small muted">Pick a signer and a field type, then click on a page where it should go. Drag a placed field to move it. Click a field to remove it while in placing mode.</p>
    <div class="row"><label style="margin:0">Signer</label>
      <select id="p-signer" style="max-width:260px">${doc.signers.map(s=>`<option value="${s.id}" ${s.id===placeSignerId?"selected":""}>${esc(s.name)}</option>`).join("")}</select></div>
    <div class="toolbar" id="p-tools">${FIELD_TYPES.map(t=>`<button data-t="${t}" class="${t===placeType?"active":""}">${t}</button>`).join("")}</div>
    <label class="checkline"><input type="checkbox" id="p-mode" ${placing?"checked":""}> Placing mode on</label>
    <div id="pages"></div>
  </section>
  <section class="card"><h2>2. Signers and their links</h2>
    <p class="small muted">Send each person their own link. It opens a signing page with only their fields on this document.</p>
    ${doc.signers.map(s=>{ const link=location.origin+location.pathname+"#/sign/"+s.token; const fs=doc.fields.filter(f=>f.signerId===s.id);
      return `<div style="margin:14px 0"><strong>${esc(s.name)}</strong> <span class="pill">${s.email?esc(s.email):"Signer"}</span>
      <span class="pill ${s.signedAt?"done":"wait"}">${s.signedAt?"Signed":"Waiting to sign"}</span><br>
      <span class="small muted">Fields: ${fs.length?fs.map(f=>f.type+" (page "+f.page+")").join(", "):"None placed yet"}</span>
      <div class="linkbox" style="margin-top:6px"><input type="text" readonly value="${esc(link)}" aria-label="Signing link for ${esc(s.name)}">
      <button class="secondary" data-copy="${esc(link)}">Copy link</button>
      <a class="btn secondary" href="#/sign/${s.token}">Open their signing page</a></div></div>`; }).join("")}
  </section>
  <section class="card"><h2>3. Finished document</h2>
    <div class="row"><button id="dl2">Download signed PDF</button>
    <span class="small muted">Signatures from signed fields are embedded into the PDF.</span></div>
  </section>`;
  document.getElementById("p-signer").onchange=e=>{ placeSignerId=e.target.value; };
  document.getElementById("p-tools").querySelectorAll("[data-t]").forEach(b=>b.onclick=()=>{ placeType=b.dataset.t;
    document.querySelectorAll("#p-tools button").forEach(x=>x.classList.toggle("active",x===b)); });
  document.getElementById("dl2").onclick=()=>downloadSigned(doc);
  $app.querySelectorAll("[data-copy]").forEach(b=>b.onclick=()=>copyText(b.dataset.copy,b));
  await renderPages(document.getElementById("pages"), doc.pdfData, doc, {
    signerId: null,
    onPageClick: async (ev, page, wrap)=>{
      if(!document.getElementById("p-mode").checked) return;
      const r=wrap.getBoundingClientRect(); const [w,h]=DEFAULT_SIZE[placeType];
      const f={ id:uid("f"), signerId:placeSignerId, type:placeType, page,
        x:Math.max(0,Math.min(95-w, ((ev.clientX-r.left)/r.width)*100 - w/2)),
        y:Math.max(0,Math.min(97-h, ((ev.clientY-r.top)/r.height)*100 - h/2)), w, h, value:"", image:null };
      doc.fields.push(f); await dbPut(doc); viewDoc(doc.id, true);
    },
    onField: async (ev, f, wrap, el)=>{
      if(!document.getElementById("p-mode").checked) return;
      ev.preventDefault();
      if(ev.shiftKey || ev.altKey){ doc.fields=doc.fields.filter(x=>x.id!==f.id); await dbPut(doc); viewDoc(doc.id,true); return; }
      const r=wrap.getBoundingClientRect(), sx=ev.clientX, sy=ev.clientY, ox=f.x, oy=f.y; let moved=false;
      function mv(e){ moved=true; f.x=Math.max(0,Math.min(100-f.w, ox+((e.clientX-sx)/r.width)*100)); f.y=Math.max(0,Math.min(100-f.h, oy+((e.clientY-sy)/r.height)*100)); el.style.left=f.x+"%"; el.style.top=f.y+"%"; }
      function up(){ window.removeEventListener("pointermove",mv); window.removeEventListener("pointerup",up);
        if(moved){ dbPut(doc); } else { if(confirm("Remove this "+f.type+" field?")){ doc.fields=doc.fields.filter(x=>x.id!==f.id); dbPut(doc).then(()=>viewDoc(doc.id,true)); } } }
      window.addEventListener("pointermove",mv); window.addEventListener("pointerup",up);
    }
  });
}

/* ---------------- Signer view ---------------- */
async function viewSign(tok){
  const found=await findByToken(tok);
  if(!found){ $app.innerHTML=`<h1>Signing page</h1><div class="card"><p class="error">This signing link does not match a document on this device.</p>
    <p class="muted">In this public static version, documents are stored in the browser that created them. Open the link in the admin browser, or add a shared backend later for cross device signing.</p>
    <p><a class="btn secondary" href="#/">Go to the console</a></p></div>`; return; }
  const {doc, signer}=found;
  const myFields=doc.fields.filter(f=>f.signerId===signer.id);
  $app.innerHTML=`
  <h1>${esc(doc.title)}</h1>
  <p class="muted">Hello ${esc(signer.name)}, please complete your fields below, then submit.</p>
  ${signer.signedAt?'<p><span class="pill done">You have signed this document</span></p>':""}
  <section class="card"><h2>Your fields</h2>
    ${myFields.length? "" : '<p class="muted">No fields were placed for you on this document yet.</p>'}
    <div class="row">${myFields.map(f=>`<button class="secondary" data-fill="${f.id}">${f.type} · page ${f.page}${fieldFilled(f)?" · done":""}</button>`).join("")}</div>
    <p class="small muted">Tap a field button, or tap the field box on the page, to fill it.</p>
    <div id="pages"></div>
  </section>
  <section class="card"><h2>Finish signing</h2>
    <label class="checkline"><input type="checkbox" id="consent"> <span>I agree to sign this document electronically and understand my signature has the same effect as a handwritten one.</span></label>
    <div class="row" style="margin-top:12px"><button id="submit-sign" ${signer.signedAt?"disabled":""}>Submit my signature</button>
    <button class="secondary" id="dl3">Download signed PDF</button></div>
  </section>`;
  async function refresh(){ const f2=await findByToken(tok); if(f2) return viewSign(tok); }
  $app.querySelectorAll("[data-fill]").forEach(b=>b.onclick=()=>fillField(doc, signer, myFields.find(f=>f.id===b.dataset.fill), refresh));
  document.getElementById("dl3").onclick=()=>downloadSigned(doc);
  document.getElementById("submit-sign").onclick=async()=>{
    if(!myFields.every(fieldFilled)) return toast("Complete every field first");
    if(!document.getElementById("consent").checked) return toast("Tick the consent box first");
    signer.signedAt=new Date().toISOString(); await dbPut(doc); toast("Signed. Thank you."); refresh();
  };
  await renderPages(document.getElementById("pages"), doc.pdfData, doc, {
    signerId: signer.id,
    onField: (ev,f)=>{ ev.preventDefault(); fillField(doc, signer, f, refresh); }
  });
}

function fillField(doc, signer, f, done){
  if(!f) return;
  if(f.type==="Signature" || f.type==="Initials"){ openSignaturePad(img=>{ f.image=img; dbPut(doc).then(done); }); return; }
  if(f.type==="Date"){ f.value=todayStr(); dbPut(doc).then(done); return; }
  if(f.type==="Name"){ f.value=signer.name; dbPut(doc).then(done); return; }
  const v=prompt("Type the text for this field:", f.value||""); if(v!==null){ f.value=v; dbPut(doc).then(done); }
}

/* Signature pad: draw, type, or upload */
function openSignaturePad(cb){
  $modal.innerHTML=`<div class="modal-back"><div class="modal">
    <h2>Create your signature</h2>
    <div class="toolbar" id="sig-tabs"><button data-tab="draw" class="active">Draw</button><button data-tab="type">Type</button><button data-tab="upload">Upload</button></div>
    <div id="tab-draw"><canvas id="pad" width="640" height="220"></canvas>
      <div class="row" style="margin-top:8px"><button class="secondary" id="pad-clear">Clear</button></div></div>
    <div id="tab-type" hidden><label>Your full name</label><input type="text" id="type-name" placeholder="Example: John Doe">
      <div class="typepreview" id="type-preview"></div></div>
    <div id="tab-upload" hidden><label>Photo or scan of your signature (PNG or JPG)</label>
      <input type="file" id="up-file" accept="image/*"><div id="up-preview" style="margin-top:8px"></div></div>
    <div class="row" style="margin-top:16px"><button id="sig-use">Use this signature</button>
    <button class="secondary" id="sig-cancel">Cancel</button></div>
  </div></div>`;
  let tab="draw", uploadImg=null;
  const pad=document.getElementById("pad"), ctx=pad.getContext("2d");
  ctx.lineWidth=2.4; ctx.lineCap="round"; ctx.strokeStyle="#10243e"; let drawing=false,last=null;
  function pos(e){ const r=pad.getBoundingClientRect(); return { x:(e.clientX-r.left)*(pad.width/r.width), y:(e.clientY-r.top)*(pad.height/r.height) }; }
  pad.addEventListener("pointerdown",e=>{ drawing=true; last=pos(e); });
  pad.addEventListener("pointermove",e=>{ if(!drawing) return; const p=pos(e); ctx.beginPath(); ctx.moveTo(last.x,last.y); ctx.lineTo(p.x,p.y); ctx.stroke(); last=p; });
  window.addEventListener("pointerup",()=>drawing=false);
  document.getElementById("pad-clear").onclick=()=>ctx.clearRect(0,0,pad.width,pad.height);
  document.getElementById("type-name").addEventListener("input",e=>document.getElementById("type-preview").textContent=e.target.value);
  document.getElementById("up-file").addEventListener("change",e=>{ const file=e.target.files[0]; if(!file) return;
    const rd=new FileReader(); rd.onload=()=>{ uploadImg=rd.result; document.getElementById("up-preview").innerHTML='<img style="max-width:100%;max-height:160px" src="'+uploadImg+'">'; }; rd.readAsDataURL(file); });
  $modal.querySelectorAll("#sig-tabs button").forEach(b=>b.onclick=()=>{ tab=b.dataset.tab;
    $modal.querySelectorAll("#sig-tabs button").forEach(x=>x.classList.toggle("active",x===b));
    ["draw","type","upload"].forEach(t=>document.getElementById("tab-"+t).hidden = t!==tab); });
  document.getElementById("sig-cancel").onclick=()=>{ $modal.innerHTML=""; };
  document.getElementById("sig-use").onclick=()=>{
    if(tab==="draw"){ cb(pad.toDataURL("image/png")); }
    else if(tab==="type"){ const name=document.getElementById("type-name").value.trim(); if(!name) return toast("Type your name first");
      const c=document.createElement("canvas"); c.width=640; c.height=160; const x=c.getContext("2d");
      x.font="64px 'Segoe Script','Brush Script MT',cursive"; x.fillStyle="#10243e"; x.textAlign="center"; x.fillText(name,320,100); cb(c.toDataURL("image/png")); }
    else { if(!uploadImg) return toast("Choose an image first"); cb(uploadImg); }
    $modal.innerHTML="";
  };
}

/* ---------------- Signed PDF download (pdf-lib) ---------------- */
async function downloadSigned(doc){
  if(!doc) return toast("Document not found");
  if(!window.PDFLib){ toast("The PDF library could not load. Check your connection and reload."); return; }
  try{
    const { PDFDocument, StandardFonts, rgb } = PDFLib;
    const pdf = await PDFDocument.load(doc.pdfData.slice(0));
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const pages = pdf.getPages();
    for(const f of doc.fields){
      const page=pages[f.page-1]; if(!page) continue; if(!fieldFilled(f)) continue;
      const { width, height } = page.getSize();
      const x=f.x/100*width, w=f.w/100*width, h=f.h/100*height, y=height-((f.y+f.h)/100*height);
      if(f.image){ const bytes=await (await fetch(f.image)).arrayBuffer();
        let img; try{ img=await pdf.embedPng(bytes); }catch(e){ img=await pdf.embedJpg(bytes); }
        page.drawImage(img,{ x, y, width:w, height:h });
      } else {
        page.drawText(f.value,{ x:x+2, y:y+h/2-5, size:Math.min(13, h*0.55), font, color:rgb(0.06,0.14,0.24) });
      }
    }
    if(doc.signers.length && doc.signers.every(s=>s.signedAt)){
      const cert=pdf.addPage(); const { width, height }=cert.getSize(); let cy=height-70;
      cert.drawText("Signature Certificate",{ x:50, y:cy, size:20, font }); cy-=34;
      cert.drawText("Document: "+doc.title,{ x:50, y:cy, size:12, font }); cy-=22;
      for(const s of doc.signers){ cert.drawText(s.name+" signed on "+new Date(s.signedAt).toLocaleString(),{ x:50, y:cy, size:12, font }); cy-=20; }
    }
    const out=await pdf.save();
    const a=document.createElement("a"); a.href=URL.createObjectURL(new Blob([out],{type:"application/pdf"}));
    a.download=doc.title.replace(/[^a-z0-9]+/gi,"-")+"-signed.pdf"; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),4000);
  }catch(e){ console.error(e); toast("Could not build the signed PDF"); }
}

/* Router */
function route(){
  const m=location.hash.match(/^#\/sign\/(.+)$/);
  if(m) viewSign(m[1]); else viewAdmin();
}
window.addEventListener("hashchange", route);
route();
