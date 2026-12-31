// Shared constants for Phase 6: Inventory, Stock Management, Suppliers & Advanced CRM.

export const INVENTORY_UNITS = [
  "pieces",
  "boxes",
  "packs",
  "kilograms",
  "grams",
  "liters",
  "milliliters",
  "bottles",
  "other",
] as const;
export type InventoryUnit = (typeof INVENTORY_UNITS)[number];

export const DECIMAL_INVENTORY_UNITS = new Set<string>([
  "kilograms",
  "grams",
  "liters",
  "milliliters",
]);

export const STOCK_MOVEMENT_TYPES = [
  "opening_stock",
  "stock_received",
  "sale_deduction",
  "customer_return",
  "supplier_return",
  "manual_adjustment",
  "damaged_stock",
  "expired_stock",
  "transfer_in",
  "transfer_out",
] as const;
export type StockMovementType = (typeof STOCK_MOVEMENT_TYPES)[number];

export const STOCK_MOVEMENT_LABELS: Record<StockMovementType, string> = {
  opening_stock: "Opening stock",
  stock_received: "Stock received",
  sale_deduction: "Sale deduction",
  customer_return: "Customer return",
  supplier_return: "Supplier return",
  manual_adjustment: "Manual adjustment",
  damaged_stock: "Damaged stock",
  expired_stock: "Expired stock",
  transfer_in: "Transfer in",
  transfer_out: "Transfer out",
};

export const INVENTORY_ALERT_TYPES = [
  "low_stock",
  "out_of_stock",
  "expiring",
  "expired",
  "unusual_adjustment",
] as const;
export type InventoryAlertType = (typeof INVENTORY_ALERT_TYPES)[number];

export const PURCHASE_ORDER_STATUSES = [
  "draft",
  "ordered",
  "partially_received",
  "received",
  "cancelled",
] as const;
export type PurchaseOrderStatus = (typeof PURCHASE_ORDER_STATUSES)[number];

export const FOLLOWUP_PURPOSES = [
  "satisfaction",
  "product_inquiry",
  "service_inquiry",
  "reorder_reminder",
  "general",
] as const;
export type FollowupPurpose = (typeof FOLLOWUP_PURPOSES)[number];

export const FOLLOWUP_PRIORITIES = ["low", "medium", "high"] as const;
export type FollowupPriority = (typeof FOLLOWUP_PRIORITIES)[number];

export const FOLLOWUP_STATUSES = ["pending", "completed", "cancelled"] as const;
export type FollowupStatus = (typeof FOLLOWUP_STATUSES)[number];

export const CUSTOMER_SEGMENTS = [
  "new",
  "returning",
  "frequent",
  "inactive",
  "high_value",
] as const;
export type CustomerSegment = (typeof CUSTOMER_SEGMENTS)[number];

/** Safe 4-decimal rounding for measured quantities (kg, g, L, mL). */
export function roundQty(n: number): number {
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}

export function isWholeNumberUnit(unit: string): boolean {
  return !DECIMAL_INVENTORY_UNITS.has(unit);
}

/**
 * Computes weighted average unit cost (integer PHP centavos) when receiving
 * positive stock onto an existing balance.
 */
export function computeWeightedAverageCost(
  prevQty: number,
  prevAvgCostMinor: number,
  addedQty: number,
  addedUnitCostMinor: number
): number {
  if (addedQty <= 0) return Math.max(0, Math.round(prevAvgCostMinor));
  const effectivePrevQty = Math.max(0, prevQty);
  const totalQty = effectivePrevQty + addedQty;
  if (totalQty <= 0) return Math.max(0, Math.round(addedUnitCostMinor));
  const prevValue = effectivePrevQty * Math.max(0, prevAvgCostMinor);
  const addedValue = addedQty * Math.max(0, addedUnitCostMinor);
  return Math.round((prevValue + addedValue) / totalQty);
}
