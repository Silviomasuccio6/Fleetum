// Indicative silhouettes for the Italian fleet. Keep the auto-v1 catalogue
// stable for saved contracts. Publish a new version for revised assignments.
// Only explicit brand / model pairs are eligible. No free-text inference.
const catalogue = {
 citycar:{
  Fiat:"Panda|Panda 4x4|Panda Cross|Pandina|500|500e|500 Berlina|Nuova 500 Berlina",
  Abarth:"595|695",Hyundai:"i10",Kia:"Picanto",Renault:"Twingo",Volkswagen:"up|e-up",Toyota:"Aygo",
  Citroen:"C1",Peugeot:"108|107",Smart:"Fortwo Coupé|Forfour",Suzuki:"Alto",Seat:"Mii",Skoda:"Citigo"
 },
 utilitaria:{
  Fiat:"Punto|Grande Punto|Punto Evo",Lancia:"Ypsilon",Renault:"Clio|Clio 5 porte|Zoe",
  Toyota:"Yaris|Yaris 5 porte",Peugeot:"208|e-208|207 5 porte",Volkswagen:"Polo|Polo 5 porte",
  Ford:"Fiesta",Opel:"Corsa|Corsa-e",Citroen:"C3",Hyundai:"i20",Kia:"Rio",Dacia:"Sandero|Sandero Streetway",
  Nissan:"Micra",Seat:"Ibiza",Suzuki:"Swift",Audi:"A1|A1 Sportback",Mazda:"2|Mazda2",
  Skoda:"Fabia 5 porte",Honda:"Jazz",Mini:"Cooper 3 porte|Cooper 5 porte"
 },
 berlina:{
  Fiat:"Tipo 4 porte|Tipo Berlina|Tipo Sedan","Alfa Romeo":"Giulia",Tesla:"Model 3|Model S",
  BMW:"Serie 3 Berlina|Serie 5 Berlina|320d Berlina",Audi:"A3 Sedan|A4 Berlina|A6 Berlina",
  Mercedes:"Classe A Sedan|Classe C Berlina|Classe E Berlina",Volkswagen:"Passat Berlina|Jetta",
  Toyota:"Corolla Sedan|Camry",Ford:"Focus Sedan|Focus 4 porte",Mazda:"3 Sedan|Mazda3 Sedan",Volvo:"S60|S90"
 },
 station:{
  Fiat:"Tipo SW|Tipo Station Wagon|Tipo Stationwagon",Peugeot:"308 SW|e-308 SW|508 SW",
  Renault:"Clio Sporter|Megane Sporter|Megane Grandtour",Ford:"Focus SW|Focus Station Wagon|Focus Wagon|Mondeo SW",
  Volkswagen:"Golf Variant|Golf SW|Passat Variant|Passat SW",BMW:"Serie 3 Touring|320d Touring|Serie 5 Touring|520d Touring",
  Audi:"A4 Avant|A6 Avant",Mercedes:"Classe C Station Wagon|Classe C SW|Classe E Station Wagon|Classe E SW|CLA Shooting Brake",
  Skoda:"Octavia Wagon|Octavia Combi|Octavia SW|Fabia Wagon|Superb Wagon",Seat:"Leon Sportstourer|Leon ST",
  Opel:"Astra Sports Tourer|Astra SW",Toyota:"Corolla Touring Sports|Corolla TS",Kia:"Ceed SW|Ceed Sportswagon",
  Hyundai:"i30 Wagon",Volvo:"V60|V90"
 },
 suv:{
  Peugeot:"3008|E-3008|5008|E-5008",Jeep:"Renegade|Compass|Grand Cherokee",Toyota:"RAV4|RAV 4|Land Cruiser",
  Volkswagen:"Tiguan|Tiguan Allspace|Touareg",Hyundai:"Tucson|Santa Fe",Kia:"Sportage|Sorento",Nissan:"X-Trail",
  Renault:"Austral|Koleos",Skoda:"Karoq|Kodiaq",Seat:"Ateca|Tarraco","Alfa Romeo":"Stelvio|Tonale",Ford:"Kuga",
  "Land Rover":"Discovery|Discovery Sport|Range Rover Evoque",Dacia:"Duster|Bigster",
  Audi:"Q3|Q5|Q7|Q8",BMW:"X1|X3|X5|X7",Mercedes:"GLA|GLB|GLC|GLE",Tesla:"Model Y|Model X",
  Volvo:"XC40|XC60|XC90",Mazda:"CX-5"
 },
 crossover:{
  Fiat:"500X|500 X|600|600e|Grande Panda|Tipo Cross",Renault:"Captur|Arkana|Symbioz",
  Toyota:"Aygo X|Yaris Cross|C-HR|Corolla Cross",Nissan:"Qashqai|Juke",Volkswagen:"T-Cross|Taigo|T-Roc SUV",
  Ford:"Puma|Puma Gen E",Peugeot:"2008|e-2008",Hyundai:"Kona|Bayon",Kia:"Stonic|Niro|XCeed",
  Jeep:"Avenger",Seat:"Arona",Dacia:"Sandero Stepway",Suzuki:"Vitara|S-Cross",Citroen:"C3 Aircross|C5 Aircross",
  Opel:"Mokka|Crossland",Skoda:"Kamiq",Mini:"Countryman","Alfa Romeo":"Junior",Audi:"Q2",Mazda:"CX-30",Cupra:"Formentor"
 },
 coupe:{
  BMW:"420i Coupé|Serie 4 Coupé|Serie 2 Coupé|M2|M4 Coupé",Audi:"A5 Coupé|TT Coupé",
  Toyota:"GR86|GR Supra",Porsche:"911 Coupé|718 Cayman",Ford:"Mustang Fastback|Mustang Coupé"
 },
 cabriolet:{
  Fiat:"500C|500 C|500 Cabrio|500e Cabrio|500 Cabriolet|124 Spider",Abarth:"595C|695C",Mazda:"MX-5|MX5",
  Mini:"Cabrio|Cooper Cabrio",Volkswagen:"T-Roc Cabriolet|T-Roc Cabrio|Golf Cabriolet",
  BMW:"Serie 4 Cabrio|420i Cabrio|Z4",Audi:"A5 Cabriolet|TT Roadster",Smart:"Fortwo Cabrio",
  Ford:"Mustang Convertible",Porsche:"911 Cabriolet|718 Boxster"
 },
 monovolume:{
  Fiat:"500L|500 L|500L Living|500L Cross",Volkswagen:"Touran|Sharan",
  Citroen:"C4 Picasso|Grand C4 Picasso|Grand C4 SpaceTourer",Ford:"C-Max|S-Max|Galaxy",
  Renault:"Scenic|Grand Scenic",Seat:"Alhambra",BMW:"Serie 2 Active Tourer|Serie 2 Gran Tourer",
  Opel:"Zafira Tourer",Mercedes:"Classe B"
 },
 furgone:{
  Fiat:"Ducato Furgone|Ducato Van|Doblò Cargo|Doblò Van|Fiorino Cargo|Scudo Furgone",
  Ford:"Transit Van|Transit Furgone|Transit Custom Van|Transit Custom Furgone|Transit Connect Van|Transit Courier Van",
  Volkswagen:"Transporter Furgone|Transporter Van|Caddy Cargo|Crafter Furgone",Mercedes:"Vito Furgone|Sprinter Furgone|Citan Furgone",
  Peugeot:"Boxer Furgone|Expert Furgone|Partner Van",Renault:"Trafic Van|Trafic Furgone|Master Furgone|Kangoo Van|Kangoo Express",
  Citroen:"Jumper Furgone|Jumpy Furgone|Berlingo Van",Opel:"Vivaro Furgone|Movano Furgone|Combo Cargo",
  Iveco:"Daily Furgone|Daily Van",Toyota:"Proace Van"
 },
 minibus:{
  Fiat:"Ducato 9 posti|Scudo 9 posti|Talento 9 posti|Ulysse 9 posti",Volkswagen:"Transporter 9 posti|Caravelle 9 posti",
  Ford:"Tourneo Custom 9 posti|Transit Custom 9 posti|Transit Custom Kombi 9 posti|Transit Custom Combi 9 posti|Transit 9 posti",
  Renault:"Trafic 9 posti|Trafic Combi 9 posti|Trafic Passenger 9 posti|Master 9 posti",
  Mercedes:"Vito 9 posti|Vito Tourer 9 posti|Sprinter 9 posti",Opel:"Vivaro 9 posti|Zafira Life 9 posti",
  Peugeot:"Traveller 9 posti|Expert 9 posti",Toyota:"Proace Verso 9 posti",Citroen:"SpaceTourer 9 posti"
 },
 pickup:{
  Toyota:"Hilux|Hilux Double Cab",Ford:"Ranger|Ranger Raptor|Ranger Double Cab",Volkswagen:"Amarok",
  Nissan:"Navara",Isuzu:"D-Max",Mitsubishi:"L200",Fiat:"Fullback",Jeep:"Gladiator"
 },
 // Multiple styles: offer choices, never print the first one by default.
 "berlina station":{
  Fiat:"Tipo",Ford:"Focus|Mondeo",Volkswagen:"Passat",BMW:"Serie 3|Serie 5|320d|520d",Mercedes:"Classe C|Classe E",
  Audi:"A4|A6",Peugeot:"308|508",Toyota:"Corolla",Skoda:"Octavia|Superb",Opel:"Astra",Seat:"Leon",Kia:"Ceed"
 },
 "utilitaria station":{Skoda:"Fabia"},
 "furgone minibus":{
  Fiat:"Ducato|Scudo|Talento",Ford:"Transit|Transit Custom",Volkswagen:"Transporter",Renault:"Trafic|Master",
  Opel:"Vivaro|Movano",Mercedes:"Vito|Sprinter",Peugeot:"Boxer|Expert",Citroen:"Jumpy|Jumper"
 },
 "furgone monovolume":{Fiat:"Doblò",Renault:"Kangoo",Citroen:"Berlingo",Volkswagen:"Caddy",Opel:"Combo"},
 "coupe cabriolet":{Audi:"TT",BMW:"420i|Serie 4",Ford:"Mustang",Porsche:"911"},
 "citycar cabriolet":{Smart:"Fortwo"},"crossover cabriolet":{Volkswagen:"T-Roc"},
 "berlina utilitaria":{Audi:"A3",Mercedes:"Classe A"},"berlina station cabriolet":{Volkswagen:"Golf"}
};

const aliases = new Map([
 ["vw","volkswagen"],["volks wagen","volkswagen"],["volkswagen vw","volkswagen"],
 ["mercedes benz","mercedes"],["mercedesbenz","mercedes"],["mb","mercedes"],["alfa","alfa romeo"],
 ["alfaromeo","alfa romeo"],["fiat professional","fiat"],["ford pro","ford"],["bmw mini","mini"],["landrover","land rover"]
]);
function normalize(value) {
 if(typeof value !== "string" || value.length > 200) return "";
 return value.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase()
   .replace(/[’']/g,"").replace(/(\d)[.,](\d)/g,"$1.$2")
   .replace(/[-‐‑–—_]/g," ").replace(/\s+/g," ").trim();
}

const index = new Map();
for (const [ids,brands] of Object.entries(catalogue)) {
 const choices = Object.freeze(ids.split(" "));
 for (const [make, names] of Object.entries(brands)) {
   const brand=normalize(make);
   if (!index.has(brand)) index.set(brand, new Map());
   const entries=index.get(brand);
   for(const name of names.split("|")) {
     const key=normalize(name);
     if(entries.has(key))throw new Error("Duplicate Corsa model "+brand+" "+key);
     entries.set(key,choices);
   }
 }
}

// Only discard recognised engine or trim tokens after an exact name.
// Unknown words and conflicting body descriptions must not match.
const trim = /^(?:hybrid|ibrida|ibrido|elettrica|elettrico|electric|ev|hev|phev|mhev|plug|in|full|mild|e|tech|power|puretech|bluehdi|multijet|mjet|mj|tce|dci|tdi|tsi|tfsi|tdci|ecoblue|ecoboost|diesel|benzina|gpl|metano|bifuel|awd|fwd|4wd|4x4|4xe|dsg|edc|automatico|automatica|automatic|auto|cv|hp|kw|line|gt|allure|active|business|intens|st|titanium|style|lounge|life|urban|comfort|premium|plus|sport|long|range|performance|standard|base|\d\.\d|[1-9]\d{1,2}(?:cv|hp|kw))$/;
function knownSuffix(tokens) {
 return tokens.length <= 12 && tokens.every((token,i)=>trim.test(token) ||
   (/^[1-9]\d{1,2}$/.test(token) && /^(cv|kw|hp)$/.test(tokens[i+1]||"")));
}
const missing = status => ({status,style:null,choices:[]});
export function lookupCorsa(brand,model) {
 const make=normalize(brand);
 let name=normalize(model);
 if(!make || !name) return missing("incomplete");
 const canonical=aliases.get(make) ?? make;
 const entries=index.get(canonical);
 if(!entries) return missing("unknown");
 const prefixes=[canonical,make,...[...aliases].filter(([,target])=>target===canonical).map(([source])=>source)];
 const repeated=prefixes.sort((a,b)=>b.length-a.length).find(value=>name.startsWith(value+" "));
 if(repeated) name=name.slice(repeated.length+1);
 name=name.replace(/\b9p(?:osti)?\b/g,"9 posti").replace(/\bs\.w\.?(?=\s|$)/g,"sw");
 const tokens=name.split(" ");
 for(let n=tokens.length; n>0; n--) {
   const choices=entries.get(tokens.slice(0,n).join(" "));
   if(!choices) continue;
   if(!knownSuffix(tokens.slice(n))) break;
   return choices.length === 1 ? {status:"match",style:choices[0],choices:[...choices]}
     : {status:"ambiguous",style:null,choices:[...choices]};
 }
 return missing("unknown");
}
