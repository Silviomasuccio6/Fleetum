import {z} from "zod";

export const views = {
  left: "Fianco sinistro",
  right: "Fianco destro",
  front: "Anteriore",
  roof: "Vista dall’alto",
  rear: "Posteriore"
} as const;
export type View = keyof typeof views;
export type Phase = "pickup" | "return";
export const phaseNames = {pickup: "Consegna", return: "Riconsegna"} as const;
export const kinds = ["Graffio", "Ammaccatura", "Scheggiatura", "Rottura", "Macchia", "Altro"] as const;
export const attendance = ["Da verificare", "Presente", "Assente", "Dissenso", "Rifiuta la firma"] as const;
export const maxMarks = 40;

const optionalInt = (limit: number) => z.string().regex(/^[0-9]{0,8}$/).refine(v => !v || Number(v) <= limit);
const localDate = z.string().refine(value => {
  if (!value) return true;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return false;
  const d = new Date(value + "Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 16) === value;
});
const label = (limit: number) => z.string().max(limit).regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]*$/u);
const inspection = z.strictObject({
  date: localDate, place: label(110), km: optionalInt(9999999), fuel: optionalInt(100), battery: optionalInt(100),
  keys: optionalInt(20), accessories: label(240), staff: label(80), customer: label(80), presence: z.enum(attendance),
  comments: label(450), checked: z.boolean()
});
const mark = z.strictObject({
  id: z.int().min(1).max(9999), phase: z.enum(["pickup", "return"]),
  view: z.enum(["left", "right", "front", "rear", "roof"]),
  x: z.number().min(0).max(100), y: z.number().min(0).max(100),
  kind: z.enum(kinds), note: label(200), photo: label(70)
});
export type Mark = z.infer<typeof mark>;
export type Inspection = z.infer<typeof inspection>;

const reportShape = z.strictObject({
  version: z.literal("fleetum.corsa.1"),
  bookingId: label(256).min(1), styleId: label(32).min(1), demo: z.boolean(),
  vehicle: label(100), plate: label(25), locked: z.boolean(),
  pickup: inspection, return: inspection, marks: z.array(mark).max(2 * maxMarks)
});
export type Report = z.infer<typeof reportShape>;

function emptyInspection(): Inspection {
  return {date:"", place:"", km:"", fuel:"", battery:"", keys:"", accessories:"", staff:"", customer:"",
    presence:"Da verificare", comments:"", checked:false};
}

export type ReportProps = {bookingId:string; bookingCode?:string; styleId:string; vehicleLabel?:string; plate?:string; demo?:boolean};
export function initialReport(props: ReportProps): Report {
  const {demo = false, bookingId, styleId} = props;
  const report: Report = {
    version: "fleetum.corsa.1", demo, bookingId, styleId, locked: false, vehicle: props.vehicleLabel ?? "",
    plate: props.plate ?? "", pickup: emptyInspection(), return: emptyInspection(), marks: []
  };
  if (demo) {
    report.vehicle ||= styleId === "suv" ? "Peugeot 3008 Hybrid" : "Veicolo di esempio";
    report.plate ||= "XX 001 ZZ";
    report.pickup = {
      date:"2026-12-14T09:30", place:"Milano, via Esempio 8", km:bookingId==="MI-26-00419"?"18540":"12480", fuel:"100", battery:"", keys:"2",
      accessories:"Libretto, triangolo, giubbotto riflettente e kit di riparazione.", staff:"Luca Serra",
      customer:bookingId==="MI-26-00419"?"Elena Conti · Studio Linea Nord S.r.l.":"Giulia Marini", presence:"Presente", comments:"Rilievi verificati insieme alla cliente.", checked:true
    };
    report.return = {...report.pickup, date:"2026-12-17T09:30", place:"Linate, via Prova 4", km:bookingId==="MI-26-00419"?"19025":"12965",
      comments:"", checked:false};
    report.marks = [
      {id:1, phase:"pickup", view:"left", x:43, y:58, kind:"Graffio", note:"Segno superficiale sulla portiera anteriore.", photo:"F01"},
      {id:2, phase:"pickup", view:"rear", x:68, y:69, kind:"Ammaccatura", note:"Piccola impronta sul paraurti.", photo:"F02"}
    ];
  }
  return report;
}

export function inspectionIssues(doc:Report, phase:Phase): string[] {
  const step = doc[phase];
  const issues:string[] = [];
  if (!doc.plate.trim() || !doc.vehicle.trim()) issues.push("Indica veicolo e targa.");
  if (!step.date || !step.place.trim()) issues.push("Compila data, ora e sede.");
  if (!step.km || !step.keys || (!step.fuel && !step.battery)) issues.push("Indica km, chiavi e almeno un livello.");
  if (!step.staff.trim() || !step.customer.trim() || !step.accessories.trim()) issues.push("Indica operatore, cliente e dotazioni.");
  if (step.presence === "Da verificare") issues.push("Registra la presenza del cliente.");
  else if (step.presence !== "Presente" && !step.comments.trim()) issues.push("Documenta l’assenza o il dissenso nelle osservazioni.");
  if (phase === "return") {
    if (step.date && doc.pickup.date && step.date < doc.pickup.date) issues.push("Il rientro precede la consegna.");
    if (step.km && Number(step.km) < Number(doc.pickup.km)) issues.push("Il chilometraggio è inferiore a quello di partenza.");
    if ((doc.pickup.fuel && !step.fuel) || (doc.pickup.battery && !step.battery)) issues.push("Rileva gli stessi livelli della partenza.");
  }
  if (!step.checked) issues.push("Conferma di aver ispezionato il veicolo.");
  return issues;
}

export const reportSchema = reportShape.superRefine((doc, ctx) => {
  const invalid = (message:string) => ctx.addIssue({code:"custom",message});
  if (!doc.locked && doc.marks.some(m=>m.phase==="return")) invalid("Riconsegna non aperta.");
  if (doc.locked && inspectionIssues(doc, "pickup").length) invalid("Consegna incompleta.");
  if (new Set(doc.marks.map(m=>m.id)).size !== doc.marks.length) invalid("Numeri duplicati.");
  for (const phase of ["pickup", "return"] as const) {
    if (doc.marks.filter(m=>m.phase===phase).length > maxMarks) invalid("Troppi rilievi.");
  }
});

export function readReport(raw:unknown, props:ReportProps): Report {
  const parsed = reportSchema.safeParse(raw);
  if (!parsed.success) throw new Error("File non valido o versione del verbale non supportata.");
  const doc = parsed.data;
  if (doc.bookingId !== props.bookingId || doc.styleId !== props.styleId || doc.demo !== Boolean(props.demo)) {
    throw new Error("Il file appartiene a un’altra pratica, categoria o modalità.");
  }
  if ((props.plate && doc.plate !== props.plate) || (props.vehicleLabel && doc.vehicle !== props.vehicleLabel)) {
    throw new Error("Targa o veicolo diversi dalla pratica attuale.");
  }
  return doc;
}

export function downloadReport(doc:Report) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(doc,null,2)], {type:"application/json"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = "Verbale-" + doc.bookingId.replace(/[^a-zA-Z0-9_-]/g, "_") + (doc.locked ? "-rientro" : "-consegna") + ".json";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url), 10000);
}

export function humanDate(value:string) {
  return value ? value.slice(0,10).split("-").reverse().join("/") + " · " + value.slice(11) : "Da rilevare";
}
