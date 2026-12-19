import { z } from "zod";

export const CompanySchema = z.object({
  id: z.string(),
  name: z.string(),
  vatNumber: z.string(),
});
export type Company = z.infer<typeof CompanySchema>;

export const SupplierSchema = z.object({
  id: z.string(),
  companyId: z.string(),
  name: z.string(),
  vatNumber: z.string(),
  country: z.string().length(2),
  address: z.string(),
});
export type Supplier = z.infer<typeof SupplierSchema>;
