// The ledger's categories and where each belongs in the Finance panel's statement.

export type FinanceKind = 'income' | 'cost' | 'investment' | 'financing';

/** Where each ledger category belongs in the statement. */
export const CATEGORY_GROUPS = {
  'Crop sales': { kind: 'income', group: 'Crops' },
  Contracts: { kind: 'income', group: 'Crops' },
  Milk: { kind: 'income', group: 'Animals' },
  Wool: { kind: 'income', group: 'Animals' },
  'Goat milk': { kind: 'income', group: 'Animals' },
  Eggs: { kind: 'income', group: 'Animals' },
  Honey: { kind: 'income', group: 'Animals' },
  Livestock: { kind: 'income', group: 'Animals' },
  Subsidies: { kind: 'income', group: 'Support' },
  Grants: { kind: 'income', group: 'Support' },
  'Farm visits': { kind: 'income', group: 'Other' },
  'Farm shop': { kind: 'income', group: 'Other' },
  Fishing: { kind: 'income', group: 'Other' },
  Fuel: { kind: 'cost', group: 'Field work' },
  Seed: { kind: 'cost', group: 'Field work' },
  // Seed and fuel were booked together before diesel was kept in a tank; older ledgers still have it.
  'Seed & fuel': { kind: 'cost', group: 'Field work' },
  Fertiliser: { kind: 'cost', group: 'Field work' },
  Lime: { kind: 'cost', group: 'Field work' },
  'Crop protection': { kind: 'cost', group: 'Field work' },
  Contractors: { kind: 'cost', group: 'Field work' },
  Drying: { kind: 'cost', group: 'Field work' },
  Feed: { kind: 'cost', group: 'Animal care' },
  Bedding: { kind: 'cost', group: 'Animal care' },
  'Dairy costs': { kind: 'cost', group: 'Animal care' },
  'Goat dairy costs': { kind: 'cost', group: 'Animal care' },
  'Egg costs': { kind: 'cost', group: 'Animal care' },
  Vet: { kind: 'cost', group: 'Animal care' },
  Repairs: { kind: 'cost', group: 'Upkeep' },
  Fencing: { kind: 'cost', group: 'Upkeep' },
  Wages: { kind: 'cost', group: 'Upkeep' },
  Hedges: { kind: 'cost', group: 'Upkeep' },
  Lease: { kind: 'cost', group: 'Rent & interest' },
  Interest: { kind: 'cost', group: 'Rent & interest' },
  'Contract penalties': { kind: 'cost', group: 'Penalties' },
  Land: { kind: 'investment', group: 'Land' },
  Machinery: { kind: 'investment', group: 'Machinery' },
  Buildings: { kind: 'investment', group: 'Buildings' },
  Loan: { kind: 'financing', group: 'Loan' },
  'Starting capital': { kind: 'financing', group: 'Starting capital' },
  // The home field is bought with the savings and start loan, so it belongs with them, not the year's result.
  'Home field': { kind: 'financing', group: 'Starting capital' },
} as const satisfies Record<string, { kind: FinanceKind; group: string }>;

/** Every category money can be booked under (see `addMoney`). */
export type LedgerCategory = keyof typeof CATEGORY_GROUPS;
