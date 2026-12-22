import { lookupCorsa } from "../../../assets/corsa/automatic.mjs";
import { formatContractDateTime } from "./contract-date-time.js";
import { corsaStyles, corsaEdition } from "./corsa-body-styles.js";
import {rentalTermsSchema,rentalTermLabels} from "./contract-rental-terms.js";
import {contractPdfFonts,CONTRACT_PDF_LAYOUT} from "./contract-pdf-fonts.js";
import {AppError} from "../../shared/errors/app-error.js";
import fs from "node:fs/promises";
import path from "node:path";
import { PDFDocument, PDFName, PDFNumber, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { storageProvider } from "../../infrastructure/storage/storage-provider.js";

type ContractBranding = {
  companyName?: string | null;
  companyAddress?: string | null;
  companyVat?: string | null;
  companyEmail?: string | null;
  companyPhone?: string | null;
  logoFilePath?: string | null;
  logoFileName?: string | null;
  brandPrimary?: string | null;
  brandAccent?: string | null;
  brandFont?: string | null;
};

export type EnterpriseContractPdfInput = {
  contract: {
    issuedAt?: Date | string | null;
    documentRevision?: number;
    rentalTerms?: unknown;
    corsaDraftAuto?: boolean;
    corsaVehicleKey?: string;
    drivers?: NonNullable<EnterpriseContractPdfInput["booking"]["customer"]>[];
    title: string;
    content: string;
    status?: string | null;
    templateVersion?: number | null;
    emailTo?: string | null;
    createdAt?: Date | string | null;
    updatedAt?: Date | string | null;
    lastSentAt?: Date | string | null;
    signedAt?: Date | string | null;
    latestDelivery?: {
      channel?: string | null;
      recipient?: string | null;
      status?: string | null;
      sentAt?: Date | string | null;
      createdAt?: Date | string | null;
      errorMessage?: string | null;
    } | null;
    signatureFilePath?: string | null;
    signatureMimeType?: string | null;
    signatureSizeBytes?: number | null;
  };
  booking: {
    code: string;
    status: string;
    contractStatus: string;
    customerName: string;
    customerEmail?: string | null;
    customerPhone?: string | null;
    customerDocument?: string | null;
    pickupAt: Date;
    returnAt: Date;
    pickupLocation?: string | null;
    returnLocation?: string | null;
    pickupKm?: number | null;
    returnKm?: number | null;
    expectedTotal?: number | null;
    finalTotal?: number | null;
    priceAgreement?: unknown;
    collections?: {recordedAt:Date|string;receivedCents:number;outstandingCents:number|null;creditCents:number;state:string};
    contractSignedAt?: Date | string | null;
    vehicle?: {
      plate?: string | null;
      brand?: string | null;
      model?: string | null;
    } | null;
    customer?: {
      customerType?: string | null;
      firstName?: string | null;
      lastName?: string | null;
      email?: string | null;
      phone?: string | null;
      drivingLicenseNumber?: string | null;
      drivingLicenseIssuedAt?: Date | string | null;
      drivingLicenseExpiresAt?: Date | string | null;
      drivingLicenseAuthority?: string | null;
      drivingLicenseCategory?: string | null;
      taxCode?: string | null;
      dateOfBirth?: Date | string | null;
      placeOfBirth?: string | null;
      nationality?: string | null;
      documentType?: string | null;
      documentNumber?: string | null;
      documentIssuedAt?: Date | string | null;
      documentExpiresAt?: Date | string | null;
      documentAuthority?: string | null;
      residenceAddress?: string | null;
      companyName?: string | null;
      companyLegalForm?: string | null;
      companyVatNumber?: string | null;
      companyTaxCode?: string | null;
      companyLegalAddress?: string | null;
      companyPec?: string | null;
      companySdi?: string | null;
      companyRea?: string | null;
      legalRepFirstName?: string | null;
      legalRepLastName?: string | null;
      legalRepTaxCode?: string | null;
      legalRepRole?: string | null;
      legalRepEmail?: string | null;
      legalRepPhone?: string | null;
    } | null;
    pricingSnapshot?: {
      priceListName?: string | null;
      pricePackageName?: string | null;
      extraKmPolicyName?: string | null;
      baseRateUnit?: string | null;
      baseRateAmount?: number | null;
      vatRate?: number | null;
      discountPercent?: number | null;
      hourOverflowRule?: string | null;
      estimatedKm?: number | null;
      actualKm?: number | null;
      includedKmTotal?: number | null;
      extraKmEstimated?: number | null;
      extraKmActual?: number | null;
      extraKmEstimatedCost?: number | null;
      extraKmActualCost?: number | null;
      daysCharged?: number | null;
      expectedSubtotal?: number | null;
      expectedTaxAmount?: number | null;
      expectedTotal?: number | null;
      finalSubtotal?: number | null;
      finalTaxAmount?: number | null;
      finalTotal?: number | null;
      notes?: string | null;
    } | null;
  };
  branding?: ContractBranding | null;
};

type InfoItem = { label: string; value: string; emphasize?: boolean };

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN_X = 42;
const MARGIN_BOTTOM = 54;

const BASE_RATE_UNIT_LABELS: Record<string, string> = {
  DAILY: "Giornaliera",
  WEEKLY: "Settimanale",
  MONTHLY: "Mensile"
};

const asText = (value?: string | null, fallback: string | null = "-") => {
  const normalized = String(value ?? "").replace(/\s+/g, " ").trim();
  return normalized || String(fallback ?? "-");
};

const safeDate = (value?: Date | string | null) => {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const formatDate = (value?: Date | string | null) => {
  const parsed = safeDate(value);
  if (!parsed) return "-";
  return parsed.toLocaleDateString("it-IT",{timeZone:"Europe/Rome"});
};

const formatMoney = (value?: number | null) => {
  if (typeof value !== "number" || Number.isNaN(value)) return "-";
  return `${new Intl.NumberFormat("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)} EUR`;
};

const formatNumber = (value?: number | null, digits = 0) => {
  if (typeof value !== "number" || Number.isNaN(value)) return "-";
  return new Intl.NumberFormat("it-IT", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
};

const sanitizeHex = (value?: string | null, fallback = "#21375d") => {
  const normalized = String(value ?? "").trim();
  return /^#[0-9a-fA-F]{6}$/.test(normalized) ? normalized : fallback;
};

const hexToRgb = (hex: string) => {
  const value = sanitizeHex(hex).slice(1);
  return rgb(
    parseInt(value.slice(0, 2), 16) / 255,
    parseInt(value.slice(2, 4), 16) / 255,
    parseInt(value.slice(4, 6), 16) / 255
  );
};

const labelOf = (dictionary: Record<string, string>, raw?: string | null) => {
  const key = String(raw ?? "").trim().toUpperCase();
  if (!key) return "-";
  return dictionary[key] ?? key.replace(/_/g, " ");
};

const wrapLines = (text: string, maxWidth: number, font: PDFFont, fontSize: number) => {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return [""];
  const words = normalized.split(" ");
  const lines: string[] = [];
  let current = "";
  const chunks=words.flatMap(word=>{
    const result:string[]=[];let part="";
    for(const char of word){if(part&&font.widthOfTextAtSize(part+char,fontSize)>maxWidth){result.push(part);part=char;}else part+=char;}
    if(part)result.push(part);return result;
  });
  for (const word of chunks) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) lines.push(current);
    current = word;
  }
  if (current) lines.push(current);
  return lines;
};

const maybeEmbedStoredImage = async (pdfDoc: PDFDocument, storageKey?: string | null): Promise<PDFImage | null> => {
  if (!storageKey) return null;
  try {
    const image = await storageProvider.read(storageKey);
    const extension = path.extname(storageKey).toLowerCase();
    if (extension === ".png") return await pdfDoc.embedPng(image);
    if (extension === ".jpg" || extension === ".jpeg") return await pdfDoc.embedJpg(image);
    return null;
  } catch {
    return null;
  }
};

const maybeEmbedFirstExistingImage = async (pdfDoc: PDFDocument, candidates: string[]): Promise<PDFImage | null> => {
  for (const candidate of candidates) {
    try {
      const absolutePath = path.resolve(process.cwd(), candidate);
      const image = await fs.readFile(absolutePath);
      const extension = path.extname(candidate).toLowerCase();
      if (extension === ".png") return pdfDoc.embedPng(image);
      if (extension === ".jpg" || extension === ".jpeg") return pdfDoc.embedJpg(image);
    } catch {
      // Try the next known brand asset path.
    }
  }
  return null;
};

const fullCustomerName = (input: EnterpriseContractPdfInput["booking"]) => {
  const first = asText(input.customer?.firstName, "");
  const last = asText(input.customer?.lastName, "");
  return `${first} ${last}`.trim() || asText(input.customerName);
};

const isCorporateCustomer = (input: EnterpriseContractPdfInput["booking"]) =>
  input.customer?.customerType === "PERSONA_GIURIDICA";

const kmTravelled = (pickupKm?: number | null, returnKm?: number | null) => {
  if (typeof pickupKm !== "number" || typeof returnKm !== "number") return null;
  const diff = returnKm - pickupKm;
  return diff >= 0 ? diff : null;
};

const rentalDurationText = (pickupAt: Date | string, returnAt: Date | string) => {
  const pickup = safeDate(pickupAt);
  const dropoff = safeDate(returnAt);
  if (!pickup || !dropoff) return "-";
  const diffMs = Math.max(0, dropoff.getTime() - pickup.getTime());
  const hours = diffMs / (1000 * 60 * 60);
  const days = hours / 24;
  if (Number.isInteger(days)) {
    return formatNumber(days) + (days === 1 ? " giorno" : " giorni") + " · " + formatNumber(hours) + " ore";
  }
  return `${formatNumber(days, 2)} gg · ${formatNumber(hours, 1)} h`;
};

const normalizeMultiline = (content: string) =>
  content
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n");

const compactJoin = (...values: Array<string | null | undefined>) =>
  values
    .map((value) => asText(value, ""))
    .filter(Boolean)
    .join(" · ");

export const EMAIL_CONTRACT_LAYOUT = CONTRACT_PDF_LAYOUT + " / email OTP";
export const IN_PERSON_CONTRACT_LAYOUT = CONTRACT_PDF_LAYOUT + " / in person";
const inPersonTop = PDFName.of("FleetumInPersonTop");
const otpTop = PDFName.of("FleetumOtpTop");
const clientX = MARGIN_X + 225;
const operatorX = MARGIN_X + 390;
const signatureHeight = 110;

/** Fill only the reserved space on a copy of the exact document shown to the signer. */
function customerField(pdf: PDFDocument, marker: PDFName) {
  const page = pdf.getPages().at(-1);
  const position = page?.node.get(marker);
  const top = position instanceof PDFNumber ? position.asNumber() : NaN;
  if (!page || !Number.isFinite(top) || top < MARGIN_BOTTOM + signatureHeight ||
      top > page.getHeight() - 32 || page.getWidth() !== PAGE_W || page.getHeight() !== PAGE_H) {
    throw new AppError("Riquadro della firma cliente non disponibile.", 409, "CONTRACT_SIGNATURE_FIELD_INVALID");
  }
  return { page, top };
}

const confirmationTime = (signedAt: Date) => new Intl.DateTimeFormat("it-IT", {
  day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Rome",
  hour: "2-digit", minute: "2-digit", second: "2-digit"
}).format(signedAt);

export async function fillCustomerInPersonField(pdf: PDFDocument, png: Buffer, signedAt: Date) {
  const { page, top } = customerField(pdf, inPersonTop);
  const { regular, bold } = await contractPdfFonts(pdf);
  const image = await pdf.embedPng(png);
  const size = image.scaleToFit(132, 43);
  page.drawImage(image, {
    x: clientX + (132 - size.width) / 2, y: top - 75 + (43 - size.height) / 2, ...size
  });
  page.drawText(confirmationTime(signedAt), {
    x: MARGIN_X + 16, y: top - 53, font: regular, size: 10, color: hexToRgb("#1f3763")
  });
  page.drawText("Firmato in presenza", {
    x: clientX, y: top - 92, font: bold, size: 8.5, color: hexToRgb("#116654")
  });
  page.node.delete(inPersonTop);
}

export async function fillCustomerOtpField(pdf: PDFDocument, signerName: string, signedAt: Date) {
  const { page, top } = customerField(pdf, otpTop);
  if (!signerName.trim()) throw new AppError("Firmatario mancante.", 409, "CONTRACT_SIGNATURE_FIELD_INVALID");
  const { regular, bold, validate } = await contractPdfFonts(pdf);
  validate(signerName);
  const ink = hexToRgb("#1f3763");
  const accent = hexToRgb("#116654");
  // Leave clearance on both sides of the divider in the operator's column.
  const width = operatorX - clientX - 28;
  let size = 10.5;
  let lines = wrapLines(signerName, width, bold, size);
  if (lines.length > 2) {
    size = 8.5;
    lines = wrapLines(signerName, width, bold, size);
  }
  // Never clip an identity or let it run into the operator's field.
  if (lines.length > 3) lines = ["Nome completo in allegato"];
  const localTime = confirmationTime(signedAt);
  page.drawText(localTime, { x: MARGIN_X + 16, y: top - 53, font: regular, size: 10, color: ink });
  lines.forEach((line, index) => {
    page.drawText(line, { x: clientX, y: top - 53 - 11 * index, font: bold, size, color: ink });
  });
  const labelY = top - 69 - 11 * (lines.length - 1);
  page.drawLine({start:{x:clientX,y:labelY+3},end:{x:clientX+3,y:labelY},thickness:1.3,color:accent});
  page.drawLine({start:{x:clientX+3,y:labelY},end:{x:clientX+9,y:labelY+7},thickness:1.3,color:accent});
  page.drawText("Firmato con OTP via email", { x: clientX + 14, y: labelY, font: bold, size: 8.5, color: accent });
  page.node.delete(otpTop);
}

export const buildEnterpriseContractPdf = async (
  input: EnterpriseContractPdfInput,
  { emailSigning = false, inPersonSigning = false }: { emailSigning?: boolean; inPersonSigning?: boolean } = {}
): Promise<Buffer> => {
  if (emailSigning && inPersonSigning) throw new AppError("Scegli una sola modalità di firma.", 409, "CONTRACT_SIGNATURE_FIELD_INVALID");
  const digitalField = emailSigning || inPersonSigning;
  const requestedPrimary=sanitizeHex(input.branding?.brandPrimary,"#1f3763");
  const linear=(value:number)=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4;
  const components=[1,3,5].map(offset=>linear(parseInt(requestedPrimary.slice(offset,offset+2),16)/255));
  const luminance=.2126*components[0]+.7152*components[1]+.0722*components[2];
  // Print on white paper: a tenant's light brand colour must never hide contract text.
  const primaryHex=1.05/(luminance+.05)>=4.5?requestedPrimary:"#1f3763";
  const accentHex = sanitizeHex(input.branding?.brandAccent, "#5b8bd9");
  const pdfDoc = await PDFDocument.create();
  const {regular:regularFont,bold:boldFont,validate}=await contractPdfFonts(pdfDoc);
  validate(input);
  pdfDoc.setSubject(emailSigning ? EMAIL_CONTRACT_LAYOUT : inPersonSigning ? IN_PERSON_CONTRACT_LAYOUT : CONTRACT_PDF_LAYOUT);

  const companyName = asText(input.branding?.companyName, "Locatore da compilare");
  const companyAddress = asText(input.branding?.companyAddress, "Indirizzo da compilare");
  const companyVat = asText(input.branding?.companyVat, "P.IVA / CF da compilare");
  const companyEmail = asText(input.branding?.companyEmail, "Email da compilare");
  const companyPhone = asText(input.branding?.companyPhone, "Telefono da compilare");

  pdfDoc.setTitle(input.contract.title);
  pdfDoc.setAuthor(companyName);
  const contentWidth = PAGE_W - 2 * MARGIN_X;
  const right = PAGE_W - MARGIN_X;
  const middle = PAGE_W / 2;
  const gap = 24;
  const primary = hexToRgb(primaryHex);
  const accent = hexToRgb(accentHex);
  const ink = hexToRgb("#131e30");
  const cobalt = hexToRgb("#1148d6");
  const snow = hexToRgb("#f8faff");
  const muted = hexToRgb("#475c71");
  const lineColor = hexToRgb("#c7d2dc");
  const wash = hexToRgb("#eef3fc");
  const fleetumMark = await maybeEmbedFirstExistingImage(pdfDoc, [
    "../frontend/public/brand/fleetum-favicon.png", "frontend/public/brand/fleetum-favicon.png", "../../frontend/public/brand/fleetum-favicon.png"
  ]);
  const signatureImage = await maybeEmbedStoredImage(pdfDoc, input.contract.signatureFilePath);
  const companyLogo = await maybeEmbedStoredImage(pdfDoc, input.branding?.logoFilePath);
  const signedAt = input.contract.signedAt ?? input.booking.contractSignedAt;
  const issued = Boolean(input.contract.issuedAt || signedAt);
  const state = signedAt ? "Firma registrata" : issued ? (emailSigning ? "Firma via OTP" : inPersonSigning ? "Firma in presenza" : "Da sottoscrivere") : "BOZZA - NON EMESSO";
  const revision = "Revisione " + ((input.contract.documentRevision ?? 0) + 1);
  const code = asText(input.booking.code);
  const taxId = /^\d+$/.test(companyVat) ? "P.IVA " + companyVat : companyVat;
  const plate = asText(input.booking.vehicle?.plate);
  const titleLines = wrapLines(asText(input.contract.title, "Contratto di noleggio"), contentWidth, regularFont, 10);
  if (titleLines.length > 12) {
    throw new AppError("Il titolo del contratto è troppo lungo. Riducilo prima di generare il PDF.", 422, "CONTRACT_PDF_TITLE_TOO_LONG");
  }

  let page = pdfDoc.addPage([PAGE_W, PAGE_H]);
  let cursorY = PAGE_H - 36;
  const text = (value: string, x: number, y: number, size = 10, font = regularFont, color = ink) =>
    page.drawText(value, { x, y, size, font, color });
  const flushRight = (value: string, x: number, y: number, size: number, font = regularFont, color = ink) =>
    text(value, x - font.widthOfTextAtSize(value, size), y, size, font, color);
  const rule = (x: number, y: number, endX: number, endY = y, color = lineColor, thickness = 0.6) =>
    page.drawLine({ start: { x, y }, end: { x: endX, y: endY }, color, thickness });
  const stripe = (height: number) => {
    page.drawRectangle({ x: MARGIN_X, y: cursorY - height, width: contentWidth, height, color: wash });
    rule(MARGIN_X + 1.4, cursorY, MARGIN_X + 1.4, cursorY - height, accent, 2.8);
  };
  // Only abbreviate running furniture. The body prints each full value.
  const running = (value: string, width: number, size: number, font = regularFont) => {
    if (font.widthOfTextAtSize(value, size) <= width) return value;
    let prefix = "";
    for (const char of value) {
      if (font.widthOfTextAtSize(prefix + char + "…", size) > width) break;
      prefix += char;
    }
    return prefix + "…";
  };
  const topRule = (y: number) => {
    rule(MARGIN_X, y, right, y, primary, 1);
    rule(MARGIN_X, y, MARGIN_X + 46, y, accent, 2.8);
  };
  const newPage = () => {
    if (pdfDoc.getPageCount() >= 40) {
      throw new AppError("Il contratto supera 40 pagine. Verifica le condizioni prima di emetterlo.", 422, "CONTRACT_PDF_TOO_MANY_PAGES");
    }
    page = pdfDoc.addPage([PAGE_W, PAGE_H]);
    const baseline = PAGE_H - 43;
    text(running(companyName, 215, 11, boldFont), MARGIN_X, baseline, 11, boldFont, primary);
    const ref = issued ? "Contratto " + code + "  /  " + plate + "  /  " + revision : state + "  /  " + code;
    flushRight(running(ref, 282, 9), right, baseline, 9, regularFont, muted);
    topRule(baseline - 13);
    cursorY = baseline - 32;
  };
  const footers = () => {
    // Shorten the running name first. Never print part of a tax identifier.
    const suffix = " · " + taxId;
    const nameWidth = 192 - regularFont.widthOfTextAtSize(suffix, 8);
    const footerIdentity = nameWidth >= 28
      ? running(companyName, nameWidth, 8) + suffix
      : regularFont.widthOfTextAtSize(taxId, 8) <= 192
        ? taxId
        : running(companyName, 192, 8);
    const pages = pdfDoc.getPages();
    pages.forEach((current, i) => {
      page = current;
      rule(MARGIN_X, 41, right);
      text(footerIdentity, MARGIN_X, 25, 8, regularFont, muted);
      const poweredBy = "Powered by Fleetum";
      const logoX = middle - regularFont.widthOfTextAtSize(poweredBy, 7.8) / 2;
      if (fleetumMark) {
        const size = fleetumMark.scaleToFit(11, 11);
        page.drawImage(fleetumMark, { x: logoX - 10, y: 22.5, ...size });
      }
      text(poweredBy, logoX + 5, 25, 7.8, regularFont, muted);
      flushRight("Contratto - pagina " + (i + 1) + " di " + pages.length, right, 25, 8.3, boldFont, primary);
    });
  };
  const reference = "Prenotazione " + code;
  const fullReferenceInBody = boldFont.widthOfTextAtSize(reference, 12) > 210;
  const letterhead = () => {
    const logo = companyLogo?.scaleToFit(76, 33);
    if (companyLogo && logo) {
      page.drawImage(companyLogo, { x: MARGIN_X, y: cursorY - 16 - logo.height / 2, ...logo });
    }
    const offset = logo ? logo.width + 10 : 0;
    text(running(companyName, 289 - offset, 15, boldFont), MARGIN_X + offset, cursorY - 14, 15, boldFont, primary);
    text(running(taxId, 289 - offset, 9), MARGIN_X + offset, cursorY - 29, 9, regularFont, muted);
    const versions = revision + (input.contract.templateVersion ? "   /   Modello v" + input.contract.templateVersion : "");
    flushRight(running(reference, 210, 12, boldFont), right, cursorY - 14, 12, boldFont, primary);
    flushRight(versions, right, cursorY - 29, 9, regularFont, muted);
    topRule(cursorY - 39);
    text("CONTRATTO DI NOLEGGIO", MARGIN_X, cursorY - 73, 24.5, boldFont, ink);
    flushRight(state, right, cursorY - 71, 10.5, boldFont, issued ? cobalt : hexToRgb("#822d1f"));
    const issue = input.contract.issuedAt ? "Emesso il " + formatContractDateTime(input.contract.issuedAt) : "";
    const inline = titleLines.length === 1 && regularFont.widthOfTextAtSize(titleLines[0], 10) < contentWidth - 151;
    cursorY -= 91;
    if (issue && inline) flushRight(issue, right, cursorY, 9.2, regularFont, muted);
    for (const line of [...titleLines, ...(!inline && issue ? [issue] : [])]) {
      text(line, MARGIN_X, cursorY, 10, regularFont, muted);
      cursorY -= 14;
    }
    cursorY -= 10;
  };

  // Measure each row before painting it. Repeat the section heading when an
  // address, a table row or a condition continues on a subsequent sheet.
  type Row = { height: number; paint: () => void };
  const space = () => cursorY - MARGIN_BOTTOM;
  const sheet = PAGE_H - 75 - MARGIN_BOTTOM;
  const sum = (rows: { height: number }[]) => rows.reduce((height, row) => height + row.height, 0);
  let sectionNumber = 0;
  const headingHeight = 24;
  const heading = (title: string, continued = false) => {
    const y = cursorY - 11;
    const label = title.toUpperCase() + (continued ? "  /  SEGUE" : "");
    for (const offset of [2, 8]) rule(MARGIN_X + offset, y - 1, MARGIN_X + offset + 4, y + 9, cobalt, 3.2);
    text(String(sectionNumber).padStart(2, "0"), MARGIN_X + 18, y, 10.3, boldFont, cobalt);
    text(label, MARGIN_X + 39, y, 10.3, boldFont, ink);
    const start = MARGIN_X + 50 + boldFont.widthOfTextAtSize(label, 10.3);
    if (start < right) rule(start, y + 3.5, right, y + 3.5);
    cursorY -= headingHeight;
  };
  const section = (title: string, rows: Row[], tableHead?: Row) => {
    if (!rows.length) return;
    const header = headingHeight + (tableHead?.height ?? 0);
    const start = (continued: boolean) => {
      heading(title, continued);
      if (tableHead) {
        tableHead.paint();
        cursorY -= tableHead.height;
      }
    };
    sectionNumber++;
    const height = sum(rows);
    if (space() < header + (height <= 170 ? height : rows[0].height)) newPage();
    start(false);
    rows.forEach(row => {
      if (space() < row.height) {
        newPage();
        start(true);
      }
      row.paint();
      cursorY -= row.height;
    });
    cursorY -= 16;
  };
  type Cell = {
    value: string; x: number; width: number; size?: number; font?: PDFFont;
    color?: ReturnType<typeof hexToRgb>; alignEnd?: boolean;
  };
  const tableRow = (cells: Cell[], highlighted = false, padding = 5, leading = 12.5): Row[] => {
    const columns = cells.map(({ value, font = regularFont, size = 9.7, ...options }) => ({
      ...options, font, size, lines: wrapLines(asText(value), options.width, font, size)
    }));
    const rows: Row[] = [];
    const length = Math.max(...columns.map(column => column.lines.length));
    for (let offset = 0; offset < length; offset += 22) {
      const count = Math.min(22, length - offset);
      const height = count * leading + padding * 2;
      rows.push({ height, paint() {
        if (highlighted) stripe(height);
        columns.forEach(({ lines, x, width, size, font, color, alignEnd }) => {
          lines.slice(offset, offset + count).forEach((line, i) => {
            const y = cursorY - padding - leading + 3 - i * leading;
            if (alignEnd) flushRight(line, x + width, y, size, font, color);
            else text(line, x, y, size, font, color);
          });
        });
        rule(MARGIN_X, cursorY - height, right);
      } });
    }
    return rows;
  };
  const detail = ({ label, value, emphasize }: InfoItem, labelWidth = 158) => tableRow([
    { value: label, x: MARGIN_X, width: labelWidth - 10, font: boldFont, size: 9.1, color: muted },
    { value, x: MARGIN_X + labelWidth, width: contentWidth - labelWidth, font: emphasize ? boldFont : regularFont }
  ], false, 4);
  const fields = (items: (InfoItem | undefined)[], size = 10, padding = 9): Row[] => {
    const columns = 2;
    const leading = size + 3;
    const rows: Row[] = [];
    for (let index = 0; index < items.length; index += columns) {
      const batch = items.slice(index, index + columns);
      const width = (contentWidth + gap) / batch.length - gap;
      const cells = batch.map(item => {
        const font = item?.emphasize ? boldFont : regularFont;
        return { label: item?.label, font, lines: item ? wrapLines(asText(item.value), width, font, size) : [] };
      });
      const length = Math.max(...cells.map(cell => cell.lines.length));
      for (let offset = 0; offset < length; offset += 22) {
        const count = Math.min(22, length - offset);
        rows.push({ height: 13 + padding + count * leading, paint() {
          cells.forEach(({ label, font, lines }, column) => {
            if (!label || lines.length <= offset) return;
            const x = MARGIN_X + column * (width + gap);
            text(label, x, cursorY - 9, 8.7, boldFont, muted);
            lines.slice(offset, offset + count).forEach((line, i) =>
              text(line, x, cursorY - 13 - size - i * leading, size, font));
          });
        } });
      }
    }
    return rows;
  };

  const highlights = (agreed: number | null | undefined, deposit: number | null): Row => {
    const balance = input.booking.collections;
    const due = !balance ? "Non disponibile" : balance.outstandingCents === null
      ? "Da definire" : formatMoney(balance.outstandingCents / 100);
    const amounts = [
      ["Totale concordato", formatMoney(agreed)],
      ["Residuo da incassare", due],
      ["Cauzione separata", deposit === null ? "Da definire" : formatMoney(deposit / 100)]
    ];
    const width = contentWidth / 3;
    const cells = amounts.map(([label, amount]) => {
      const size = boldFont.widthOfTextAtSize(amount, 15) > width - 27 ? 11 : 15;
      return { label, size, lines: wrapLines(amount, width - 27, boldFont, size) };
    });
    const height = 37 + 17 * Math.max(...cells.map(cell => cell.lines.length));
    return { height, paint() {
      page.drawRectangle({ x: MARGIN_X, y: cursorY - height, width: contentWidth, height, color: ink });
      page.drawSvgPath(`M0 0 H${width + 11} L${width - 7} ${height} H0 Z`, {x:MARGIN_X, y:cursorY, color:cobalt});
      cells.forEach(({ label, size, lines }, i) => {
        const x = MARGIN_X + i * width;
        if (i === 2) rule(x, cursorY - 11, x, cursorY - height + 11, hexToRgb("#627089"));
        text(label, x + 14, cursorY - 17, 9.2, boldFont, snow);
        lines.forEach((value, j) => text(value, x + 14, cursorY - 39 - j * 17, size, boldFont, snow));
      });
    } };
  };

  const economicTable = (prices: Array<[string, string, string, boolean?]>) => {
    const x = MARGIN_X + 9;
    const header: Row = { height: 20, paint() {
      text("VOCE", x, cursorY - 11, 8.5, boldFont, muted);
      text("DETTAGLIO", x + 142, cursorY - 11, 8.5, boldFont, muted);
      flushRight("IMPORTO", right - 9, cursorY - 11, 8.5, boldFont, muted);
      rule(MARGIN_X, cursorY - 20, right, cursorY - 20, primary, 0.9);
    } };
    const rows = prices.flatMap(([label, description, amount, important]) => tableRow([
      { value: label, x, width: 134, font: boldFont, color: primary },
      { value: description, x: x + 142, width: 222, size: 9.4 },
      { value: amount, x: right - 127, width: 118, alignEnd: true, font: boldFont, color: primary, size: important ? 11.5 : 10 }
    ], important));
    section("Condizioni economiche", rows, header);
  };

  const delivery = [
    { label: "Stato veicolo e danni", value: "Da rilevare e documentare nel verbale di consegna e nel confronto alla riconsegna." },
    { label: "Dotazioni e livelli", value: "Chiavi, documenti, accessori, carburante o carica effettivi da registrare nel verbale. Nessuna dotazione è attestata da questo riepilogo." }
  ];
  const statement = emailSigning
    ? "Il nome del firmatario e la data di sottoscrizione compaiono solo dopo la conferma del codice ricevuto via email. La registrazione della firma è allegata alla copia firmata."
    : inPersonSigning
    ? "Dopo la conferma la copia firmata riporta la firma tracciata dal cliente e la data di sottoscrizione. La registrazione della firma è allegata alla copia."
    : signedAt
    ? "Firma registrata il " + formatContractDateTime(signedAt) + "."
    : "Spazi per la firma su carta. Se la firma è raccolta tramite Fleetum, la registrazione è allegata al documento dopo la conferma. Prima della conferma questo PDF non attesta alcuna firma.";
  const notice = wrapLines(statement, contentWidth, regularFont, 9.3);
  const signatureBlock = headingHeight + notice.length * 12 + 10 + signatureHeight;
  const drawSignatures = () => {
    if (space() < signatureBlock) newPage();
    // Give the signature area a stable position at the bottom of the last sheet.
    cursorY = MARGIN_BOTTOM + signatureBlock;
    sectionNumber++;
    heading("Sottoscrizione");
    for (const line of notice) {
      text(line, MARGIN_X, cursorY - 9, 9.3, regularFont, muted);
      cursorY -= 12;
    }
    const top = cursorY - 10;
    const dateX = MARGIN_X + 16;
    page.drawRectangle({
      x: MARGIN_X, y: top - signatureHeight, width: contentWidth, height: signatureHeight,
      borderColor: lineColor, borderWidth: 0.8
    });
    rule(clientX - 16, top, clientX - 16, top - signatureHeight);
    rule(operatorX - 16, top, operatorX - 16, top - signatureHeight);
    text(digitalField ? "Data e ora della firma (Italia)" : "Luogo e data", dateX, top - 22, 9.5, boldFont, primary);
    text("Firma cliente", clientX, top - 22, 9.5, boldFont, primary);
    text("Firma operatore", operatorX, top - 22, 9.5, boldFont, primary);
    rule(operatorX, top - 87, right - 14, top - 87, muted);
    if (digitalField) {
      // The confirmation service fills this reserved rectangle on the frozen PDF.
      page.node.set(emailSigning ? otpTop : inPersonTop, PDFNumber.of(top));
    } else {
      if (signedAt) text(formatDate(signedAt), dateX, top - 55, 10);
      rule(dateX, top - 87, clientX - 30, top - 87, muted);
      if (signatureImage) {
        const size = signatureImage.scaleToFit(132, 46);
        page.drawImage(signatureImage, { x: clientX + (132 - size.width) / 2, y: top - 80, ...size });
      }
      rule(clientX, top - 87, operatorX - 30, top - 87, muted);
    }
  };

  const clauses = () => {
    const title = "Condizioni contrattuali integrali";
    const size = 10;
    const leading = input.contract.content.length > 6000 ? 14.1 : 13;
    const intro = headingHeight + 18;
    const paragraphs = normalizeMultiline(input.contract.content).trim().split("\n").map(line => {
      const isHeading = line.length < 82 &&
        /^(?:\d+[.)]\s|[Aa][Rr][Tt]\.\s*\d+|[A-ZÀ-Ü ]{4,}$)/u.test(line.trim()) &&
        !/[.!?]$/.test(line.trim());
      const font = isHeading ? boldFont : regularFont;
      const lines = line.trim() ? wrapLines(line, contentWidth, font, size) : [];
      const after = isHeading ? 1.5 : 3.5;
      return { lines, font, height: lines.length * leading + after, after, isHeading };
    });
    let remaining = sum(paragraphs);
    const closing = signatureBlock + 12;
    const withSignatures = intro + remaining + closing;
    if ((remaining > sheet && space() < 245) || space() < intro + Math.min(leading * 7, remaining) ||
        (space() < withSignatures && withSignatures <= sheet)) newPage();
    sectionNumber++;
    heading(title);
    text("Testo integrale predisposto dal locatore e incluso nel documento da sottoscrivere.", MARGIN_X, cursorY - 8, 9.2, regularFont, muted);
    cursorY -= 18;
    const next = () => { newPage(); heading(title, true); };
    for (const [index, paragraph] of paragraphs.entries()) {
      const { lines, font, height, after, isHeading } = paragraph;
      // Keep short articles intact, and carry the last article with the signatures.
      const following = isHeading ? (paragraphs[index + 1]?.height ?? 0) : 0;
      const keep = Math.min(height + following, leading * 7);
      if (lines.length && (space() < keep ||
          (remaining <= 150 && space() < remaining + closing))) next();
      for (let i = 0; i < lines.length; i++) {
        const rest = lines.length - i;
        if (space() < Math.min(3, rest) * leading ||
            (rest === 4 && remaining <= 5 * leading && space() < remaining + closing)) next();
        text(lines[i], MARGIN_X, cursorY - size, size, font, isHeading ? primary : ink);
        cursorY -= leading;
        remaining -= leading;
      }
      cursorY -= after;
      remaining -= after;
    }
    cursorY -= 12;
  };

  const companyCustomer = isCorporateCustomer(input.booking);
  const legalRep = [asText(input.booking.customer?.legalRepFirstName, ""), asText(input.booking.customer?.legalRepLastName, "")]
    .filter(Boolean)
    .join(" ")
    .trim();
  const traveledKm = kmTravelled(input.booking.pickupKm, input.booking.returnKm);
  const snapshot = input.booking.pricingSnapshot;

  const partyLessor: InfoItem[] = [
    { label: "LOCATORE", value: companyName, emphasize: true },
    { label: "Sede", value: companyAddress },
    { label: "Dati fiscali", value: taxId },
    { label: "Email", value: companyEmail },
    { label: "Telefono", value: companyPhone }
  ];

  const partyCustomer: InfoItem[] = companyCustomer
    ? [
        { label: "INTESTATARIO · PERSONA GIURIDICA", value: asText(input.booking.customer?.companyName, input.booking.customerName), emphasize: true },
        {
          label: "Partita IVA / CF",
          value: `${asText(input.booking.customer?.companyVatNumber)} / ${asText(input.booking.customer?.companyTaxCode)}`
        },
        { label: "Sede legale", value: asText(input.booking.customer?.companyLegalAddress) },
        { label: "PEC / SDI", value: `${asText(input.booking.customer?.companyPec)} · ${asText(input.booking.customer?.companySdi)}` },
        {
          label: "Legale rappresentante",
          value: `${legalRep || "-"} (${asText(input.booking.customer?.legalRepRole)})`
        }
      ]
    : [
        { label: "INTESTATARIO · PERSONA FISICA", value: fullCustomerName(input.booking), emphasize: true },
        { label: "Codice fiscale", value: asText(input.booking.customer?.taxCode) },
        { label: "Data e luogo di nascita", value: `${formatDate(input.booking.customer?.dateOfBirth)} · ${asText(input.booking.customer?.placeOfBirth)}` },
        { label: "Residenza", value: asText(input.booking.customer?.residenceAddress) },
        {
          label: "Documento d’identità",
          value: `${asText(input.booking.customer?.documentType)} ${asText(input.booking.customer?.documentNumber)} · scad. ${formatDate(input.booking.customer?.documentExpiresAt)}`
        },
        {
          label: "Patente",
          value: `${asText(input.booking.customer?.drivingLicenseNumber)} · cat. ${asText(input.booking.customer?.drivingLicenseCategory)} · scad. ${formatDate(input.booking.customer?.drivingLicenseExpiresAt)}`
        }
      ];

  const driverGroups: InfoItem[][] = input.contract.drivers?.length ? input.contract.drivers.map((driver, index) => [
    {label:index===0?"Conducente principale":"Conducente aggiuntivo",value:[driver.firstName,driver.lastName].filter(Boolean).join(" "),emphasize:true},
    {label:"Identità e residenza",value:compactJoin(driver.taxCode,formatDate(driver.dateOfBirth),driver.placeOfBirth,driver.residenceAddress)},
    {label:"Documento",value:compactJoin(driver.documentType,driver.documentNumber,`scadenza ${formatDate(driver.documentExpiresAt)}`)},
    {label:"Patente",value:compactJoin(driver.drivingLicenseNumber,`categoria ${asText(driver.drivingLicenseCategory)}`,`scadenza ${formatDate(driver.drivingLicenseExpiresAt)}`)}
  ]) : [[{
    label: "Conducente principale",
    value: "Da designare nelle condizioni specifiche. L’intestatario e il legale rappresentante non sono automaticamente autorizzati alla guida."
  }]];

  const agreement=input.booking.priceAgreement as {listCents:number;discountCents:number;agreedCents:number;reason:string}|undefined;
  const agreed=input.booking.finalTotal??input.booking.expectedTotal;
  const cents=(value:number|null|undefined)=>typeof value==="number"&&Number.isFinite(value)?Math.round(value*100):null;
  if(agreement&&(![agreement.listCents,agreement.discountCents,agreement.agreedCents].every(value=>Number.isSafeInteger(value)&&value>=0)||agreement.listCents-agreement.discountCents!==agreement.agreedCents||cents(agreed)!==agreement.agreedCents))throw new AppError("Prezzo concordato e sconto non sono coerenti. Verifica il riepilogo economico prima di emettere il contratto.",422,"CONTRACT_PRICE_INCONSISTENT");
  const useFinal=snapshot?.finalTotal!==null&&snapshot?.finalTotal!==undefined;
  const tax=useFinal?snapshot?.finalTaxAmount:snapshot?.expectedTaxAmount;
  const net=useFinal?snapshot?.finalSubtotal:snapshot?.expectedSubtotal;
  const snapshotTotal=useFinal?snapshot?.finalTotal:snapshot?.expectedTotal;
  const taxMatches=cents(agreed)!==null&&cents(snapshotTotal)===cents(agreed)&&cents(net)!==null&&cents(tax)!==null&&(cents(net)! + cents(tax)!) === cents(agreed);
  const prices:Array<[string,string,string,boolean?]>=agreement?[
    ["Prezzo prima dello sconto","Importo lordo concordato",formatMoney(agreement.listCents/100)],
    ["Sconto concordato",agreement.reason,formatMoney(agreement.discountCents/100)],
    ["Totale concordato","Gli incassi e la cauzione sono registrati separatamente",formatMoney(agreed),true]
  ]:[
    ["Listino applicato",asText(snapshot?.priceListName),`${formatMoney(snapshot?.baseRateAmount)} / ${labelOf(BASE_RATE_UNIT_LABELS,snapshot?.baseRateUnit)}`],
    ["Totale concordato","Importo salvato della prenotazione, distinto dagli incassi",formatMoney(agreed),true]
  ];
  prices.push(...(taxMatches?[
    ["Imponibile","Dettaglio fiscale salvato coerente con il totale",formatMoney(net)],
    ["IVA",snapshot?.vatRate!==null&&snapshot?.vatRate!==undefined?`Aliquota registrata ${formatNumber(snapshot.vatRate,2)}%`:"Importo fiscale salvato",formatMoney(tax)]
  ] as Array<[string,string,string]>:[
    ["Dettaglio IVA","non disponibile per questo importo concordato. Verificare il documento fiscale; nessuna aliquota è ricostruita automaticamente.","-"]
  ] as Array<[string,string,string]>));

  const rentalTerms = rentalTermsSchema.safeParse(input.contract.rentalTerms);
  const terms = rentalTerms.success ? rentalTerms.data : null;
  letterhead();
  const vehicle = [input.booking.vehicle?.brand, input.booking.vehicle?.model].filter(Boolean).join(" ");
  // Draft previews need not create fictitious rental conditions. Missing
  // historical fields remain text-only. Only catalogue ids can form paths.
  const mode = input.contract.rentalTerms === null && input.contract.corsaDraftAuto
    ? "auto-v1" : terms?.corsaBodyStyle;
  const currentVehicle = input.booking.vehicle;
  const body = mode === "auto-v1"
    ? lookupCorsa(currentVehicle?.brand, currentVehicle?.model).style
    : terms?.corsaVehicleKey && terms.corsaVehicleKey !== input.contract.corsaVehicleKey ? null : mode;
  let outline: PDFImage | null = null;
  if (body && body !== "none") {
    try {
      outline = await pdfDoc.embedPng(await fs.readFile(new URL(`../../../assets/corsa/${body}.png`, import.meta.url)));
    } catch { /* Without a drawing, use the complete text-only identity. */ }
  }
  const vehicleRows = () : Row[] => {
    const name = asText(vehicle);
    const lines = wrapLines(name, 225, boldFont, 16);
    if (!outline || !body || body === "none" || lines.length > 2 || boldFont.widthOfTextAtSize(plate, 13) > 225) {
      return fields([{label:"VEICOLO",value:name,emphasize:true},{label:"TARGA",value:plate,emphasize:true}],13.5,6);
    }
    const image = outline;
    const size = image.scaleToFit(243, 93);
    return [{height:115, paint(){
      page.drawRectangle({x:MARGIN_X, y:cursorY-105, width:contentWidth, height:105, color:wash});
      for (const [offset, width] of [[238,10],[252,4]]) {
        page.drawSvgPath(`M36 0 h${width} l-36 105 h-${width} Z`, {x:MARGIN_X+offset,y:cursorY,color:hexToRgb("#dfe9fd")});
      }
      text("VEICOLO",MARGIN_X+14,cursorY-17,8.5,boldFont,muted);
      lines.forEach((line,i)=>text(line,MARGIN_X+14,cursorY-37-18*i,16,boldFont,ink));
      text("TARGA",MARGIN_X+14,cursorY-74,8.5,boldFont,muted);
      text(plate,MARGIN_X+14,cursorY-91,13,boldFont,ink);
      page.drawImage(image,{x:right-size.width-11,y:cursorY-92,...size});
      flushRight("Sagoma indicativa · " + corsaStyles[body] + "  /  " + corsaEdition,right-14,cursorY-99,7.6,regularFont,muted);
    }}];
  };
  section("Veicolo e periodo di noleggio", [
    ...vehicleRows(),
    ...fields([
      { label: "RITIRO", value: formatContractDateTime(input.booking.pickupAt) + " · " + asText(input.booking.pickupLocation), emphasize: true },
      { label: "RIENTRO", value: formatContractDateTime(input.booking.returnAt) + " · " + asText(input.booking.returnLocation), emphasize: true }
    ], 11, 4),
    ...fields([
      { label: "Durata stimata", value: rentalDurationText(input.booking.pickupAt, input.booking.returnAt) },
      { label: "Km uscita / rientro / percorsi", value: [input.booking.pickupKm, input.booking.returnKm, traveledKm].map(km => formatNumber(km)).join(" / ") }
    ],9.5,5),
    highlights(agreed, terms?.depositCents ?? null),
    ...(fullReferenceInBody ? fields([{ label: "Codice prenotazione", value: code }]) : [])
  ]);

  // Keep the renter in the right column, including fields without a lessor counterpart.
  const parties = partyCustomer.flatMap((item, index) =>
    fields([partyLessor[index], item], 9.6, index === 0 ? 6 : 3));
  section("Parti contrattuali", parties);
  // A driver and their credentials stay together unless they exceed one sheet.
  const drivers: Row[] = [];
  for (const driver of driverGroups) {
    const records = driver.flatMap(item => detail(item, 120));
    const height = sum(records);
    if (height + headingHeight > sheet) drivers.push(...records);
    else drivers.push({ height, paint() {
      const start = cursorY;
      for (const row of records) {
        row.paint();
        cursorY -= row.height;
      }
      cursorY = start;
    } });
  }
  section("Conducenti autorizzati", drivers);

  // Keep the price, the recorded movements and the guarantees visually distinct.
  if (pdfDoc.getPageCount() === 1 || space() < 235) newPage();
  economicTable(prices);
  const balance = input.booking.collections;
  if (balance) {
    section("Pagamenti del noleggio", fields([
      { label: "Incassi netti registrati", value: formatMoney(balance.receivedCents / 100), emphasize: true },
      { label: "Residuo da incassare", value: balance.outstandingCents === null ? "Importo da definire" : formatMoney(balance.outstandingCents / 100), emphasize: true },
      { label: "Credito del cliente", value: formatMoney(balance.creditCents / 100) },
      { label: "Dati rilevati il", value: formatContractDateTime(balance.recordedAt) },
      { label: "Ambito", value: "Solo movimenti registrati per il canone di questa prenotazione, al netto di rimborsi e storni. Cauzione e preautorizzazioni non costituiscono pagamento. I movimenti successivi restano nel registro e non modificano questo documento." }
    ]));
  } else {
    section("Pagamenti del noleggio", fields([
      { label: "Incassi", value: "Registro incassi non incluso in questa copia. Il totale concordato non attesta l’avvenuto pagamento." }
    ]));
  }
  section("Chilometri concordati", fields([
    { label: "Chilometri inclusi", value: formatNumber(snapshot?.includedKmTotal) },
    { label: "Extra chilometrici", value: compactJoin(snapshot?.extraKmPolicyName, snapshot?.notes) || "Condizioni da definire" }
  ]));
  if (terms) {
    const conditions = Object.entries(rentalTermLabels).map(([key, label]) => {
      const value = terms[key as keyof typeof rentalTermLabels];
      return {
        label,
        value: value === null || value === "" ? "DA DEFINIRE"
          : typeof value === "number" ? (value === 0 ? "Non prevista (0,00 EUR)" : formatMoney(value / 100)) : value,
        emphasize: typeof value === "number"
      };
    });
    section("Condizioni specifiche concordate", conditions.flatMap(item => detail(item)));
  } else {
    section("Condizioni specifiche", fields([
      { label: "Bozza da completare", value: "Conducente, cauzione, franchigie, coperture e regole operative devono essere completati prima dell’invito alla firma." }
    ]));
  }

  const documents = terms?.annexes.length ? [
    ...terms.annexes.flatMap((name, i) => detail({label:"Rif. " + String(i+1).padStart(2,"0"),value:name}, 56)),
    ...fields([{label:"Elenco documenti previsti",value:"La consegna e la sottoscrizione vanno verificate separatamente. Questo elenco non incorpora file nel PDF."}],9.4,4)
  ] : [];
  const handover = fields(delivery);
  const handoverHeight = headingHeight + sum(handover) + 16;
  const documentsHeight = documents.length ? headingHeight + sum(documents) + 16 : 0;
  // Keep the list with the handover when both fit. Long agreements can begin
  // on their own sheet instead of reserving unused space here for signatures.
  const shortClosing = input.contract.content.length < 600 ? 115 + signatureBlock : 0;
  const combined = documentsHeight + handoverHeight + shortClosing;
  if (combined <= sheet && space() < combined) newPage();
  if (documents.length) section("Documenti richiamati", documents);
  if (space() < handoverHeight + shortClosing) newPage();
  section("Consegna e riconsegna", handover);
  clauses();
  drawSignatures();
  footers();

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
};
