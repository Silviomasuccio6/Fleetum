import type {BookingContract, Vehicle} from "@prisma/client";
import {createHash} from "node:crypto";
import {AppError} from "../../shared/errors/app-error.js";
import type {RentalTerms} from "./contract-rental-terms.js";

type Identity = Pick<Vehicle,"id"|"brand"|"model"|"plate">;
export function isNewRentalDraft(contract: BookingContract) {
  return contract.status === "DRAFT" && !contract.issuedAt && !contract.signedAt && !contract.lastSentAt
    && contract.rentalTerms === null && contract.rentalTermsRevision === 0;
}

// A concurrency check, never an authorization token. The vehicle is read from
// the tenant-scoped booking and checked again under the existing write lock.
export function corsaVehicleKey(vehicle: Identity) {
  return createHash("sha256").update(JSON.stringify([
    vehicle.id, vehicle.brand, vehicle.model, vehicle.plate
  ])).digest("hex");
}

export function prepareVehicleChoice(terms: RentalTerms, vehicle: Identity): RentalTerms {
  const {corsaVehicleKey: selectedKey, ...other}=terms;
  const mode=terms.corsaBodyStyle;
  if (!mode || mode==="none" || mode==="auto-v1") return other;
  const key=corsaVehicleKey(vehicle);
  if (selectedKey!==key) {
    throw new AppError("Verifica il veicolo attuale e seleziona di nuovo la sagoma prima di salvare.",409,"CONTRACT_VEHICLE_CHOICE_STALE");
  }
  return {...other,corsaVehicleKey:key};
}
