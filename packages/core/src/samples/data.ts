// All names, numbers and addresses below are invented for the sample set.
//
// This file defines the holdout invoices too (and their deliberate problems).
// Like the holdout PDFs and expected values, don't read it while working on
// extraction or tuning the prompt.
import type { Company, Supplier } from "../company.ts";
import type { FlagCode } from "../flags.ts";
import type { SampleSet } from "./expected.ts";

export const SEED = 20261101;

export type Language = "lt" | "en";
export type Template = "classic" | "banded" | "odd";
export type Unit = "pcs" | "h" | "km" | "box";

export type CatalogItem = {
  lt: string;
  en: string;
  unit: Unit;
  /** Typical unit price in cents; the generator varies it a little. */
  price: number;
  /** Overrides the supplier's default VAT rate (e.g. 9 % for books). */
  vatRate?: number;
  /** Overrides the quantity range for the unit, as [min, max]. */
  quantity?: [number, number];
};

/** A party as it appears on an invoice. */
export type Party = {
  name: string;
  vatNumber: string;
  address: string;
  companyCode?: string;
};

export type SupplierProfile = Party & {
  id: string;
  country: "LT" | "LV" | "PL";
  iban: string;
  /** Default VAT rate; foreign EU suppliers use 0 (reverse charge). */
  vatRate: number;
  catalog: readonly CatalogItem[];
};

export const company = {
  id: "company-001",
  name: "UAB Saulėtekio prekyba",
  vatNumber: "LT100009876512",
  address: "Saulėtekio al. 15, LT-10221 Vilnius",
  companyCode: "305123456",
} satisfies Party & Company;

/** A different company: the buyer on the one misrouted invoice. */
const otherBuyer: Party = {
  name: "UAB Žvaigždžių gėlės",
  vatNumber: "LT211234567",
  address: "Laisvės al. 88, LT-44250 Kaunas",
  companyCode: "302987654",
};

const furniture: SupplierProfile = {
  id: "supplier-001",
  name: "UAB Šiaurės baldai",
  vatNumber: "LT123456715",
  country: "LT",
  address: "Šilutės pl. 42, LT-94101 Klaipėda",
  companyCode: "304112233",
  iban: "LT61 7044 0600 0123 4567",
  vatRate: 21,
  catalog: [
    { lt: "Biuro kėdė „Ergo“", en: "Office chair Ergo", unit: "pcs", price: 18900 },
    { lt: "Rašomasis stalas 160×80", en: "Desk 160×80", unit: "pcs", price: 32450 },
    { lt: "Dokumentų spinta", en: "Filing cabinet", unit: "pcs", price: 21900 },
    { lt: "Baldų surinkimas", en: "Furniture assembly", unit: "h", price: 3500 },
    { lt: "Pristatymas", en: "Delivery", unit: "km", price: 85 },
  ],
};

const itServices: SupplierProfile = {
  id: "supplier-002",
  name: "UAB Debesų sprendimai",
  vatNumber: "LT100002233419",
  country: "LT",
  address: "Konstitucijos pr. 7, LT-08105 Vilnius",
  companyCode: "303445566",
  iban: "LT14 7300 0101 9988 7766",
  vatRate: 21,
  catalog: [
    { lt: "Serverių priežiūra", en: "Server maintenance", unit: "h", price: 6500 },
    {
      lt: "Debesijos paslaugos, lapkritis",
      en: "Cloud hosting, November",
      unit: "pcs",
      price: 42000,
    },
    { lt: "Programinės įrangos licencija", en: "Software licence", unit: "pcs", price: 12900 },
    { lt: "Konsultacijos", en: "Consulting", unit: "h", price: 8000 },
  ],
};

const coffee: SupplierProfile = {
  id: "supplier-003",
  name: "UAB Žalia kava",
  vatNumber: "LT304455661",
  country: "LT",
  address: "Kęstučio g. 21, LT-08116 Vilnius",
  companyCode: "301778899",
  iban: "LT27 4010 0510 0456 7890",
  vatRate: 21,
  catalog: [
    { lt: "Kavos pupelės, 1 kg", en: "Coffee beans, 1 kg", unit: "pcs", price: 2490 },
    { lt: "Arbatos rinkinys", en: "Tea assortment", unit: "box", price: 1150 },
    { lt: "Vienkartiniai puodeliai", en: "Paper cups", unit: "box", price: 790 },
    { lt: "Kavos aparato nuoma", en: "Coffee machine rental", unit: "pcs", price: 4500 },
    { lt: "Cukrus, pakuotė", en: "Sugar, pack", unit: "pcs", price: 199 },
  ],
};

const printing: SupplierProfile = {
  id: "supplier-004",
  name: "UAB Ąžuolo spaustuvė",
  vatNumber: "LT205566778",
  country: "LT",
  address: "Vilniaus g. 3, LT-76284 Šiauliai",
  companyCode: "300556677",
  iban: "LT45 7180 0000 1122 3344",
  vatRate: 21,
  catalog: [
    { lt: "Vizitinės kortelės", en: "Business cards", unit: "box", price: 2800 },
    { lt: "Lankstinukai A5", en: "A5 flyers", unit: "pcs", price: 12, quantity: [500, 2000] },
    { lt: "Katalogas (knyga)", en: "Catalogue (book)", unit: "pcs", price: 950, vatRate: 9 },
    { lt: "Maketavimas", en: "Layout design", unit: "h", price: 4200 },
    { lt: "Vokai su logotipu", en: "Branded envelopes", unit: "box", price: 3600 },
  ],
};

const transport: SupplierProfile = {
  id: "supplier-005",
  name: "UAB Vėjo logistika",
  vatNumber: "LT118899001",
  country: "LT",
  address: "Pramonės g. 11, LT-51327 Kaunas",
  companyCode: "302334455",
  iban: "LT09 7290 0000 5566 7788",
  vatRate: 21,
  catalog: [
    {
      lt: "Krovinių pervežimas Vilnius–Kaunas",
      en: "Freight Vilnius–Kaunas",
      unit: "km",
      price: 120,
    },
    { lt: "Sandėliavimas, paletė", en: "Storage, pallet", unit: "pcs", price: 1500 },
    { lt: "Pakrovimo darbai", en: "Loading work", unit: "h", price: 2800 },
    { lt: "Draudimas", en: "Cargo insurance", unit: "pcs", price: 3900 },
  ],
};

const latvian: SupplierProfile = {
  id: "supplier-006",
  name: "SIA Daugavas Tehnika",
  vatNumber: "LV40003123456",
  country: "LV",
  address: "Brīvības iela 101, Rīga, LV-1001, Latvia",
  iban: "LV80 BANK 0000 4351 9500 1",
  vatRate: 0,
  catalog: [
    { lt: "Nešiojamas kompiuteris", en: 'Laptop 14"', unit: "pcs", price: 98900 },
    { lt: 'Monitorius 27"', en: 'Monitor 27"', unit: "pcs", price: 27900 },
    { lt: "Klaviatūra", en: "Keyboard", unit: "pcs", price: 4900 },
    { lt: "Diegimas", en: "Installation", unit: "h", price: 5500 },
  ],
};

const polish: SupplierProfile = {
  id: "supplier-007",
  name: "Wisła Druk Sp. z o.o.",
  vatNumber: "PL5213456789",
  country: "PL",
  address: "ul. Złota 44, 00-120 Warszawa, Poland",
  iban: "PL61 1090 1014 0000 0712 1981 2874",
  vatRate: 0,
  catalog: [
    { lt: "Parodų stendas", en: "Exhibition stand", unit: "pcs", price: 64000 },
    { lt: "Plakatai A1", en: "A1 posters", unit: "pcs", price: 690 },
    { lt: "Reklaminiai lipdukai", en: "Promotional stickers", unit: "box", price: 2400 },
  ],
};

// Not in the seeded supplier list: these trigger `unknown_supplier`.
const cleaning: SupplierProfile = {
  id: "unknown-001",
  name: "UAB Neringos valymas",
  vatNumber: "LT219988776",
  country: "LT",
  address: "Taikos pr. 130, LT-94230 Klaipėda",
  companyCode: "306998877",
  iban: "LT33 7300 0101 4455 6677",
  vatRate: 21,
  catalog: [
    { lt: "Biuro valymas", en: "Office cleaning", unit: "h", price: 1800 },
    { lt: "Langų valymas", en: "Window cleaning", unit: "pcs", price: 9500 },
    { lt: "Valymo priemonės", en: "Cleaning supplies", unit: "box", price: 2350 },
  ],
};

const energy: SupplierProfile = {
  id: "unknown-002",
  name: "UAB Kalnų energija",
  vatNumber: "LT100007788115",
  country: "LT",
  address: "Žirmūnų g. 68, LT-09124 Vilnius",
  companyCode: "305667788",
  iban: "LT72 7044 0600 0777 8899",
  vatRate: 21,
  catalog: [
    { lt: "Elektros energija, gruodis", en: "Electricity, December", unit: "pcs", price: 31250 },
    { lt: "Šildymo sistemos patikra", en: "Heating system check", unit: "h", price: 4500 },
    { lt: "Skaitiklio nuoma", en: "Meter rental", unit: "pcs", price: 600 },
  ],
};

const seededProfiles = [furniture, itServices, coffee, printing, transport, latvian, polish];

/** The seeded supplier list of the company (the unknown suppliers are absent). */
export const suppliers: Supplier[] = seededProfiles.map((s) => ({
  id: s.id,
  companyId: company.id,
  name: s.name,
  vatNumber: s.vatNumber,
  country: s.country,
  address: s.address,
}));

/** A deliberate inconsistency printed on the invoice. */
export type Tamper =
  | { kind: "grossTotal"; deltaCents: number }
  | { kind: "lineVat"; line: number; deltaCents: number };

export type InvoiceSpec = {
  file: string;
  set: SampleSet;
  language: Language;
  template: Template;
  supplier: SupplierProfile;
  /** What the invoice prints as the supplier VAT number; defaults to the real one. */
  printedSupplierVat?: string | null;
  buyer: Party;
  invoiceNumber: string;
  issueDate: string;
  paymentDays: number;
  lineCount: number;
  /** Reuse the line items of an earlier invoice (for the duplicate). */
  linesFrom?: string;
  tamper?: Tamper;
  expectedFlags: FlagCode[];
};

/**
 * The sample invoices. Flags assume the pipeline processes files in name
 * order, so inv-008 (the re-sent copy of inv-003) is the duplicate. Following
 * the spec literally, an invoice without a supplier VAT number (or with a
 * mistyped one) also gets `unknown_supplier`: no seeded supplier has exactly
 * that VAT number.
 */
export const invoiceSpecs: InvoiceSpec[] = [
  // ---- dev ----
  {
    file: "inv-001.pdf",
    set: "dev",
    language: "lt",
    template: "classic",
    supplier: furniture,
    buyer: company,
    invoiceNumber: "SB-2026/0117",
    issueDate: "2026-10-06",
    paymentDays: 30,
    lineCount: 3,
    expectedFlags: [],
  },
  {
    file: "inv-002.pdf",
    set: "dev",
    language: "en",
    template: "banded",
    supplier: latvian,
    buyer: company,
    invoiceNumber: "DT-2026-155",
    issueDate: "2026-10-09",
    paymentDays: 14,
    lineCount: 3,
    expectedFlags: [],
  },
  {
    file: "inv-003.pdf",
    set: "dev",
    language: "lt",
    template: "classic",
    supplier: itServices,
    buyer: company,
    invoiceNumber: "DS-0042",
    issueDate: "2026-10-14",
    paymentDays: 14,
    lineCount: 2,
    expectedFlags: [],
  },
  {
    file: "inv-004.pdf",
    set: "dev",
    language: "en",
    template: "banded",
    supplier: transport,
    printedSupplierVat: null,
    buyer: company,
    invoiceNumber: "VL26-0091",
    issueDate: "2026-10-20",
    paymentDays: 30,
    lineCount: 3,
    expectedFlags: ["missing_vat_number", "unknown_supplier"],
  },
  {
    file: "inv-005.pdf",
    set: "dev",
    language: "lt",
    template: "banded",
    supplier: coffee,
    buyer: company,
    invoiceNumber: "ZK 2610-08",
    issueDate: "2026-10-23",
    paymentDays: 14,
    lineCount: 4,
    tamper: { kind: "grossTotal", deltaCents: 1000 },
    expectedFlags: ["totals_mismatch"],
  },
  {
    file: "inv-006.pdf",
    set: "dev",
    language: "lt",
    template: "odd",
    supplier: printing,
    buyer: company,
    invoiceNumber: "AS-000318",
    issueDate: "2026-10-28",
    paymentDays: 21,
    lineCount: 4,
    expectedFlags: [],
  },
  {
    file: "inv-007.pdf",
    set: "dev",
    language: "en",
    template: "classic",
    supplier: cleaning,
    buyer: company,
    invoiceNumber: "NV-0008",
    issueDate: "2026-11-02",
    paymentDays: 14,
    lineCount: 2,
    expectedFlags: ["unknown_supplier"],
  },
  {
    file: "inv-008.pdf",
    set: "dev",
    language: "lt",
    template: "banded",
    supplier: itServices,
    buyer: company,
    invoiceNumber: "ds 0042",
    issueDate: "2026-10-14",
    paymentDays: 14,
    lineCount: 2,
    linesFrom: "inv-003.pdf",
    expectedFlags: ["duplicate"],
  },
  {
    file: "inv-009.pdf",
    set: "dev",
    language: "en",
    template: "classic",
    supplier: furniture,
    buyer: otherBuyer,
    invoiceNumber: "SB-2026/0121",
    issueDate: "2026-11-05",
    paymentDays: 30,
    lineCount: 2,
    expectedFlags: ["wrong_buyer"],
  },
  {
    file: "inv-010.pdf",
    set: "dev",
    language: "lt",
    template: "classic",
    supplier: coffee,
    buyer: company,
    invoiceNumber: "ZK 2611-03",
    issueDate: "2026-11-09",
    paymentDays: 14,
    lineCount: 5,
    expectedFlags: [],
  },
  // ---- holdout ----
  {
    file: "inv-011.pdf",
    set: "holdout",
    language: "en",
    template: "classic",
    supplier: transport,
    printedSupplierVat: "LT1188990",
    buyer: company,
    invoiceNumber: "VL26-0104",
    issueDate: "2026-11-12",
    paymentDays: 30,
    lineCount: 3,
    expectedFlags: ["invalid_vat_format", "unknown_supplier"],
  },
  {
    file: "inv-012.pdf",
    set: "holdout",
    language: "en",
    template: "odd",
    supplier: polish,
    buyer: company,
    invoiceNumber: "FV/2026/11/027",
    issueDate: "2026-11-16",
    paymentDays: 14,
    lineCount: 3,
    expectedFlags: [],
  },
  {
    file: "inv-013.pdf",
    set: "holdout",
    language: "lt",
    template: "banded",
    supplier: itServices,
    buyer: company,
    invoiceNumber: "DS-0057",
    issueDate: "2026-11-19",
    paymentDays: 14,
    lineCount: 3,
    tamper: { kind: "lineVat", line: 1, deltaCents: 200 },
    expectedFlags: ["totals_mismatch"],
  },
  {
    file: "inv-014.pdf",
    set: "holdout",
    language: "lt",
    template: "classic",
    supplier: energy,
    buyer: company,
    invoiceNumber: "KE 1203",
    issueDate: "2026-12-01",
    paymentDays: 20,
    lineCount: 3,
    expectedFlags: ["unknown_supplier"],
  },
  {
    file: "inv-015.pdf",
    set: "holdout",
    language: "lt",
    template: "banded",
    supplier: printing,
    buyer: company,
    invoiceNumber: "AS-000342",
    issueDate: "2026-12-04",
    paymentDays: 21,
    lineCount: 4,
    expectedFlags: [],
  },
];
