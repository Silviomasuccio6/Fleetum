/** Stable ids, no filesystem paths or model inference from pricing categories.
 * Bump the edition when replacing artwork. Signed copies keep their original bytes. */
export const corsaEdition = "01";
export const corsaStyles = {
  "citycar": "City car",
  "utilitaria": "Utilitaria",
  "berlina": "Berlina",
  "station": "Station wagon",
  "suv": "SUV",
  "crossover": "Crossover",
  "coupe": "Coupé",
  "cabriolet": "Cabriolet",
  "monovolume": "Monovolume",
  "furgone": "Furgone commerciale",
  "minibus": "Minibus nove posti",
  "pickup": "Pick-up"
} as const;
export type CorsaBodyStyle = keyof typeof corsaStyles;
export const corsaStyleIds = Object.keys(corsaStyles) as [CorsaBodyStyle, ...CorsaBodyStyle[]];
