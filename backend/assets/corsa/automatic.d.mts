export type BodyStyle = 'citycar'|'utilitaria'|'berlina'|'station'|'suv'|'crossover'|'coupe'|'cabriolet'|'monovolume'|'furgone'|'minibus'|'pickup';
export type CorsaSelection =
 | { status:"incomplete"|"unknown"|"ambiguous"; style:null; choices:BodyStyle[] }
 | { status:"match"; style:BodyStyle; choices:BodyStyle[] };
export function lookupCorsa(brand:unknown,model:unknown):CorsaSelection;
