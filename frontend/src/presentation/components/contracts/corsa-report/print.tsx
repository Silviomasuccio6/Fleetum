import {createRoot} from "react-dom/client";
import {flushSync} from "react-dom";
import {corsaStyles} from "../corsa-styles";
import {phaseNames, humanDate, inspectionIssues, views, type Report, type Phase} from "./model";
import {Views} from "./views";

// The print window has its own document so the booking, modal and surrounding site never enter the PDF.
export const printCss = `
@page{size:A4 portrait;margin:12mm 14mm 13mm;
  @bottom-right {content:"Verbale  /  " counter(page) " di " counter(pages);font:bold 8pt Arial;color:#131e30}
  @bottom-left {content:"Powered by Fleetum";font:8pt Arial;color:#546881}
}
*{box-sizing:border-box;print-color-adjust:exact;-webkit-print-color-adjust:exact}
body{margin:0;color:#131e30;font:9.2pt/1.3 Arial,Helvetica,sans-serif;overflow-wrap:anywhere}
article+article{break-before:page}
header,section,footer,tr,.crs-diagram,.signed{break-inside:avoid}
header{border-bottom:.35mm solid #131e30;padding:0 0 2.5mm;display:flex;justify-content:space-between;align-items:center;gap:5mm}
.brand{display:flex;align-items:center;gap:3mm}
.brand svg {width:12mm;height:11mm}
.brand strong {display:block;font-size:13pt}
.heading{display:flex;align-items:center;gap:4mm;justify-content:space-between;margin:3mm 0}
.heading small{max-width:45%;text-align:right;font-size:8.5pt}
h1,h2,p{margin:0}
h1{text-transform:uppercase;font-size:21pt;line-height:1.05;letter-spacing:-.7pt}
h2{font-size:10pt;text-transform:uppercase;display:flex;gap:3mm;align-items:center;padding:3.5mm 0 1.5mm;margin-bottom:1.8mm;break-after:avoid}
h2:before{content:"";width:1.2mm;height:3.5mm;border-left:1mm solid #1148d6;border-right:1mm solid #1148d6;transform:skewX(-19deg);margin-left:.5mm}
h2:after{content:"";height:.25mm;background:#b8c6db;flex:1}
label,.crs-caption{display:block;color:#546881;text-transform:uppercase;font:bold 7pt/1.3 Arial;letter-spacing:.7pt;margin-bottom:1mm}
header label{color:#1148d6}
header aside{text-align:right;max-width:45%;font-weight:bold;font-size:10pt}
.plate{background:#edf3ff;padding:3mm 4mm;display:flex;gap:5mm;justify-content:space-between;align-items:center;border-left:1mm solid #1148d6}
.plate strong{font-size:12pt}.plate div{max-width:60%}.plate div+div{text-align:right}
.readings{display:grid;grid-template-columns:1.4fr 1fr 1fr 1fr;gap:2mm;margin:3mm 0 2mm}
.readings b{font-size:11pt}
.kit{padding-top:2mm;border-top:1px solid #dfe5ef}
.crs-diagram{display:grid;grid-template-columns:1.2fr 1fr 1fr 1.2fr;gap:2mm 3mm;padding:2mm 2mm 0}
.crs-left,.crs-right{grid-column:span 2}
.crs-roof{grid-column:span 2}
.crs-cell{min-width:0;text-align:center;align-content:center}
.crs-figure{position:relative;width:100%;margin:auto}
.crs-figure img,.crs-figure svg{width:100%;height:auto;display:block}
.crs-pin{position:absolute;display:flex;align-items:center;justify-content:center;transform:translate(-50%,-50%);width:5mm;height:5mm;color:white;border:.4mm solid white;border-radius:50%;background:#1148d6;font:bold 8pt Arial;box-shadow:0 0 0 .25mm #1148d6}
.crs-return{border-radius:1mm;background:#943600;box-shadow:0 0 0 .25mm #943600}
.content{white-space:pre-line}
.legend{color:#475973;font-size:8pt;text-align:center;margin:2.5mm 0 1mm}
table{width:100%;border-collapse:collapse;font-size:8.6pt;table-layout:fixed}
td,th{text-align:left;padding:1.4mm 1mm;border-bottom:1px solid #dbe3ee;vertical-align:top}
th{font-size:8pt;background:#eef2f8}
small{display:block;font-size:8pt;color:#40536a}
.signatory{display:grid;grid-template-columns:1fr 1fr;gap:8mm;margin:2.5mm 0}
.signature{border-bottom:.25mm solid #61748d;height:15mm}
footer{border-top:1px solid #bdc9db;padding-top:2mm;color:#475973;font-size:7.7pt}
`;

const show=(n:string,suffix:string)=>n ? Number(n).toLocaleString("it-IT")+suffix : "—";

function Sheet({doc,phase}:{doc:Report;phase:Phase}) {
  const d=doc[phase], out=phase==="pickup";
  const points=doc.marks.filter(m=>m.phase==="pickup"||!out);
  const added=points.filter(m=>m.phase===phase);
  const issues=inspectionIssues(doc,phase);
  const state=doc.demo ? "Facsimile · Dati di esempio" : issues.length ? "Bozza incompleta" : "Da sottoscrivere";
  return <article>
    <header>
      {doc.demo?<div className="brand">
        <svg viewBox="0 0 100 90" aria-hidden="true">
          <path fill="#102d4e" d="M1 82 40 7h20L21 82Z"/><path fill="#038781" d="M31 82 65 17l10 19-24 46Z"/>
          <path fill="#102d4e" d="M61 82 80 46 99 82Z"/>
        </svg>
        <div><strong>Riviera Noleggi S.r.l.</strong><small>P.IVA 00000000000</small></div>
      </div>:<div className="brand"><strong>Stato del veicolo</strong></div>}
      <aside><label>Rif. prenotazione</label>{doc.bookingId}</aside>
    </header>
    <div className="heading"><h1>Verbale di {phaseNames[phase].toLowerCase()}</h1><small>{state}</small></div>
    <section className="plate">
      <div><strong>{doc.vehicle || "Veicolo da indicare"}</strong><p>{doc.plate || "Targa da indicare"} · {corsaStyles[doc.styleId]}</p></div>
      <div><b>{humanDate(d.date)}</b><p>{d.place || "Sede da indicare"}</p></div>
    </section>
    <section className="readings">
      <div><label>Contachilometri</label><b>{show(d.km," km")}</b>
        {!out&&d.km&&Number(d.km)>=Number(doc.pickup.km)&&<small>{show(String(Number(d.km)-Number(doc.pickup.km))," km percorsi")}</small>}
      </div>
      <div><label>Carburante</label><b>{show(d.fuel," %")}</b></div>
      <div><label>Carica</label><b>{show(d.battery," %")}</b></div>
      <div><label>Chiavi</label><b>{show(d.keys,"")}</b></div>
    </section>
    <section className="kit"><b>Documenti e dotazioni</b> · <span className="content">{d.accessories||"Da verificare"}</span></section>
    <h2>Stato del veicolo</h2>
    <Views styleId={doc.styleId} marks={points}/>
    <div className="legend">Sagome indicative. Cerchio per i rilievi alla consegna{!out?", quadrato per i rilievi al rientro":""}. Le foto sono richiamate per codice.</div>
    {points.length>0&&<table>
      <thead><tr><th style={{width:"8%"}}>N.</th><th style={{width:"19%"}}>Fase</th><th style={{width:"20%"}}>Posizione</th><th>Tipo e descrizione</th><th style={{width:"16%"}}>Rif. foto</th></tr></thead>
      <tbody>{points.map(m=><tr key={m.id}><td><b>{m.id}</b></td><td>{phaseNames[m.phase]}</td><td>{views[m.view]}</td><td><b>{m.kind}</b>{m.note&&<span className="content"> · {m.note}</span>}</td><td>{m.photo||"—"}</td></tr>)}</tbody>
    </table>}
    <section>
      <h2>Osservazioni e verifica</h2>
      <p><b>{d.checked?"Ispezione eseguita":"Ispezione da completare"}</b> · {added.length===1 ? "Un rilievo in questa fase" : added.length ? added.length+" rilievi in questa fase" : "Nessun rilievo inserito in questa fase"} · Cliente {d.presence.toLowerCase()}</p>
      <p className="content">{d.comments||"Nessuna osservazione registrata."}</p>
      {issues.length>0&&<small>Bozza incompleta. {issues.join(" ")}</small>}
    </section>
    <div className="signed">
      <div className="signatory">
        <div><label>Operatore</label><b>{d.staff||"Da indicare"}</b><div className="signature"/><small>Firma operatore</small></div>
        <div><label>Cliente o delegato</label><b>{d.customer||"Da indicare"}</b><div className="signature"/><small>{d.presence==="Assente"||d.presence==="Rifiuta la firma"?"Firma non raccolta":"Firma cliente o delegato"}</small></div>
      </div>
      <footer>{doc.bookingId} · {doc.plate||"Targa da indicare"} · {phaseNames[phase]}. La firma attesta le osservazioni riportate e non autorizza da sola un addebito. Consegnare copia alle parti. {doc.demo?"Facsimile senza valore operativo.":""}</footer>
    </div>
  </article>;
}

export function PrintSheets({doc,phase}:{doc:Report;phase:Phase}) {
  return <><Sheet doc={doc} phase="pickup"/>{phase==="return"&&<Sheet doc={doc} phase="return"/>}</>;
}

// A non-blocking print dialog can outlive print(). Never time out an open preview.
export function printPreparedFrame(target: Window, cleanup: () => void) {
  const events = new AbortController();
  const options = {signal:events.signal};
  const finish = () => {
    if (events.signal.aborted) return;
    events.abort();
    setTimeout(cleanup,1000);
  };
  try {
    const host=target.parent;
    const media=target.matchMedia("print");
    target.addEventListener("afterprint",finish,options);
    target.addEventListener("pagehide",finish,options);
    host.addEventListener("pagehide",finish,options);
    media.addEventListener("change",()=>{if (!media.matches) finish();},options);
    // Fallback when no print event arrives. Wait for interaction back in Fleetum.
    const resume=()=>{if (!media.matches && host.document.hasFocus()) finish();};
    host.addEventListener("pointerdown",resume,options);
    host.addEventListener("keydown",resume,options);
    target.focus();
    target.print();
  } catch (cause) {
    events.abort();
    cleanup();
    throw new Error("Impossibile avviare la stampa. Chiudi eventuali finestre di stampa aperte e riprova.",{cause});
  }
}

export async function printReport(record:Report,phase:Phase,bookingCode?:string) {
  // Use the reference on the customer copy. Import still checks the internal booking id.
  const doc = bookingCode ? {...record, bookingId:bookingCode} : record;
  const frame=document.createElement("iframe");
  frame.title="Stampa verbale Corsa";
  Object.assign(frame.style,{position:"fixed",width:"1px",height:"1px",opacity:"0",left:"0",bottom:"0",border:"0",pointerEvents:"none"});
  document.body.append(frame);
  const page=frame.contentDocument, target=frame.contentWindow;
  if (!page||!target) {frame.remove();throw new Error("Non posso aprire la stampa in questo browser.");}
  page.title="Verbale "+phaseNames[phase]+" "+doc.bookingId;
  page.documentElement.lang="it";
  const css=page.createElement("style");
  css.textContent=printCss;
  page.head.append(css);
  const container=page.createElement("main");
  page.body.append(container);
  const root=createRoot(container);
  const cleanup=()=>{if(frame.isConnected){root.unmount();frame.remove();}};
  try {
    flushSync(()=>root.render(<PrintSheets doc={doc} phase={phase}/>));
  } catch (cause) {
    cleanup();
    throw new Error("Impossibile preparare il verbale per la stampa. Riprova.",{cause});
  }
  try {
    await Promise.all(Array.from(page.images, async image=>{
      image.src = new URL(image.getAttribute("src")||"", document.baseURI).href;
      await image.decode();
    }));
  } catch (cause) {
    cleanup();
    throw new Error("Impossibile caricare la sagoma per la stampa. Verifica l’immagine e riprova.",{cause});
  }
  printPreparedFrame(target,cleanup);
}
