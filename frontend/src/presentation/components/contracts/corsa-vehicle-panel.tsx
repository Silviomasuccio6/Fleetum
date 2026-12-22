import { lazy, Suspense, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { lookupCorsa } from "../../../../../backend/assets/corsa/automatic.mjs";
import type { CorsaVehicle } from "../../../application/usecases/contract-rental-details-usecases";
import { corsaImages, corsaStyles } from "./corsa-styles";
import { Button } from "../ui/button";
import { Select } from "../ui/select";

const Report = lazy(() => import("./corsa-report").then(module => ({ default: module.CorsaReport })));

interface Props {
  bookingId: string;
  styleId?: string;
  vehicle?: CorsaVehicle;
  bookingCode?: string;
  plate?: string;
  vehicleLabel?: string;
  disabled: boolean;
  canManage: boolean;
  onChange: (style: string) => void;
}

export function CorsaVehiclePanel({bookingId, bookingCode, styleId, vehicle, vehicleLabel: fallbackLabel, plate: fallbackPlate, disabled, canManage, onChange}: Props) {
  const vehicleLabel = vehicle ? [vehicle.brand, vehicle.model].filter(Boolean).join(" ") : fallbackLabel;
  const plate = vehicle?.plate ?? fallbackPlate;
  const match = lookupCorsa(vehicle?.brand,vehicle?.model);
  const automatic = styleId === "auto-v1";
  const selector = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [reportStyle, setReportStyle] = useState("");
  const [pending, setPending] = useState("");
  const manual = styleId && Object.hasOwn(corsaStyles, styleId) ? styleId : "";
  const selected = automatic ? match.style ?? "" : manual;
  const autoLabel = match.style ? "Automatica · "+corsaStyles[match.style]
    : match.status === "ambiguous" ? "Automatica · Più varianti" : "Automatica · Nessuna corrispondenza";
  const choice = selected || pending;
  function showReport() {
    if (!choice) return;
    if (reportStyle && reportStyle !== choice && !window.confirm("Cambiare sagoma azzera il verbale aperto in memoria. Hai già esportato i rilievi da conservare?")) return;
    setReportStyle(choice);
    dialog.current?.showModal();
  }
  return <section className="space-y-3 rounded-xl border p-4" aria-label="Veicolo e verbali">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0 flex-1 space-y-2">
        <label htmlFor={selector} className="font-medium">Sagoma del veicolo sul contratto</label>
        <p className="text-sm">{[vehicleLabel,plate].filter(Boolean).join(" · ")}</p>
        <Select id={selector} value={automatic ? "auto-v1" : manual || "none"} disabled={disabled}
          onChange={event => { setPending(""); onChange(event.target.value); }}>
          {(vehicle || automatic) && <option value="auto-v1" disabled={!vehicle}>
            {vehicle ? autoLabel : "Automatica · Veicolo non disponibile"}
          </option>}
          <option value="none">Solo marca, modello e targa</option>
          <optgroup label="Scelta manuale">
            {Object.entries(corsaStyles).map(([id,label]) => <option value={id} key={id}>{label}</option>)}
          </optgroup>
        </Select>
        {vehicle?.stale && !automatic && !manual && <p className="text-sm font-medium" role="status">Il veicolo è cambiato. La sagoma manuale precedente è stata esclusa dal PDF.</p>}
        {automatic && !selected && match.choices.length>0 && !disabled && <div className="flex flex-wrap gap-2">
          {match.choices.map(id=><Button type="button" key={id} variant="outline"
            onClick={()=>{setPending("");onChange(id);}}>{corsaStyles[id]}</Button>)}
        </div>}
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {automatic ? selected
            ? "Sagoma indicativa da marca e modello. Verifica la carrozzeria. Puoi cambiarla per questa pratica."
            : match.status === "ambiguous"
              ? "Esistono più versioni. Scegli la carrozzeria oppure lascia il PDF senza disegno."
              : "Marca o modello non riconosciuti. Puoi scegliere una sagoma manualmente oppure lasciare il PDF senza disegno."
            : manual ? "Scelta manuale per questo veicolo. Salva le condizioni per aggiornare il PDF."
            : "Il PDF riporta solo i dati identificativi del veicolo."}
        </p>
      </div>
      {selected && <img className="w-56 max-w-full" alt={"Sagoma indicativa · " + corsaStyles[selected]} src={corsaImages[selected]} />}
    </div>
    {canManage && <>
      {!selected && <label className="block text-sm">Profilo per il solo verbale
        <Select value={pending} onChange={event=>setPending(event.target.value)}>
          <option value="">Scegli una carrozzeria</option>
          {Object.entries(corsaStyles).map(([id,label]) => <option value={id} key={id}>{label}</option>)}
        </Select>
      </label>}
      <Button type="button" variant="outline" disabled={!choice} onClick={showReport}>Apri verbale grafico</Button>
      <p className="text-xs text-muted-foreground">I rilievi restano in memoria solo finché tieni aperta la pratica. Esporta il file per riprenderli al rientro e stampa la copia per le parti. Il verbale è separato dal documento firmato.</p>
      {createPortal(<dialog ref={dialog} className="m-auto max-h-[92dvh] w-[96vw] max-w-[1080px] overflow-auto rounded-xl bg-white p-4 text-slate-950 backdrop:bg-slate-950/60" aria-label="Verbale grafico del veicolo">
        <div className="flex items-center justify-between gap-2 pb-3"><strong>Pratica {bookingCode || bookingId}</strong>
          <Button type="button" variant="outline" onClick={()=>dialog.current?.close()}>Torna alla pratica</Button>
        </div>
        {reportStyle && <Suspense fallback={<p>Caricamento verbale…</p>}>
          <Report key={bookingId+":"+reportStyle} bookingId={bookingId} bookingCode={bookingCode} styleId={reportStyle} vehicleLabel={vehicleLabel} plate={plate}/>
        </Suspense>}
      </dialog>,document.body)}
    </>}
  </section>;
}
