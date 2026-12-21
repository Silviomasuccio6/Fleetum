import {captureOperationContext,publishOperationFeedback} from "../../../application/stores/operation-feedback";
import {SigningPdfReader} from "../../components/contracts/signing-pdf-reader";
import {useEffect,useRef,useState} from "react";
import {publicSigningRequest,type SigningView} from "../../../application/usecases/contract-signing-usecases";
import {normalizeSigningCode,pendingOtpUntil,signingBlocker} from "./signing-otp";
import "./contract-signing-page.css";
const date=(value:string)=>new Date(value).toLocaleString("it-IT");
const download=(url:string,name:string)=>{const link=document.createElement("a");link.href=url;link.download=name;link.click();};
// Key this viewer by document version. The original must disappear as soon as
// confirmation succeeds, including when a later resolve reconciles a lost reply.
function SigningDocument({view,token,onReady}:{view:SigningView;token:string;onReady:()=>void}){
 const signed=view.status==="SIGNED";
 const expected=signed?view.signedDocumentSha256:view.documentSha256;
 const [document,setDocument]=useState<{url:string;bytes:Uint8Array}|null>(null);
 const [failure,setFailure]=useState("");
 const [attempt,setAttempt]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  let url="";
  void(async()=>{
   try{
    if(!expected)throw new Error("Impronta del PDF non disponibile. Contatta il noleggiatore.");
    const response=await publicSigningRequest("document",token,signed?{signed:true}:{},controller.signal);
    const blob=await response.blob();
    const bytes=new Uint8Array(await blob.arrayBuffer());
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
    if(hash!==expected)throw new Error("Il documento non supera la verifica di integrità. Contatta il noleggiatore.");
    if(controller.signal.aborted)return;
    url=URL.createObjectURL(blob);
    setDocument({url,bytes});
   }catch(e){if(!controller.signal.aborted)setFailure((e as Error).message);}
  })();
  return()=>{controller.abort();if(url)URL.revokeObjectURL(url);};
 },[token,signed,expected,attempt]);
 return <section className="signing-document" aria-label={signed?"Contratto firmato":"Documento da sottoscrivere"}>
  <div className="signing-document-head">
   <div><h2>{view.documentTitle??"Contratto"}</h2><p>Versione {view.version} · {signed?"PDF firmato":"PDF conservato"}</p></div>
   {document&&<button type="button" onClick={()=>download(document.url,(signed?"Contratto_firmato_":"Contratto_")+view.bookingCode+".pdf")}>
    {signed?"Scarica PDF firmato":"Scarica PDF"}
   </button>}
  </div>
  {document?<><SigningPdfReader bytes={document.bytes} onReady={onReady}/>
   <a href={document.url} target="_blank" rel="noreferrer">Apri il PDF in una nuova scheda</a></>
   :failure?<div className="signing-alert" role="alert">{failure} <button type="button" onClick={()=>{setFailure("");setAttempt(n=>n+1);}}>Riprova a caricare il PDF</button></div>
   :<div className="signing-placeholder" role="status">{signed?"Caricamento della copia firmata…":"Verifica e caricamento del documento…"}</div>}
 </section>;
}
export function ContractSigningPage(){
 const token=useRef(new URLSearchParams(window.location.hash.slice(1)).get("token")??"");
 const[view,setView]=useState<SigningView|null>(null),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[code,setCode]=useState(""),[consent,setConsent]=useState(false),[notice,setNotice]=useState("");
 const[now,setNow]=useState(Date.now());
 const refreshDelivery=useRef<(() => void) | null>(null);
 const blocker=signingBlocker(view,ready,code,consent,now);
 const otpUntil=pendingOtpUntil(view);
 useEffect(()=>{
  if(view?.status!=="PENDING")return;
  const tick=()=>setNow(Date.now());
  tick();
  const timer=window.setInterval(tick,1000);
  window.addEventListener("pageshow",tick);
  document.addEventListener("visibilitychange",tick);
  return()=>{
   window.clearInterval(timer);
   window.removeEventListener("pageshow",tick);
   document.removeEventListener("visibilitychange",tick);
  };
 },[view?.status]);
 const confirmation=useRef(crypto.randomUUID()),mounted=useRef(false),pending=useRef(false),epoch=useRef(0);
 useEffect(()=>{mounted.current=true;const generation=++epoch.current,controller=new AbortController();const meta=document.createElement("meta");meta.name="referrer";meta.content="no-referrer";document.head.append(meta);const robots=document.createElement("meta");robots.name="robots";robots.content="noindex, nofollow";document.head.append(robots);document.title="Firma contratto · Fleetum";
  // Keep the capability out of subsequent navigation and browser history entries.
  if(token.current)window.history.replaceState(null,"",window.location.pathname+window.location.search);
  void(async()=>{try{
   if(!/^[A-Za-z0-9_-]{43}$/.test(token.current))throw new Error("Apri il collegamento ricevuto dal noleggiatore per leggere il tuo contratto.");
   const summary=await(await publicSigningRequest("resolve",token.current,{},controller.signal)).json() as SigningView;
   if(!controller.signal.aborted&&generation===epoch.current)setView(summary);
  }catch(e){if(!controller.signal.aborted&&generation===epoch.current)setError((e as Error).message);}})();
  return()=>{mounted.current=false;controller.abort();meta.remove();robots.remove();};
 },[]);
 // The mail worker may finish while the signer is in their email app. Follow the
 // actual validity window and recheck when they return, without requesting a new OTP.
 useEffect(()=>{
  const copyPending=view?.status==="SIGNED"&&view.copyDelivery==="PENDING";
  if(busy||(!otpUntil&&!copyPending))return;
  const until=otpUntil||Date.now()+10*60000;
  let disposed=false,controller:AbortController|null=null,timer:number|undefined;
  const schedule=(delay:number)=>{
   window.clearTimeout(timer);
   if(!disposed&&Date.now()<until)timer=window.setTimeout(refresh,delay);
  };
  async function refresh(){
   if(disposed||controller||pending.current||Date.now()>=until)return;
   if(document.hidden){schedule(5000);return;}
   const version=epoch.current;
   controller=new AbortController();
   const timeout=window.setTimeout(()=>controller?.abort(),10000);
   try{
    const response=await publicSigningRequest("resolve",token.current,{},controller.signal);
    const next=await response.json() as SigningView;
    if(disposed||version!==epoch.current)return;
    if(otpUntil&&next.otpExpiresAt!==view?.otpExpiresAt)setCode("");
    setView(next);
    setNow(Date.now());
   }catch{
    // A transient connection failure must never be treated as proof of delivery.
   }finally{
    window.clearTimeout(timeout);
    controller=null;
    schedule(5000);
   }
  }
  refreshDelivery.current=refresh;
  schedule(otpUntil?800:5000);
  document.addEventListener("visibilitychange",refresh);
  window.addEventListener("pageshow",refresh);
  window.addEventListener("focus",refresh);
  return()=>{
   disposed=true;
   controller?.abort();
   window.clearTimeout(timer);
   refreshDelivery.current=null;
   document.removeEventListener("visibilitychange",refresh);
   window.removeEventListener("pageshow",refresh);
   window.removeEventListener("focus",refresh);
  };
 },[view?.id,view?.status,view?.otpExpiresAt,view?.copyDelivery,otpUntil,busy]);
 const complete=code.length===6;
 useEffect(()=>{if(complete&&otpUntil)refreshDelivery.current?.();},[complete,otpUntil]);
 const run=async(action:"otp"|"confirm"|"evidence")=>{
    const notificationScope=captureOperationContext();if(!view||pending.current)return;
  if(action==="confirm"&&signingBlocker(view,ready,code,consent,Date.now()))return;
  pending.current=true;epoch.current++;setBusy(true);setError("");try{
  const response=await publicSigningRequest(action,token.current,action==="otp"?{documentHash:view.documentSha256}:action==="confirm"?{documentHash:view.documentSha256,code,confirmationId:confirmation.current,consent,consentVersion:view.consentVersion}:{});
  if(!mounted.current)return;
  if(action==="evidence"){const url=URL.createObjectURL(await response.blob());download(url,"Registrazione_firma_email.pdf");window.setTimeout(()=>URL.revokeObjectURL(url),60000);}else{
   const next=await response.json() as SigningView;
   setNow(Date.now());
   setView(next);
   if(action==="otp"){
    setCode("");
    confirmation.current=crypto.randomUUID();
   }else{
    setCode("");
    publishOperationFeedback(setNotice,"Firma registrata. Puoi scaricare i tuoi documenti.",notificationScope,"info");
   }
  }
 }catch(e){
  if(!mounted.current)return;
  setError((e as Error).message);
  if(action==="confirm"){
   // Reconcile consumed attempts (or a successful signature with a lost response).
   try{
    const next=await (await publicSigningRequest("resolve",token.current,{},AbortSignal.timeout(10000))).json() as SigningView;
    if(mounted.current){
     setView(next);
     if(next.status==="SIGNED"){setCode("");setError("");}
     if(next.otpExpiresAt!==view.otpExpiresAt)setCode("");
    }
   }catch{/* Preserve the original error and the confirmation ID for an explicit retry. */}
  }
 }finally{pending.current=false;if(mounted.current)setBusy(false);}};
 return <main className="contract-signing" translate="no" lang="it"><header className="signing-header"><span className="signing-wordmark">Fleetum<span> / Contratti</span></span><span>Documento riservato</span></header>
  <div className="signing-intro"><p className="signing-eyebrow">{view?.issuerName??"Il tuo contratto di noleggio"}</p><h1>{view?.status==="SIGNED"?"Firma completata":"Leggi. Verifica. Firma."}</h1><p>{view?`${view.bookingCode} · ${view.signerName}`:"Il documento e la conferma della firma, in un unico spazio."}</p></div>
  {error&&!view?<div className="signing-alert" role="alert">{error}</div>:null}
  <div className="signing-grid">
   {view?<SigningDocument key={view.id+":"+view.status} view={view} token={token.current} onReady={()=>setReady(true)}/>
    :<section className="signing-document"><div className="signing-placeholder" role="status">{error?"Documento non disponibile":"Verifica e caricamento del documento…"}</div></section>}
   <aside className="signing-card" aria-busy={busy}><p className="signing-step">{view?.status==="SIGNED"?"Completato":"La tua conferma"}</p><h2>{view?.status==="SIGNED"?"Contratto sottoscritto":"Firma tramite email"}</h2>
   {error&&view?<div className="signing-alert" role="alert">{error}</div>:null}
   {view?.status==="SIGNED"?<><p>La firma è stata registrata il {date(view.signedAt!)}.</p><p>{view.copyDelivery==="SENT"?"La copia è stata accettata dal servizio email.":view.copyDelivery==="FAILED"?"Invio della copia non riuscito. Puoi scaricarla qui e contattare il noleggiatore.":"La copia del documento e la registrazione della firma sono in coda per la tua email."}</p><button disabled={busy} type="button" onClick={()=>void run("evidence")}>Scarica registrazione della firma</button></>:<><p>Leggi tutte le pagine del documento. Il codice sarà inviato a <strong>{view?.maskedEmail??"…"}</strong>.</p><button type="button" disabled={!ready||busy||!view||view.status!=="PENDING"||Date.parse(view.expiresAt)<=now||view.codeSendsRemaining===0||Boolean(view.resendAfter&&Date.parse(view.resendAfter)>now)} onClick={()=>void run("otp")}>{view?.otpExpiresAt?"Richiedi un nuovo codice":"Invia codice email"}</button>
   <form onSubmit={e=>{e.preventDefault();if(!busy&&!blocker)void run("confirm");}}>
    <label htmlFor="signing-code">Codice ricevuto per email</label>
    <input id="signing-code" name="one-time-code" type="text" inputMode="numeric" autoComplete="one-time-code"
     pattern="[0-9]{6}" value={code} onChange={e=>setCode(normalizeSigningCode(e.target.value))}
     aria-describedby="signing-instructions" required disabled={!ready||busy}/>
    <p id="signing-instructions" className="signing-hint">
     6 cifre · valido 10 minuti dalla richiesta. Puoi incollare il codice.
     {view?.otpDelivery==="SENT"&&!code&&view.otpExpiresAt&&Date.parse(view.otpExpiresAt)>now
      ?" Controlla anche Aggiornamenti e posta indesiderata.":null}
    </p>
    <label className="signing-consent">
     <input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} required disabled={!ready||busy}/>
     <span>{view?.consent??"Confermo di aver letto il documento."}</span>
    </label>
    <p id="signing-next" role="status" className="signing-hint">
     {busy?"Verifica in corso…":blocker??"Puoi confermare la firma del contratto."}
    </p>
    <button className="signing-primary" type="submit" aria-describedby="signing-next" disabled={busy||!!blocker}>
     {busy?"Verifica in corso…":"Conferma e firma contratto"}
    </button>
   </form>
   {view?<p className="signing-hint">Collegamento valido fino al {date(view.expiresAt)}. Per correggere i dati, contatta il noleggiatore prima di firmare.</p>:null}</>}
   {notice?<p role="status" className="signing-notice">{notice}</p>:null}
  </aside></div><footer className="signing-footer">Documento di {view?.issuerName??"noleggio"} · Gestito con Fleetum</footer>
 </main>;
}
