import {httpClient} from "../../infrastructure/api/http-client";
export const conditionLabels={paymentTerms:"Modalità di pagamento",insuranceSummary:"Coperture ed esclusioni",fuelPolicy:"Carburante e ricarica",territory:"Territorio consentito",assistance:"Assistenza e sinistri",cancellation:"Annullamento e mancato ritiro",lateReturn:"Ritardo e proroga",damageProcedure:"Consegna, riconsegna e danni"} as const;
export const amountLabels={depositCents:"Cauzione concordata",damageDeductibleCents:"Franchigia danni",theftDeductibleCents:"Franchigia furto"} as const;
export type CompanyRentalDefaults = { version: 1; annexes: string[] }
  & Record<keyof typeof conditionLabels, string | null>
  & Record<keyof typeof amountLabels, number | null>;
export type CompanyRentalSnapshot = { revision: number; terms: CompanyRentalDefaults };
export type RentalTerms = CompanyRentalDefaults & {
  primaryDriverId: string | null;
  additionalDriverIds: string[];
  corsaBodyStyle?: string;
  corsaVehicleKey?: string;
};
export type DriverOption={id:string;name:string};
export type CorsaVehicle = { key:string; brand:string; model:string; plate:string; stale:boolean };
export type RentalDetails={corsaVehicle?:CorsaVehicle;terms:RentalTerms;revision:number;frozen:boolean;drivers:DriverOption[];issues:string[];allowCompanyDefaults?:boolean};
const path=(id:string)=>`/rental-bookings/${encodeURIComponent(id)}/contract/rental-details`;
export const contractRentalDetailsUseCases={
 read:(id:string)=>httpClient.get<RentalDetails>(path(id)),
 defaults:(id:string)=>httpClient.get<CompanyRentalSnapshot | null>(path(id)+"/defaults"),
 candidates:(id:string,search:string)=>httpClient.get<DriverOption[]>(path(id)+"/drivers?search="+encodeURIComponent(search)),
 save:(id:string,revision:number,terms:RentalTerms)=>httpClient.patch<RentalDetails>(path(id),{revision,terms})
};
export function parseContractCents(value:string):number|null{
 if(!value.trim())return null;
 if(!/^\d{1,7}([.,]\d{1,2})?$/.test(value.trim()))throw new Error("Usa un importo positivo con massimo due decimali, oppure zero se non previsto.");
 const[whole,fraction=""]=value.trim().replace(",",".").split(".");return Number(whole)*100+Number(fraction.padEnd(2,"0"));
}

const amountKeys = Object.keys(amountLabels) as Array<keyof typeof amountLabels>;
const conditionKeys = Object.keys(conditionLabels) as Array<keyof typeof conditionLabels>;
export type CompanyRentalDraft = {
  amounts: Record<string, string>;
  conditions: Record<string, string>;
  annexes: string;
};

export function companyRentalDraft(defaults?: CompanyRentalDefaults | null): CompanyRentalDraft {
  const amounts: Record<string, string> = {};
  const conditions: Record<string, string> = {};
  for (const key of amountKeys) {
    const cents = defaults?.[key];
    amounts[key] = cents == null ? "" : (cents / 100).toFixed(2).replace(".", ",");
  }
  for (const key of conditionKeys) conditions[key] = defaults?.[key] ?? "";
  return { amounts, conditions, annexes: defaults?.annexes.join("\n") ?? "" };
}

export function parseCompanyRentalDraft(form: CompanyRentalDraft): CompanyRentalDefaults {
  const amounts = {} as Record<keyof typeof amountLabels, number | null>;
  const conditions = {} as Record<keyof typeof conditionLabels, string | null>;
  for (const key of amountKeys) {
    try { amounts[key] = parseContractCents(form.amounts[key] ?? ""); }
    catch { throw new Error(`Controlla il campo “${amountLabels[key]}”. Inserisci euro e al massimo due decimali.`); }
  }
  for (const key of conditionKeys) {
    const value = form.conditions[key]?.trim();
    if (value?.length > 4000) throw new Error(`Riduci il testo di “${conditionLabels[key]}” a 4.000 caratteri.`);
    conditions[key] = value || null;
  }
  const annexes = form.annexes.split("\n").map(line => line.trim()).filter(Boolean);
  if (annexes.length > 12 || annexes.some(title => title.length > 200)) {
    throw new Error("Indica al massimo 12 documenti, ciascuno su una riga di massimo 200 caratteri.");
  }
  return { version: 1, ...amounts, ...conditions, annexes };
}

// Operate on the unsaved inputs. An explicit zero, an edited annex list and driver choices
// must all survive, even when they differ from the company's current defaults.
export function fillEmptyRentalFields(
  draft: RentalTerms, amounts: Record<string, string>, annexes: string, defaults: CompanyRentalDefaults
) {
  const next = { ...draft };
  const nextAmounts = { ...amounts };
  const values = companyRentalDraft(defaults);
  let count = 0;
  for (const key of amountKeys) {
    if (!amounts[key]?.trim() && values.amounts[key]) {
      nextAmounts[key] = values.amounts[key];
      count++;
    }
  }
  for (const key of conditionKeys) {
    if (!draft[key]?.trim() && values.conditions[key]?.trim()) {
      next[key] = values.conditions[key];
      count++;
    }
  }
  if (!annexes.trim() && values.annexes) {
    annexes = values.annexes;
    count++;
  }
  return { draft: next, amounts: nextAmounts, annexes, count };
}
