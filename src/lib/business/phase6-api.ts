// Typed frontend API client for Phase 6 (Inventory, Suppliers, POs, Advanced CRM).

import { BusinessApiError } from "@/lib/business/api";
import { getClientTimeZone } from "@/lib/personal/api";
import type {
  FollowupPriority,
  FollowupPurpose,
  FollowupStatus,
  InventoryUnit,
  PurchaseOrderStatus,
  StockMovementType,
} from "@/lib/business/phase6-constants";

async function req<T>(
  workspaceId: string,
  path: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    "X-Solvia-Demo": "true",
    "X-Timezone": getClientTimeZone(),
    "X-Workspace-Id": workspaceId,
  };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`/api/business${path}`, {
    method: options.method ?? "GET",
    headers,
    credentials: "include",
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const json = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
  if (!res.ok) {
    throw new BusinessApiError(res.status, json?.error || `Request failed (${res.status}).`, json?.code);
  }
  return json as T;
}

export interface InventoryProductRow {
  id: string;
  name: string;
  sku: string | null;
  category: string;
  sellingPriceMinor: number;
  isActive: boolean;
  trackInventory: boolean;
  unitOfMeasure: InventoryUnit;
  minStockLevel: number;
  reorderQuantity: number;
  costPerUnitMinor: number;
  barcode: string | null;
  defaultSupplierId: string | null;
  currentStock: number;
  valuationMinor: number;
  stockStatus: "untracked" | "in_stock" | "low_stock" | "out_of_stock" | "archived";
}

export interface InventoryLocation {
  id: string;
  name: string;
  description: string | null;
  isDefault: boolean;
  isActive: boolean;
  totalUnits?: number;
}

export interface StockMovementRow {
  id: string;
  productId: string;
  productName: string;
  unitOfMeasure?: string;
  locationId: string;
  locationName: string;
  movementType: StockMovementType;
  quantityDelta: number;
  previousQuantity: number;
  newQuantity: number;
  unitCostMinor: number;
  referenceType: string | null;
  referenceId: string | null;
  reason: string;
  createdAt: string;
}

export interface InventoryAlertRow {
  id: string;
  productId: string | null;
  locationId: string | null;
  alertType: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface InventoryOverviewResponse {
  settings: {
    costingMethod: string;
    allowBackorders: boolean;
    defaultLocationId: string | null;
  };
  summary: {
    totalActiveProducts: number;
    trackedProducts: number;
    totalStockUnits: number;
    totalValuationMinor: number;
    lowStockCount: number;
    outOfStockCount: number;
    unreadAlertsCount: number;
    costingMethod: string;
  };
  products: InventoryProductRow[];
  locations: InventoryLocation[];
  recentMovements: StockMovementRow[];
  alerts: InventoryAlertRow[];
  recentPurchases: PurchaseOrderSummary[];
}

export interface SupplierRow {
  id: string;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface PurchaseOrderSummary {
  id: string;
  supplierId: string;
  supplierName?: string;
  purchaseReference: string;
  orderDate: string;
  expectedDeliveryDate: string | null;
  status: PurchaseOrderStatus;
  subtotalMinor: number;
  additionalCostMinor: number;
  totalMinor: number;
  notes: string | null;
  items?: Array<{
    id: string;
    productId: string;
    productName?: string;
    unitOfMeasure?: string;
    orderedQuantity: number;
    receivedQuantity: number;
    unitCostMinor: number;
    lineTotalMinor: number;
  }>;
  receipts?: Array<{
    id: string;
    receiptReference: string;
    receivedDate: string;
    notes: string | null;
  }>;
}

export interface CustomerSegmentEntry {
  id: string;
  name: string;
  count: number;
  totalMinor: number;
  lastDate: string | null;
}

export interface CustomerFollowupRow {
  id: string;
  customerId: string;
  customerName?: string;
  title: string;
  purpose: FollowupPurpose;
  dueDate: string;
  priority: FollowupPriority;
  status: FollowupStatus;
  notes: string | null;
}

// Inventory
export const getInventoryOverview = (ws: string) => req<InventoryOverviewResponse>(ws, "/inventory/overview");
export const updateInventorySettings = (ws: string, body: { allowBackorders?: boolean; defaultLocationId?: string }) =>
  req(ws, "/inventory/settings", { method: "PATCH", body });
export const updateInventoryProduct = (ws: string, id: string, body: Record<string, unknown>) =>
  req(ws, `/inventory/products/${id}`, { method: "PATCH", body });

// Locations & Transfers
export const listInventoryLocations = (ws: string) => req<{ locations: InventoryLocation[] }>(ws, "/inventory/locations");
export const createInventoryLocation = (ws: string, body: { name: string; description?: string | null }) =>
  req<{ location: InventoryLocation }>(ws, "/inventory/locations", { method: "POST", body });
export const transferInventoryStock = (
  ws: string,
  body: { productId: string; fromLocationId: string; toLocationId: string; quantity: number; reason?: string }
) => req(ws, "/inventory/transfers", { method: "POST", body });

// Movements & Adjustments & Alerts
export const listStockMovements = (ws: string) => req<{ movements: StockMovementRow[] }>(ws, "/inventory/movements");
export const createStockAdjustment = (
  ws: string,
  body: { productId: string; locationId?: string; movementType: StockMovementType; quantityDelta: number; reason: string }
) => req(ws, "/inventory/adjustments", { method: "POST", body });
export const listInventoryAlerts = (ws: string) => req<{ alerts: InventoryAlertRow[] }>(ws, "/inventory/alerts");
export const markInventoryAlertRead = (ws: string, id: string) =>
  req(ws, `/inventory/alerts/${id}/read`, { method: "POST" });

// Suppliers
export const listSuppliers = (ws: string) => req<{ suppliers: SupplierRow[] }>(ws, "/suppliers");
export const createSupplier = (ws: string, body: Record<string, unknown>) =>
  req<{ supplier: SupplierRow }>(ws, "/suppliers", { method: "POST", body });
export const updateSupplier = (ws: string, id: string, body: Record<string, unknown>) =>
  req<{ supplier: SupplierRow }>(ws, `/suppliers/${id}`, { method: "PATCH", body });

// Purchase Orders
export const listPurchaseOrders = (ws: string) => req<{ purchases: PurchaseOrderSummary[] }>(ws, "/purchases");
export const getPurchaseOrder = (ws: string, id: string) => req<{ purchase: PurchaseOrderSummary }>(ws, `/purchases/${id}`);
export const createPurchaseOrder = (ws: string, body: Record<string, unknown>) =>
  req<{ purchase: PurchaseOrderSummary }>(ws, "/purchases", { method: "POST", body });
export const receivePurchaseOrder = (ws: string, id: string, body: Record<string, unknown>) =>
  req<{ receiptId: string; receiptReference: string; status: PurchaseOrderStatus }>(ws, `/purchases/${id}/receive`, {
    method: "POST",
    body,
  });

// Advanced CRM
export const getCustomerSegments = (ws: string) =>
  req<{ rules: Record<string, string>; segments: Record<string, CustomerSegmentEntry[]> }>(ws, "/customers/segments");
export const listCustomerFollowups = (ws: string) =>
  req<{ followups: CustomerFollowupRow[] }>(ws, "/customers/follow-ups");
export const createCustomerFollowup = (ws: string, body: Record<string, unknown>) =>
  req<{ followup: CustomerFollowupRow }>(ws, "/customers/follow-ups", { method: "POST", body });
export const updateCustomerFollowup = (ws: string, id: string, body: Record<string, unknown>) =>
  req<{ followup: CustomerFollowupRow }>(ws, `/customers/follow-ups/${id}`, { method: "PATCH", body });
export const deleteCustomerFollowup = (ws: string, id: string) =>
  req(ws, `/customers/follow-ups/${id}`, { method: "DELETE" });
