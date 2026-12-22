import {useEffect, useRef, useState} from "react";
import {ArrowRight, Check, ChevronRight, ClipboardCheck, Download, FileUp, LockKeyhole, MapPin, Pencil, Printer, Trash2, X} from "lucide-react";
import {corsaImages, corsaStyles} from "../corsa-styles";
import {attendance, downloadReport, humanDate, initialReport, inspectionIssues, kinds, maxMarks, phaseNames, readReport,
  reportSchema, views, type Inspection, type Mark, type Phase, type Report, type ReportProps, type View} from "./model";
import {Views} from "./views";
import {printReport} from "./print";
import "./report.css";

type Message = {type:"ok"|"error";text:string};
const phaseOrder = ["pickup","return"] as const;

export function CorsaReport(props:ReportProps) {
  if (!Object.hasOwn(corsaStyles,props.styleId) || !Object.hasOwn(corsaImages,props.styleId)) {
    return <p role="status">Scegli una carrozzeria per visualizzare le cinque viste del verbale.</p>;
  }
  return <ReportSession key={JSON.stringify([props.demo,props.bookingId,props.styleId,props.vehicleLabel,props.plate])} {...props}/>;
}

function ReportSession(props:ReportProps) {
  const [doc,setDoc]=useState<Report>(()=>initialReport(props));
  const [phase,setPhase]=useState<Phase>("pickup");
  const [draft,setDraft]=useState<Mark|null>(null);
  const [message,setMessage]=useState<Message|null>(null);
  const [confirm,setConfirm]=useState(false);
  const [pending,setPending]=useState<Report|null>(null);
  const [printing,setPrinting]=useState(false);
  const [loading,setLoading]=useState(false);
  const [dirty,setDirty]=useState(false);
  const [issues,setIssues]=useState<string[]>([]);
  const file=useRef<HTMLInputElement>(null);
  const editBox=useRef<HTMLDivElement>(null);
  const mounted=useRef(true);
  const d=doc[phase], pickup=phase==="pickup";
  const readOnly=pickup && doc.locked;
  const prior=doc.marks.filter(m=>m.phase==="pickup");
  const current=doc.marks.filter(m=>m.phase===phase);
  const shown=pickup?prior:doc.marks;
  const editing=Boolean(draft&&doc.marks.some(m=>m.id===draft.id));
  const frozen=Boolean(draft&&draft.phase==="pickup"&&doc.locked);
  const changed=Boolean(draft && !frozen && JSON.stringify(draft)!==JSON.stringify(doc.marks.find(m=>m.id===draft.id)));
  const blockActions=changed||loading||Boolean(pending);
  useEffect(()=>{
    mounted.current=true;
    return ()=>{mounted.current=false;};
  },[]);
  useEffect(()=>{
    if (!dirty && !changed) return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault(); e.returnValue=true;};
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[dirty,changed]);

  const error=(text:string)=>setMessage({type:"error",text});
  const notice=(text:string)=>setMessage({type:"ok",text});
  const update=(patch:Partial<Report>)=>{
    setDoc(old=>({...old,...patch})); setMessage(null); setDirty(true); setIssues([]); setConfirm(false);
  };
  const revise=(patch:Partial<Inspection>)=>{if(!readOnly) update({[phase]:{...d,...patch}});};
  const goTo=(next:Phase)=>{
    if (blockActions || (next==="return"&&!doc.locked)) return;
    setPhase(next);setDraft(null);setMessage(null);setConfirm(false);setIssues([]);
  };
  const selectMark=(m:Mark)=>{
    if (changed&&draft?.id!==m.id) {error("Salva o annulla il rilievo aperto prima di selezionarne un altro.");return;}
    if (!changed) setDraft(m);
    setMessage(null);
    requestAnimationFrame(()=>{
      if(!editBox.current) return;
      const rect=editBox.current.getBoundingClientRect();
      if (rect.bottom>window.innerHeight || rect.top<0) editBox.current.scrollIntoView({block:"nearest"});
      editBox.current.focus({preventScroll:true});
    });
  };
  const locate=(view:View,x:number,y:number)=>{
    if(readOnly||pending||loading) return;
    // A second click while entering a new observation adjusts the position, preserving text and photo references.
    if(draft&&!editing){setDraft({...draft,view,x,y});return;}
    if(current.length>=maxMarks) {error("Sono già presenti 40 rilievi per questa fase.");return;}
    let id=1;
    while (doc.marks.some(m=>m.id===id)) id++;
    selectMark({id,phase,view,x,y,kind:"Graffio",note:"",photo:""});
  };
  const saveMark=()=>{
    if(!draft||frozen||draft.phase!==phase) return;
    const newMarks=editing?doc.marks.map(m=>m.id===draft.id?draft:m):[...doc.marks,draft];
    update({marks:newMarks});
    notice(`Rilievo ${draft.id} registrato. Esporta il verbale per conservarlo.`);
    setDraft(null);
  };
  const removeMark=()=>{
    if(!draft||frozen||draft.phase!==phase) return;
    update({marks:doc.marks.filter(m=>m.id!==draft.id)});
    setDraft(null);notice(`Rilievo ${draft.id} rimosso.`);
  };
  const validate=()=>{
    if (!reportSchema.safeParse(doc).success){
      error("Controlla i valori inseriti, la data e i caratteri dei campi di testo.");return false;
    }
    return true;
  };
  const askLock=()=>{
    if(!validate()||readOnly||changed)return;
    const missing=inspectionIssues(doc,"pickup");
    setIssues(missing);
    if(!missing.length) setConfirm(true);
  };
  const lock=()=>{
    if(!confirm||doc.locked||changed||inspectionIssues(doc,"pickup").length) return;
    const next={...doc.return,customer:doc.return.customer||d.customer};
    update({locked:true,return:next});setPhase("return");setDraft(null);
    notice("Consegna bloccata. Esporta il verbale per riprenderlo al rientro.");
  };
  const save=()=>{
    if (!validate()||changed) return;
    downloadReport(doc);
    setDirty(false);notice("Esportazione avviata. Custodisci il file con i dati personali in uno spazio protetto.");
  };
  const open=async(input:File)=>{
    if (input.size>192*1024) {error("File superiore a 192 KB.");return;}
    setLoading(true);
    try {
      const loaded=readReport(JSON.parse(await input.text()),props);
      if(!mounted.current)return;
      if(doc.locked && (!loaded.locked||loaded.vehicle!==doc.vehicle||loaded.plate!==doc.plate||
        JSON.stringify(loaded.pickup)!==JSON.stringify(doc.pickup)||
        JSON.stringify(loaded.marks.filter(m=>m.phase==="pickup"))!==JSON.stringify(prior))) {
        throw new Error("Il file modificherebbe la consegna già bloccata. Importazione annullata.");
      }
      setMessage(null);setPending(loaded);setConfirm(false);
    } catch (e) {
      if(mounted.current) error(e instanceof SyntaxError?"Scegli un verbale JSON esportato con Corsa.":e instanceof Error?e.message:"Errore di lettura.");
    } finally {if(mounted.current)setLoading(false);}
  };
  const useFile=()=>{
    if(!pending)return;
    setDoc(pending);setPhase(pending.locked?"return":"pickup");setDirty(false);setDraft(null);setIssues([]);
    setPending(null);notice("Verbale importato. Controlla i dati rispetto alla copia sottoscritta.");
  };
  const print=async()=>{
    if(!validate()||changed)return;
    setPrinting(true);
    try {await printReport(doc,phase,props.bookingCode);}
    catch(e){if(mounted.current) error(e instanceof Error?e.message:"Stampa non riuscita.");}
    finally{if(mounted.current)setPrinting(false);}
  };
  const numeric=(key:"km"|"fuel"|"battery"|"keys",name:string,max:number)=>
    <label>{name}<input type="text" inputMode="numeric" value={d[key]} placeholder="—" maxLength={String(max).length}
      onChange={e=>{const v=e.currentTarget.value;if(/^\d*$/.test(v)&&Number(v)<=max)revise({[key]:v});}}/></label>;

  return <section className="crs" aria-label="Verbale grafico">
    <div className="crs-bar">
      <div>
        <div className="crs-kicker">{doc.demo?"FACSIMILE  /  ":""}{props.bookingCode || doc.bookingId} · {corsaStyles[doc.styleId]}</div>
        <h2>Verbale del veicolo</h2>
      </div>
      <div className="crs-actions">
        <input hidden ref={file} type="file" accept=".json,application/json" onChange={e=>{
          const input=e.currentTarget.files?.[0];e.currentTarget.value="";if(input)void open(input);
        }}/>
        <button type="button" disabled={blockActions} onClick={()=>file.current?.click()}><FileUp/>Importa verbale</button>
        <button type="button" disabled={blockActions} onClick={save}><Download/>Esporta verbale</button>
        <button type="button" className="crs-primary" disabled={blockActions||printing} onClick={()=>void print()}><Printer/>{printing?"Preparazione…":"Stampa verbale"}</button>
      </div>
    </div>
    <p className="crs-help">Bozza locale separata dal contratto. Prima di uscire esporta il file JSON in uno spazio protetto. Contiene dati in chiaro ed è modificabile. Conserva a parte foto e copie firmate.</p>
    {message&&<div role={message.type==="error"?"alert":"status"} className={"crs-notice crs-"+message.type}>{message.text}</div>}
    {pending&&<div className="crs-prompt">
      <div><b>Importare il verbale di {pending.plate||"questo mezzo"}?</b><p>I dati a video saranno sostituiti. Controlla che il file provenga da una fonte fidata.</p></div>
      <div className="crs-actions"><button type="button" onClick={()=>setPending(null)}>Annulla</button>
        <button type="button" className="crs-primary" onClick={useFile}>Conferma importazione</button></div>
    </div>}
    <div className="crs-phases">
      {phaseOrder.map((p,i)=><button type="button" key={p} aria-pressed={phase===p} disabled={blockActions||(!doc.locked&&p==="return")}
        onClick={()=>goTo(p)}>
        <span className="crs-step">{p==="pickup"&&doc.locked?<LockKeyhole/>:"0"+(i+1)}</span>
        <span>{phaseNames[p]}<small>{p==="return"&&!doc.locked?"Dopo la conferma della consegna":humanDate(doc[p].date)}</small></span>
        <b>{doc.marks.filter(m=>m.phase===p).length}</b>
      </button>)}
    </div>
    <fieldset disabled={doc.locked||Boolean(pending)||loading} className="crs-vehicle">
      <label>Veicolo<input readOnly={Boolean(props.vehicleLabel)} maxLength={100} value={doc.vehicle} onChange={e=>update({vehicle:e.currentTarget.value})} placeholder="Marca e modello"/></label>
      <label>Targa<input readOnly={Boolean(props.plate)} maxLength={25} value={doc.plate} onChange={e=>update({plate:e.currentTarget.value})} placeholder="Targa del mezzo"/></label>
    </fieldset>
    <div className="crs-main">
      <div>
        <h3><MapPin/>Mappa dei rilievi</h3>
        <p>{readOnly?"Consegna bloccata. Seleziona un numero per leggerne i dettagli.":"Tocca un punto della sagoma per aggiungere un rilievo. In alternativa usa le frecce e Invio."}</p>
        <Views styleId={doc.styleId} marks={draft&&!editing?[...shown,draft]:shown} selected={draft?.id}
          onPoint={readOnly?undefined:locate} onSelect={selectMark}/>
        <div className="crs-key"><span>Consegna</span>{!pickup&&<span>Riconsegna</span>}<small>Sagome indicative</small></div>
      </div>
      <aside className="crs-side">
        {draft?<div ref={editBox} tabIndex={-1} className="crs-editor">
          <div className="crs-row">
            <h3><span className={"crs-badge crs-"+draft.phase}>{draft.id}</span>{views[draft.view]}</h3>
            <button type="button" aria-label="Chiudi rilievo" onClick={()=>setDraft(null)}><X/></button>
          </div>
          <p>{frozen?"Presente alla consegna · Sola lettura":editing?"Modifica il rilievo.":"Tocca la sagoma per correggere la posizione."}</p>
          <fieldset disabled={frozen||Boolean(pending)||loading}>
            <label>Tipo di rilievo<select value={draft.kind} onChange={e=>setDraft({...draft,kind:e.target.value as Mark["kind"]})}>
              {kinds.map(k=><option key={k}>{k}</option>)}
            </select></label>
            <label>Descrizione<textarea rows={3} value={draft.note} maxLength={200} placeholder="Parte interessata, dimensioni, dettaglio" onChange={e=>setDraft({...draft,note:e.target.value})}/></label>
            <label>Riferimento foto<input maxLength={70} value={draft.photo} placeholder="Es. IMG_055" onChange={e=>setDraft({...draft,photo:e.target.value})}/></label>
          </fieldset>
          {!frozen&&<div className="crs-actions">
            <button type="button" className="crs-primary" onClick={saveMark}><Check/>Salva rilievo</button>
            {editing?<button type="button" className="crs-delete" onClick={removeMark}><Trash2/>Rimuovi</button>:<button type="button" onClick={()=>setDraft(null)}>Annulla</button>}
          </div>}
        </div>:<>
          <div className="crs-row"><h3>Rilievi registrati</h3><b>{shown.length}</b></div>
          {!shown.length&&<p>Ancora nessun segno. Controlla tutte le viste, anche se il veicolo appare integro.</p>}
          <div className="crs-list">{shown.map(m=><button type="button" key={m.id} onClick={()=>selectMark(m)}>
            <span className={"crs-badge crs-"+m.phase}>{m.id}</span>
            <span><b>{m.kind}</b><small>{views[m.view]}{m.photo?" · "+m.photo:""}</small>{m.note&&<span>{m.note}</span>}</span>
            {doc.locked&&m.phase==="pickup"?<LockKeyhole/>:<Pencil/>}
          </button>)}</div>
          {!pickup&&<p>Confronto con la consegna. Aggiungi solo le differenze osservate, senza attribuire responsabilità.</p>}
        </>}
      </aside>
    </div>
    <div className="crs-data">
      <h3><ClipboardCheck/>Verifica alla {phaseNames[phase].toLowerCase()}</h3>
      {!pickup&&<p>Alla consegna · {doc.pickup.km} km · {doc.pickup.keys} chiavi {doc.pickup.fuel&&" · carburante "+doc.pickup.fuel+"%"}{doc.pickup.battery&&" · carica "+doc.pickup.battery+"%"}</p>}
      <fieldset disabled={readOnly||Boolean(pending)||loading}>
        <div className="crs-fields">
          <label>Data e ora locali<input type="datetime-local" value={d.date} onChange={e=>revise({date:e.currentTarget.value})}/></label>
          <label>Sede<input value={d.place} maxLength={110} onChange={e=>revise({place:e.currentTarget.value})}/></label>
          {numeric("km","Contachilometri (km)",9999999)}
          {numeric("keys","Chiavi",20)}
          {numeric("fuel","Carburante (%)",100)}
          {numeric("battery","Carica (%)",100)}
          <label>Operatore<input value={d.staff} maxLength={80} onChange={e=>revise({staff:e.currentTarget.value})}/></label>
          <label>Cliente o delegato<input value={d.customer} maxLength={80} onChange={e=>revise({customer:e.currentTarget.value})}/></label>
          <label>Esito con il cliente<select value={d.presence} onChange={e=>revise({presence:e.currentTarget.value as Inspection["presence"]})}>
            {attendance.map(v=><option key={v}>{v}</option>)}</select></label>
        </div>
        <div className="crs-notes">
          <label>Documenti e dotazioni<textarea rows={2} maxLength={240} value={d.accessories} placeholder="Documenti, kit, cavi, accessori…" onChange={e=>revise({accessories:e.currentTarget.value})}/></label>
          <label>Osservazioni delle parti<textarea rows={2} maxLength={450} value={d.comments} placeholder="Eventuali riserve, assenze o dissenso" onChange={e=>revise({comments:e.currentTarget.value})}/></label>
        </div>
        <label className="crs-check"><input type="checkbox" checked={d.checked} onChange={e=>revise({checked:e.currentTarget.checked})}/>Ho ispezionato il veicolo e registrato i rilievi di questa fase.</label>
      </fieldset>
      {issues.length>0&&<div role="alert" className="crs-notice crs-error">{issues.join(" ")}</div>}
      {confirm?<div className="crs-prompt">
        <div><b>Bloccare la consegna e passare al rientro?</b><p>Non potrai modificare i rilievi iniziali in questa scheda. La conferma non firma il verbale.</p></div>
        <div className="crs-actions">
          <button type="button" onClick={()=>setConfirm(false)}>Annulla</button>
          <button type="button" className="crs-primary" disabled={blockActions} onClick={lock}>Blocca e continua<ArrowRight/></button>
        </div>
      </div>:<div className="crs-bottom">
        <p>{dirty||changed?"Modifiche da esportare. ":""}{changed?"Salva o annulla il rilievo aperto.":pickup?"Stampa la consegna e raccogli le firme delle parti.":"La stampa include consegna e riconsegna su fogli separati. Raccogli le firme e consegna copia."}</p>
        {pickup?<button type="button" className="crs-primary" disabled={blockActions} onClick={readOnly?()=>goTo("return"):askLock}>
          {readOnly?"Vai alla riconsegna":"Conferma consegna"}<ChevronRight/></button>:
          <button type="button" className="crs-primary" disabled={blockActions||printing} onClick={()=>void print()}><Printer/>Stampa confronto</button>}
      </div>}
    </div>
  </section>;
}
