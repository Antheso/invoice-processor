import type { Language, Unit } from "./data.ts";

export type Labels = {
  title: string;
  invoiceNumber: string;
  issueDate: string;
  dueDate: string;
  supplier: string;
  buyer: string;
  companyCode: string;
  vatNumber: string;
  number: string;
  description: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  net: string;
  vatRate: string;
  vatAmount: string;
  netTotal: string;
  vatTotal: string;
  grossTotal: string;
  bankAccount: string;
  reverseCharge: string;
  thanks: string;
  units: Record<Unit, string>;
};

export const labels: Record<Language, Labels> = {
  lt: {
    title: "PVM sąskaita faktūra",
    invoiceNumber: "Serija ir Nr.",
    issueDate: "Išrašymo data",
    dueDate: "Apmokėti iki",
    supplier: "Tiekėjas",
    buyer: "Pirkėjas",
    companyCode: "Įmonės kodas",
    vatNumber: "PVM mokėtojo kodas",
    number: "Eil. Nr.",
    description: "Prekės / paslaugos pavadinimas",
    quantity: "Kiekis",
    unit: "Mato vnt.",
    unitPrice: "Kaina",
    net: "Suma be PVM",
    vatRate: "PVM %",
    vatAmount: "PVM",
    netTotal: "Suma be PVM",
    vatTotal: "PVM",
    grossTotal: "Iš viso",
    bankAccount: "Banko sąskaita",
    reverseCharge: "Atvirkštinis PVM apmokestinimas.",
    thanks: "Dėkojame, kad pasirinkote mus!",
    units: { pcs: "vnt.", h: "val.", km: "km", box: "dėž." },
  },
  en: {
    title: "VAT Invoice",
    invoiceNumber: "Invoice no.",
    issueDate: "Issue date",
    dueDate: "Due date",
    supplier: "Supplier",
    buyer: "Buyer",
    companyCode: "Company code",
    vatNumber: "VAT number",
    number: "#",
    description: "Description",
    quantity: "Qty",
    unit: "Unit",
    unitPrice: "Unit price",
    net: "Net",
    vatRate: "VAT %",
    vatAmount: "VAT",
    netTotal: "Net total",
    vatTotal: "VAT total",
    grossTotal: "Total due",
    bankAccount: "Bank account",
    reverseCharge: "Reverse charge: VAT to be accounted for by the recipient.",
    thanks: "Thank you for your business.",
    units: { pcs: "pcs", h: "h", km: "km", box: "box" },
  },
};

function groupThousands(digits: string, separator: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, separator);
}

/** Formats cents as an amount: "1 234,56" (lt) or "1,234.56" (en). */
export function formatMoney(cents: number, language: Language): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const whole = String(Math.floor(abs / 100));
  const fraction = String(abs % 100).padStart(2, "0");
  return language === "lt"
    ? `${sign}${groupThousands(whole, " ")},${fraction}`
    : `${sign}${groupThousands(whole, ",")}.${fraction}`;
}

export function formatQuantity(quantity: number, language: Language): string {
  const text = String(quantity);
  return language === "lt" ? text.replace(".", ",") : text;
}

const ltMonthsGenitive = [
  "sausio",
  "vasario",
  "kovo",
  "balandžio",
  "gegužės",
  "birželio",
  "liepos",
  "rugpjūčio",
  "rugsėjo",
  "spalio",
  "lapkričio",
  "gruodžio",
];
const enMonths = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/**
 * Formats a `YYYY-MM-DD` date as printed on an invoice. The short style is
 * "2026-11-03" (lt) or "3 Nov 2026" (en); the long style is
 * "2026 m. lapkričio 3 d." (lt) or "November 3, 2026" (en).
 */
export function formatDate(isoDate: string, language: Language, style: "short" | "long"): string {
  const [year, month, day] = isoDate.split("-").map(Number) as [number, number, number];
  if (language === "lt") {
    return style === "short"
      ? isoDate
      : `${year} m. ${ltMonthsGenitive[month - 1] ?? ""} ${day} d.`;
  }
  const name = enMonths[month - 1] ?? "";
  return style === "short" ? `${day} ${name.slice(0, 3)} ${year}` : `${name} ${day}, ${year}`;
}
