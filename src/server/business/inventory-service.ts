// Phase 6 Inventory, Stock Movement Ledger, Transfers & Alerts service.
// All mutations are workspace-scoped, auditable, and preserve exact PHP
// centavos (integer minor units) and 4-decimal quantity precision.

import { and, desc, eq } from "drizzle-orm";
import {
  businessInventoryAlerts,
  businessInventoryBalances,
  businessInventoryLocations,
  businessInventorySettings,
  businessProducts,
  businessStockMovements,
} from "../../../worker/db/schema";
import type { BusinessDb } from "./context";
import { BusinessRuleError } from "./transactions";
import {
  computeWeightedAverageCost,
  isWholeNumberUnit,
  roundQty,
  type StockMovementType,
} from "@/lib/business/phase6-constants";

function id(): string {
  return crypto.randomUUID();
}

export async function ensureInventorySettings(db: BusinessDb, workspaceId: string) {
  const [existing] = await db
    .select()
    .from(businessInventorySettings)
    .where(eq(businessInventorySettings.workspaceId, workspaceId))
    .limit(1);
  if (existing) return existing;

  const defaultLoc = await ensureDefaultLocation(db, workspaceId);
  const now = new Date().toISOString();
  await db
    .insert(businessInventorySettings)
    .values({
      workspaceId,
      costingMethod: "weighted_average",
      allowBackorders: false,
      defaultLocationId: defaultLoc.id,
      updatedAt: now,
    })
    .onConflictDoNothing();

  const [created] = await db
    .select()
    .from(businessInventorySettings)
    .where(eq(businessInventorySettings.workspaceId, workspaceId))
    .limit(1);
  return created!;
}

export async function ensureDefaultLocation(db: BusinessDb, workspaceId: string) {
  const [existing] = await db
    .select()
    .from(businessInventoryLocations)
    .where(
      and(
        eq(businessInventoryLocations.workspaceId, workspaceId),
        eq(businessInventoryLocations.isActive, true)
      )
    )
    .orderBy(desc(businessInventoryLocations.isDefault))
    .limit(1);
  if (existing) return existing;

  const now = new Date().toISOString();
  const loc = {
    id: id(),
    workspaceId,
    name: "Main Store",
    description: "Default inventory location",
    isDefault: true,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };
  await db.insert(businessInventoryLocations).values(loc);
  return loc;
}

export interface ApplyStockMovementInput {
  db: BusinessDb;
  workspaceId: string;
  productId: string;
  locationId?: string | null;
  movementType: StockMovementType;
  quantityDelta: number; // signed (+ increases, - decreases)
  unitCostMinor?: number;
  reason: string;
  referenceType?: string | null;
  referenceId?: string | null;
  createdBy: string;
  /** Override workspace backorder setting when needed (e.g., sale check). */
  allowNegative?: boolean;
}

export async function applyStockMovement(input: ApplyStockMovementInput) {
  const { db, workspaceId, productId } = input;
  const delta = roundQty(input.quantityDelta);
  if (!Number.isFinite(delta) || delta === 0) {
    throw new BusinessRuleError(400, "INVALID_QUANTITY", "Quantity change must be a non-zero number.");
  }
  const reason = input.reason.trim();
  if (!reason) {
    throw new BusinessRuleError(400, "REASON_REQUIRED", "A reason is required for every stock movement.");
  }

  const [product] = await db
    .select()
    .from(businessProducts)
    .where(and(eq(businessProducts.id, productId), eq(businessProducts.workspaceId, workspaceId)))
    .limit(1);
  if (!product) {
    throw new BusinessRuleError(404, "PRODUCT_NOT_FOUND", "Product not found in this business workspace.");
  }

  if (isWholeNumberUnit(product.unitOfMeasure) && !Number.isInteger(delta)) {
    throw new BusinessRuleError(
      400,
      "INVALID_UNIT_PRECISION",
      `Quantity must be a whole number for unit "${product.unitOfMeasure}".`
    );
  }

  const settings = await ensureInventorySettings(db, workspaceId);
  let locationId = input.locationId || settings.defaultLocationId;
  if (!locationId) {
    const defLoc = await ensureDefaultLocation(db, workspaceId);
    locationId = defLoc.id;
  }

  const [location] = await db
    .select()
    .from(businessInventoryLocations)
    .where(
      and(
        eq(businessInventoryLocations.id, locationId),
        eq(businessInventoryLocations.workspaceId, workspaceId)
      )
    )
    .limit(1);
  if (!location) {
    throw new BusinessRuleError(404, "LOCATION_NOT_FOUND", "Inventory location not found in this workspace.");
  }

  const [balance] = await db
    .select()
    .from(businessInventoryBalances)
    .where(
      and(
        eq(businessInventoryBalances.workspaceId, workspaceId),
        eq(businessInventoryBalances.productId, productId),
        eq(businessInventoryBalances.locationId, location.id)
      )
    )
    .limit(1);

  const prevQty = roundQty(balance?.quantity ?? 0);
  const newQty = roundQty(prevQty + delta);
  const allowNeg = input.allowNegative ?? settings.allowBackorders;

  if (newQty < 0 && !allowNeg) {
    throw new BusinessRuleError(
      409,
      "INSUFFICIENT_STOCK",
      `Insufficient stock for "${product.name}" at ${location.name}. Available: ${prevQty} ${product.unitOfMeasure}, requested deduction: ${Math.abs(delta)}.`
    );
  }

  const prevAvgCost = balance?.averageCostMinor ?? product.costPerUnitMinor ?? 0;
  const effectiveUnitCost =
    input.unitCostMinor !== undefined ? Math.max(0, Math.round(input.unitCostMinor)) : prevAvgCost;

  const shouldRecomputeAvg =
    delta > 0 &&
    (input.movementType === "opening_stock" || input.movementType === "stock_received") &&
    effectiveUnitCost >= 0;
  const newAvgCost = shouldRecomputeAvg
    ? computeWeightedAverageCost(prevQty, prevAvgCost, delta, effectiveUnitCost)
    : prevAvgCost;

  const now = new Date().toISOString();
  if (balance) {
    await db
      .update(businessInventoryBalances)
      .set({
        quantity: newQty,
        averageCostMinor: newAvgCost,
        updatedAt: now,
      })
      .where(
        and(
          eq(businessInventoryBalances.id, balance.id),
          eq(businessInventoryBalances.workspaceId, workspaceId)
        )
      );
  } else {
    await db.insert(businessInventoryBalances).values({
      id: id(),
      workspaceId,
      productId,
      locationId: location.id,
      quantity: newQty,
      averageCostMinor: newAvgCost,
      updatedAt: now,
    });
  }

  // Keep product's reference cost aligned with weighted average when stock is received.
  if (shouldRecomputeAvg && newAvgCost !== product.costPerUnitMinor) {
    await db
      .update(businessProducts)
      .set({ costPerUnitMinor: newAvgCost, updatedAt: now })
      .where(and(eq(businessProducts.id, productId), eq(businessProducts.workspaceId, workspaceId)));
  }

  const movementId = id();
  await db.insert(businessStockMovements).values({
    id: movementId,
    workspaceId,
    productId,
    locationId: location.id,
    movementType: input.movementType,
    quantityDelta: delta,
    previousQuantity: prevQty,
    newQuantity: newQty,
    unitCostMinor: effectiveUnitCost,
    referenceType: input.referenceType ?? null,
    referenceId: input.referenceId ?? null,
    reason,
    createdBy: input.createdBy,
    createdAt: now,
  });

  // Evaluate stock alerts for tracked products.
  if (product.trackInventory) {
    if (newQty <= 0) {
      await db.insert(businessInventoryAlerts).values({
        id: id(),
        workspaceId,
        productId,
        locationId: location.id,
        alertType: "out_of_stock",
        title: `Out of stock: ${product.name}`,
        message: `${product.name} reached ${newQty} ${product.unitOfMeasure} at ${location.name}.`,
        isRead: false,
        createdAt: now,
      });
    } else if (newQty <= product.minStockLevel) {
      await db.insert(businessInventoryAlerts).values({
        id: id(),
        workspaceId,
        productId,
        locationId: location.id,
        alertType: "low_stock",
        title: `Low stock: ${product.name}`,
        message: `${product.name} is at ${newQty} ${product.unitOfMeasure} (minimum threshold: ${product.minStockLevel}) at ${location.name}.`,
        isRead: false,
        createdAt: now,
      });
    }
    if (
      input.movementType === "manual_adjustment" &&
      Math.abs(delta) >= Math.max(10, product.minStockLevel * 2)
    ) {
      await db.insert(businessInventoryAlerts).values({
        id: id(),
        workspaceId,
        productId,
        locationId: location.id,
        alertType: "unusual_adjustment",
        title: `Large manual adjustment: ${product.name}`,
        message: `Manual adjustment of ${delta > 0 ? "+" : ""}${delta} ${product.unitOfMeasure} at ${location.name}. Reason: ${reason}`,
        isRead: false,
        createdAt: now,
      });
    }
  }

  return {
    movementId,
    productId,
    locationId: location.id,
    previousQuantity: prevQty,
    newQuantity: newQty,
    averageCostMinor: newAvgCost,
  };
}

export async function transferStockBetweenLocations(input: {
  db: BusinessDb;
  workspaceId: string;
  productId: string;
  fromLocationId: string;
  toLocationId: string;
  quantity: number;
  reason?: string;
  createdBy: string;
}) {
  const qty = roundQty(input.quantity);
  if (qty <= 0) {
    throw new BusinessRuleError(400, "INVALID_QUANTITY", "Transfer quantity must be greater than zero.");
  }
  if (input.fromLocationId === input.toLocationId) {
    throw new BusinessRuleError(400, "SAME_LOCATION", "Source and destination locations must be different.");
  }

  // Verify both locations belong to this workspace before touching balances.
  const [fromLoc] = await input.db
    .select()
    .from(businessInventoryLocations)
    .where(
      and(
        eq(businessInventoryLocations.id, input.fromLocationId),
        eq(businessInventoryLocations.workspaceId, input.workspaceId)
      )
    )
    .limit(1);
  const [toLoc] = await input.db
    .select()
    .from(businessInventoryLocations)
    .where(
      and(
        eq(businessInventoryLocations.id, input.toLocationId),
        eq(businessInventoryLocations.workspaceId, input.workspaceId)
      )
    )
    .limit(1);
  if (!fromLoc || !toLoc) {
    throw new BusinessRuleError(404, "LOCATION_NOT_FOUND", "Both locations must belong to this business workspace.");
  }

  const transferRef = `TRF-${Date.now().toString(36).toUpperCase()}`;
  const reason = input.reason?.trim() || `Transfer from ${fromLoc.name} to ${toLoc.name}`;

  const outMov = await applyStockMovement({
    db: input.db,
    workspaceId: input.workspaceId,
    productId: input.productId,
    locationId: fromLoc.id,
    movementType: "transfer_out",
    quantityDelta: -qty,
    reason,
    referenceType: "stock_transfer",
    referenceId: transferRef,
    createdBy: input.createdBy,
    allowNegative: false,
  });

  const inMov = await applyStockMovement({
    db: input.db,
    workspaceId: input.workspaceId,
    productId: input.productId,
    locationId: toLoc.id,
    movementType: "transfer_in",
    quantityDelta: qty,
    unitCostMinor: outMov.averageCostMinor,
    reason,
    referenceType: "stock_transfer",
    referenceId: transferRef,
    createdBy: input.createdBy,
    allowNegative: true,
  });

  return { transferReference: transferRef, outMovement: outMov, inMovement: inMov };
}

/**
 * Automatically deducts stock for inventory-tracked product line items when a
 * sale is finalized. Services and untracked products are never deducted.
 */
export async function deductStockForSaleItems(input: {
  db: BusinessDb;
  workspaceId: string;
  transactionId: string;
  transactionReference: string;
  items: Array<{ itemType: string; itemReferenceId?: string | null; quantity: number }>;
  createdBy: string;
  locationId?: string | null;
}) {
  const trackedItems: Array<{ productId: string; quantity: number; unitCostMinor: number }> = [];
  for (const item of input.items) {
    if (item.itemType !== "product" || !item.itemReferenceId) continue;
    const [prod] = await input.db
      .select()
      .from(businessProducts)
      .where(
        and(
          eq(businessProducts.id, item.itemReferenceId),
          eq(businessProducts.workspaceId, input.workspaceId)
        )
      )
      .limit(1);
    if (prod && prod.trackInventory) {
      trackedItems.push({
        productId: prod.id,
        quantity: item.quantity,
        unitCostMinor: prod.costPerUnitMinor,
      });
    }
  }
  if (trackedItems.length === 0) return [];

  const settings = await ensureInventorySettings(input.db, input.workspaceId);
  const locationId = input.locationId || settings.defaultLocationId;

  // Validate stock across all tracked items before deducting any.
  const results = [];
  for (const ti of trackedItems) {
    const res = await applyStockMovement({
      db: input.db,
      workspaceId: input.workspaceId,
      productId: ti.productId,
      locationId,
      movementType: "sale_deduction",
      quantityDelta: -ti.quantity,
      unitCostMinor: ti.unitCostMinor,
      reason: `Sale ${input.transactionReference}`,
      referenceType: "transaction",
      referenceId: input.transactionId,
      createdBy: input.createdBy,
    });
    results.push(res);
  }
  return results;
}
