import assert from "node:assert/strict";
import test from "node:test";
import {lookupCorsa} from "../assets/corsa/automatic.mjs";
import {prisma} from "../src/infrastructure/database/prisma/client.js";
import {contractRentalDetailsService} from "../src/application/services/contract-rental-details-service.js";
import {corsaVehicleKey,prepareVehicleChoice} from "../src/application/services/corsa-contract-selection.js";
import {emptyRentalTerms,rentalTermsSchema} from "../src/application/services/contract-rental-terms.js";
import {corsaStyleIds} from "../src/application/services/corsa-body-styles.js";

const vehicle = {id:"vehicle01", brand:"Fiat", model:"Panda", plate:"QA012AA"};
const key = corsaVehicleKey(vehicle);
const manual = rentalTermsSchema.parse({...emptyRentalTerms(),corsaBodyStyle:"citycar",corsaVehicleKey:key});

test("Corsa distingue tutte le 12 sagome, anche con sigle e motorizzazioni",()=>{
  const examples = [
    ["FIAT", "  Fiat   Panda  1,0 Hybrid 70 CV ", "citycar"], ["VW","Polo","utilitaria"],
    ["Alfa","Giulia","berlina"],["FIAT","Tipo S.W. 1.6 Multijet","station"],
    ["Peugeot","3008 Hybrid","suv"],["CITROËN","C3 Aircross","crossover"],
    ["BMW","Serie 4 Coupe","coupe"],["Fiat","500C","cabriolet"],
    ["Fiat","500L","monovolume"],["Mercedes-Benz","Vito Furgone","furgone"],
    ["Renault","Trafic 9p","minibus"],["Isuzu","D–Max","pickup"],
    ["Fiat","500","citycar"],["Fiat","500X","crossover"],["Ford Pro","Transit Custom Van","furgone"],
    ["Opel","Corsa-e","utilitaria"],["Volkswagen","Golf Variant","station"]
  ];
  for (const [brand,model,style] of examples) {
    assert.deepEqual(lookupCorsa(brand,model),{style,status:"match",choices:[style]},brand+" "+model);
  }
  assert.deepEqual(new Set(examples.map(row=>row[2])),new Set(corsaStyleIds));
});

test("Corsa non inventa il modello in caso di collisioni o dati assenti",()=>{
  for (const [brand,model] of [["Ford","Focus"],["Fiat","Tipo"],["Fiat","Ducato"],["Audi","TT"],["Ford","Transit Custom"]]) {
    const value=lookupCorsa(brand,model);
    assert.equal(value.status,"ambiguous");
    assert.equal(value.style,null);
    assert.ok(value.choices.length>=2);
  }
  for(const name of ["5000","Panda SW","Panda Cabrio","PANDA?","Tipo SW Minibus","3008","Ducato Camper","Panda 1.2 Ignoto"]) {
    assert.equal(lookupCorsa("Fiat",name).status,"unknown",name);
  }
  for(const param of [null,undefined,{}," ","x".repeat(201)]) {
    assert.equal(lookupCorsa("Fiat",param).status,"incomplete");
    assert.equal(lookupCorsa(param,"Panda").status,"incomplete");
  }
});

test("Una scelta manuale vale per una sola identità del veicolo",()=>{
  assert.deepEqual(prepareVehicleChoice(manual,vehicle),manual);
  const stale={statusCode:409,code:"CONTRACT_VEHICLE_CHOICE_STALE"};
  assert.throws(()=>prepareVehicleChoice({...manual,corsaVehicleKey:undefined},vehicle),stale);
  for (const field of Object.keys(vehicle)) {
    assert.throws(()=>prepareVehicleChoice(manual,{...vehicle,[field]:"cambiato"}),stale);
  }
  for (const mode of ["none","auto-v1"] as const) {
    assert.ok(!("corsaVehicleKey" in prepareVehicleChoice({...manual,corsaBodyStyle:mode},vehicle)));
  }
});

test("Una nuova bozza parte in automatico. Lettura, storico, blocchi e modifica veicolo",async t=>{
  let record:Record<string,unknown>={};
  const base={id:"test-contract",status:"DRAFT",rentalTerms:null,rentalTermsRevision:0,issuedAt:null,
    signedAt:null,lastSentAt:null,booking:{vehicle,returnAt:new Date()}};
  let pending=false;
  const previous={findFirst:prisma.bookingContract.findFirst,update:prisma.bookingContract.update};
  const existingRequest=prisma.contractSigningRequest.findFirst;
  t.after(()=>{
    Object.assign(prisma.bookingContract,previous);
    prisma.contractSigningRequest.findFirst=existingRequest;
  });
  const lookup=async ({where}:{where:{tenantId:string}})=>{
    assert.equal(where.tenantId,"test-tenant"); return {...base,...record};
  };
  const writes=t.mock.fn(async ()=>assert.fail("Unexpected write"));
  Object.assign(prisma.bookingContract,{findFirst:lookup,update:writes});
  Object.assign(prisma.contractSigningRequest,{findFirst:async ()=>pending?{id:"pending"}:null});
  const read=()=>contractRentalDetailsService.read("test-tenant","test-booking");
  const fresh=await read();
  assert.equal(fresh.terms.corsaBodyStyle,"auto-v1");
  assert.equal(fresh.allowCompanyDefaults,true);
  assert.deepEqual(fresh.corsaVehicle,{brand:"Fiat",model:"Panda",plate:"QA012AA",key,stale:false});
  pending=true;
  assert.equal((await read()).terms.corsaBodyStyle,"none");
  pending=false;
  record={issuedAt:new Date()};
  assert.equal((await read()).terms.corsaBodyStyle,"none");
  record={rentalTerms:emptyRentalTerms(),rentalTermsRevision:1};
  assert.equal((await read()).terms.corsaBodyStyle,"none");
  record.rentalTerms={...emptyRentalTerms(),corsaBodyStyle:undefined};
  assert.equal((await read()).terms.corsaBodyStyle,undefined);
  record.rentalTerms=manual;
  assert.equal((await read()).terms.corsaBodyStyle,"citycar");
  record.booking={...base.booking,vehicle:{...vehicle,id:"vehicle02"}};
  const replaced=await read();
  assert.equal(replaced.terms.corsaBodyStyle,"none");
  assert.equal(replaced.corsaVehicle.stale,true);
  assert.equal(replaced.terms.corsaVehicleKey,undefined);
  assert.equal(manual.corsaVehicleKey,key);
  assert.equal(writes.mock.callCount(),0);
});
