// Phase 6 API routes mounted under `/api/business` alongside Phase 5 routes.
// Covers Inventory, Multi-Location Transfers, Movements, Alerts, Batches,
// Suppliers, Purchase Orders & Receiving, and Advanced CRM (Tags, Segments,
// Follow-ups). Every handler verifies business workspace membership server-side.

import { Hono } from "hono";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import type { Env } from "../../../worker-configuration";
import type { AuthVariables } from "../middleware/auth-middleware";
import { requireAuthMiddleware } from "../middleware/auth-middleware";
import {
  businessCustomerFollowups,
  businessCustomers,
  businessCustomerTagAssignments,
  businessCustomerTags,
  businessInventoryAlerts,
  businessInventoryBalances,
  businessInventoryLocations,
  businessInventorySettings,
  businessProductBatches,
  businessProducts,
  businessPurchaseOrderItems,
  businessPurchaseOrders,
  businessPurchaseReceiptItems,
  businessPurchaseReceipts,
  businessStockMovements,
  businessSuppliers,
  businessTransactions,
} from "../../../worker/db/schema";
import {
  requireMinRole,
  resolveBusinessContext,
  validationError,
} from "./context";
import {
  applyStockMovement,
  ensureDefaultLocation,
  ensureInventorySettings,
  transferStockBetweenLocations,
} from "./inventory-service";
import { BusinessRuleError } from "./transactions";
import {
  FOLLOWUP_PRIORITIES,
  FOLLOWUP_PURPOSES,
  FOLLOWUP_STATUSES,
  INVENTORY_UNITS,
  PURCHASE_ORDER_STATUSES,
  roundQty,
  STOCK_MOVEMENT_TYPES,
} from "@/lib/business/phase6-constants";

export const phase6Routes = new Hono<{ Bindings: Env; Variables: AuthVariables }>();
phase6Routes.use("*", requireAuthMiddleware);

phase6Routes.onError((err, c) => {
  if (err instanceof BusinessRuleError) {
    return c.json({ error: err.message, code: err.code }, err.status);
  }
  throw err;
});

function uid(): string {
  return crypto.randomUUID();
}

const dateStr = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");

// =============================================================================
// 1. Inventory Settings & Overview
// =============================================================================

phase6Routes.get("/inventory/settings", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const settings = await ensureInventorySettings(ctx.db, ctx.workspaceId);
  return c.json({ settings });
});

const settingsPatchSchema = z.object({
  allowBackorders: z.boolean().optional(),
  defaultLocationId: z.string().trim().min(1).max(80).optional(),
});

phase6Routes.patch("/inventory/settings", async (c) => {
  const ctx = await resolveBusinessContext(c);
  requireMinRole(ctx, "admin", "update inventory settings");
  const parsed = settingsPatchSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return validationError(c, parsed.error);

  await ensureInventorySettings(ctx.db, ctx.workspaceId);
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { updatedAt: now };
  if (parsed.data.allowBackorders !== undefined) patch.allowBackorders = parsed.data.allowBackorders;
  if (parsed.data.defaultLocationId !== undefined) {
    const [loc] = await ctx.db
      .select({ id: businessInventoryLocations.id })
      .from(businessInventoryLocations)
      .where(
        and(
          eq(businessInventoryLocations.id, parsed.data.defaultLocationId),
          eq(businessInventoryLocations.workspaceId, ctx.workspaceId)
        )
      )
      .limit(1);
    if (!loc) return c.json({ error: "Location not found in this workspace." }, 404);
    patch.defaultLocationId = loc.id;
  }
  await ctx.db
    .update(businessInventorySettings)
    .set(patch)
    .where(eq(businessInventorySettings.workspaceId, ctx.workspaceId));
  const updated = await ensureInventorySettings(ctx.db, ctx.workspaceId);
  return c.json({ settings: updated });
});

phase6Routes.get("/inventory/overview", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const settings = await ensureInventorySettings(ctx.db, ctx.workspaceId);
  const [products, balances, movements, alerts, locations, pos] = await Promise.all([
    ctx.db
      .select()
      .from(businessProducts)
      .where(eq(businessProducts.workspaceId, ctx.workspaceId)),
    ctx.db
      .select()
      .from(businessInventoryBalances)
      .where(eq(businessInventoryBalances.workspaceId, ctx.workspaceId)),
    ctx.db
      .select()
      .from(businessStockMovements)
      .where(eq(businessStockMovements.workspaceId, ctx.workspaceId))
      .orderBy(desc(businessStockMovements.createdAt))
      .limit(12),
    ctx.db
      .select()
      .from(businessInventoryAlerts)
      .where(
        and(
          eq(businessInventoryAlerts.workspaceId, ctx.workspaceId),
          eq(businessInventoryAlerts.isRead, false)
        )
      )
      .orderBy(desc(businessInventoryAlerts.createdAt))
      .limit(20),
    ctx.db
      .select()
      .from(businessInventoryLocations)
      .where(
        and(
          eq(businessInventoryLocations.workspaceId, ctx.workspaceId),
          eq(businessInventoryLocations.isActive, true)
        )
      ),
    ctx.db
      .select()
      .from(businessPurchaseOrders)
      .where(eq(businessPurchaseOrders.workspaceId, ctx.workspaceId))
      .orderBy(desc(businessPurchaseOrders.orderDate))
      .limit(5),
  ]);

  const qtyByProduct = new Map<string, number>();
  const valByProduct = new Map<string, number>();
  for (const b of balances) {
    qtyByProduct.set(b.productId, roundQty((qtyByProduct.get(b.productId) ?? 0) + b.quantity));
    const unitVal = Math.max(0, b.quantity) * b.averageCostMinor;
    valByProduct.set(b.productId, Math.round((valByProduct.get(b.productId) ?? 0) + unitVal));
  }

  let totalActiveProducts = 0;
  let trackedProducts = 0;
  let totalStockUnits = 0;
  let totalValuationMinor = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;

  const productList = products.map((p) => {
    const qty = qtyByProduct.get(p.id) ?? 0;
    const valMinor = valByProduct.get(p.id) ?? Math.round(Math.max(0, qty) * p.costPerUnitMinor);
    if (p.isActive) totalActiveProducts++;
    let stockStatus: "untracked" | "in_stock" | "low_stock" | "out_of_stock" | "archived" = "untracked";
    if (!p.isActive) {
      stockStatus = "archived";
    } else if (p.trackInventory) {
      trackedProducts++;
      totalStockUnits = roundQty(totalStockUnits + qty);
      totalValuationMinor += valMinor;
      if (qty <= 0) {
        stockStatus = "out_of_stock";
        outOfStockCount++;
      } else if (qty <= p.minStockLevel) {
        stockStatus = "low_stock";
        lowStockCount++;
      } else {
        stockStatus = "in_stock";
      }
    }
    return {
      ...p,
      currentStock: qty,
      valuationMinor: valMinor,
      stockStatus,
    };
  });

  const prodNames = new Map(products.map((p) => [p.id, p.name]));
  const locNames = new Map(locations.map((l) => [l.id, l.name]));

  return c.json({
    settings,
    summary: {
      totalActiveProducts,
      trackedProducts,
      totalStockUnits,
      totalValuationMinor,
      lowStockCount,
      outOfStockCount,
      unreadAlertsCount: alerts.length,
      costingMethod: settings.costingMethod,
    },
    products: productList,
    locations,
    recentMovements: movements.map((m) => ({
      ...m,
      productName: prodNames.get(m.productId) ?? "Product",
      locationName: locNames.get(m.locationId) ?? "Location",
    })),
    alerts,
    recentPurchases: pos,
  });
});

// =============================================================================
// 2. Inventory Product Settings (toggle tracking, thresholds, units, barcode)
// =============================================================================

const invProductPatchSchema = z.object({
  trackInventory: z.boolean().optional(),
  unitOfMeasure: z.enum(INVENTORY_UNITS).optional(),
  minStockLevel: z.number().min(0).max(1_000_000).optional(),
  reorderQuantity: z.number().min(0).max(1_000_000).optional(),
  costPerUnitMinor: z.number().int().min(0).max(999_999_999_999).optional(),
  barcode: z.string().trim().max(80).nullable().optional(),
  defaultSupplierId: z.string().trim().max(80).nullable().optional(),
  openingStock: z.number().min(0).max(1_000_000).optional(),
  locationId: z.string().trim().max(80).optional(),
});

phase6Routes.patch("/inventory/products/:id", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const productId = c.req.param("id");
  const parsed = invProductPatchSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return validationError(c, parsed.error);

  const [existing] = await ctx.db
    .select()
    .from(businessProducts)
    .where(and(eq(businessProducts.id, productId), eq(businessProducts.workspaceId, ctx.workspaceId)))
    .limit(1);
  if (!existing) return c.json({ error: "Product not found in this business workspace." }, 404);

  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { updatedAt: now };
  if (parsed.data.trackInventory !== undefined) patch.trackInventory = parsed.data.trackInventory;
  if (parsed.data.unitOfMeasure !== undefined) patch.unitOfMeasure = parsed.data.unitOfMeasure;
  if (parsed.data.minStockLevel !== undefined) patch.minStockLevel = roundQty(parsed.data.minStockLevel);
  if (parsed.data.reorderQuantity !== undefined) patch.reorderQuantity = roundQty(parsed.data.reorderQuantity);
  if (parsed.data.costPerUnitMinor !== undefined) patch.costPerUnitMinor = parsed.data.costPerUnitMinor;
  if (parsed.data.barcode !== undefined) patch.barcode = parsed.data.barcode;
  if (parsed.data.defaultSupplierId !== undefined) patch.defaultSupplierId = parsed.data.defaultSupplierId;

  await ctx.db
    .update(businessProducts)
    .set(patch)
    .where(and(eq(businessProducts.id, productId), eq(businessProducts.workspaceId, ctx.workspaceId)));

  let openingMovement = null;
  if (parsed.data.openingStock && parsed.data.openingStock > 0) {
    openingMovement = await applyStockMovement({
      db: ctx.db,
      workspaceId: ctx.workspaceId,
      productId,
      locationId: parsed.data.locationId,
      movementType: "opening_stock",
      quantityDelta: parsed.data.openingStock,
      unitCostMinor: parsed.data.costPerUnitMinor ?? existing.costPerUnitMinor,
      reason: "Opening stock initialization",
      referenceType: "product",
      referenceId: productId,
      createdBy: ctx.actorUserId,
    });
  }

  const [updated] = await ctx.db
    .select()
    .from(businessProducts)
    .where(and(eq(businessProducts.id, productId), eq(businessProducts.workspaceId, ctx.workspaceId)))
    .limit(1);

  return c.json({ product: updated, openingMovement });
});

// =============================================================================
// 3. Locations & Transfers
// =============================================================================

phase6Routes.get("/inventory/locations", async (c) => {
  const ctx = await resolveBusinessContext(c);
  await ensureDefaultLocation(ctx.db, ctx.workspaceId);
  const [locations, balances] = await Promise.all([
    ctx.db
      .select()
      .from(businessInventoryLocations)
      .where(eq(businessInventoryLocations.workspaceId, ctx.workspaceId))
      .orderBy(desc(businessInventoryLocations.isDefault), businessInventoryLocations.name),
    ctx.db
      .select()
      .from(businessInventoryBalances)
      .where(eq(businessInventoryBalances.workspaceId, ctx.workspaceId)),
  ]);
  const unitsByLoc = new Map<string, number>();
  for (const b of balances) {
    unitsByLoc.set(b.locationId, roundQty((unitsByLoc.get(b.locationId) ?? 0) + b.quantity));
  }
  return c.json({
    locations: locations.map((l) => ({
      ...l,
      totalUnits: unitsByLoc.get(l.id) ?? 0,
    })),
  });
});

const locationCreateSchema = z.object({
  name: z.string().trim().min(1, "Location name is required.").max(100),
  description: z.string().trim().max(300).nullable().optional(),
});

phase6Routes.post("/inventory/locations", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const parsed = locationCreateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return validationError(c, parsed.error);
  const now = new Date().toISOString();
  const loc = {
    id: uid(),
    workspaceId: ctx.workspaceId,
    name: parsed.data.name,
    description: parsed.data.description ?? null,
    isDefault: false,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };
  await ctx.db.insert(businessInventoryLocations).values(loc);
  return c.json({ location: loc }, 201);
});

const locationPatchSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().max(300).nullable().optional(),
  isActive: z.boolean().optional(),
});

phase6Routes.patch("/inventory/locations/:id", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const locId = c.req.param("id");
  const parsed = locationPatchSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return validationError(c, parsed.error);
  const [existing] = await ctx.db
    .select()
    .from(businessInventoryLocations)
    .where(and(eq(businessInventoryLocations.id, locId), eq(businessInventoryLocations.workspaceId, ctx.workspaceId)))
    .limit(1);
  if (!existing) return c.json({ error: "Location not found." }, 404);
  const now = new Date().toISOString();
  await ctx.db
    .update(businessInventoryLocations)
    .set({ ...parsed.data, updatedAt: now })
    .where(and(eq(businessInventoryLocations.id, locId), eq(businessInventoryLocations.workspaceId, ctx.workspaceId)));
  const [updated] = await ctx.db
    .select()
    .from(businessInventoryLocations)
    .where(eq(businessInventoryLocations.id, locId))
    .limit(1);
  return c.json({ location: updated });
});

const transferSchema = z.object({
  productId: z.string().trim().min(1),
  fromLocationId: z.string().trim().min(1),
  toLocationId: z.string().trim().min(1),
  quantity: z.number().positive("Quantity must be greater than zero."),
  reason: z.string().trim().max(300).optional(),
});

phase6Routes.post("/inventory/transfers", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const parsed = transferSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return validationError(c, parsed.error);
  const result = await transferStockBetweenLocations({
    db: ctx.db,
    workspaceId: ctx.workspaceId,
    ...parsed.data,
    createdBy: ctx.actorUserId,
  });
  return c.json(result, 201);
});

// =============================================================================
// 4. Stock Movements, Adjustments, Batches & Alerts
// =============================================================================

phase6Routes.get("/inventory/movements", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const productId = c.req.query("productId");
  const locationId = c.req.query("locationId");
  const conditions = [eq(businessStockMovements.workspaceId, ctx.workspaceId)];
  if (productId) conditions.push(eq(businessStockMovements.productId, productId));
  if (locationId) conditions.push(eq(businessStockMovements.locationId, locationId));

  const [movements, products, locations] = await Promise.all([
    ctx.db
      .select()
      .from(businessStockMovements)
      .where(and(...conditions))
      .orderBy(desc(businessStockMovements.createdAt))
      .limit(150),
    ctx.db.select({ id: businessProducts.id, name: businessProducts.name, unitOfMeasure: businessProducts.unitOfMeasure }).from(businessProducts).where(eq(businessProducts.workspaceId, ctx.workspaceId)),
    ctx.db.select({ id: businessInventoryLocations.id, name: businessInventoryLocations.name }).from(businessInventoryLocations).where(eq(businessInventoryLocations.workspaceId, ctx.workspaceId)),
  ]);
  const pMap = new Map(products.map((p) => [p.id, p]));
  const lMap = new Map(locations.map((l) => [l.id, l.name]));
  return c.json({
    movements: movements.map((m) => ({
      ...m,
      productName: pMap.get(m.productId)?.name ?? "Product",
      unitOfMeasure: pMap.get(m.productId)?.unitOfMeasure ?? "pieces",
      locationName: lMap.get(m.locationId) ?? "Location",
    })),
  });
});

const adjustmentSchema = z.object({
  productId: z.string().trim().min(1),
  locationId: z.string().trim().optional(),
  movementType: z.enum(STOCK_MOVEMENT_TYPES).default("manual_adjustment"),
  quantityDelta: z.number().refine((n) => n !== 0, "Quantity change cannot be zero."),
  unitCostMinor: z.number().int().min(0).optional(),
  reason: z.string().trim().min(2, "Reason is required for stock adjustments.").max(300),
});

phase6Routes.post("/inventory/adjustments", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const parsed = adjustmentSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return validationError(c, parsed.error);
  const movement = await applyStockMovement({
    db: ctx.db,
    workspaceId: ctx.workspaceId,
    ...parsed.data,
    referenceType: "manual_adjustment",
    createdBy: ctx.actorUserId,
  });
  return c.json({ movement }, 201);
});

phase6Routes.get("/inventory/alerts", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const alerts = await ctx.db
    .select()
    .from(businessInventoryAlerts)
    .where(eq(businessInventoryAlerts.workspaceId, ctx.workspaceId))
    .orderBy(businessInventoryAlerts.isRead, desc(businessInventoryAlerts.createdAt))
    .limit(100);
  return c.json({ alerts });
});

phase6Routes.post("/inventory/alerts/:id/read", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const id = c.req.param("id");
  await ctx.db
    .update(businessInventoryAlerts)
    .set({ isRead: true })
    .where(and(eq(businessInventoryAlerts.id, id), eq(businessInventoryAlerts.workspaceId, ctx.workspaceId)));
  return c.json({ ok: true });
});

phase6Routes.get("/inventory/batches", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const batches = await ctx.db
    .select()
    .from(businessProductBatches)
    .where(eq(businessProductBatches.workspaceId, ctx.workspaceId))
    .orderBy(businessProductBatches.expiryDate)
    .limit(100);
  return c.json({ batches });
});

const batchSchema = z.object({
  productId: z.string().trim().min(1),
  locationId: z.string().trim().optional(),
  batchReference: z.string().trim().min(1).max(80),
  quantity: z.number().min(0),
  expiryDate: dateStr.nullable().optional(),
  receivedDate: dateStr,
});

phase6Routes.post("/inventory/batches", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const parsed = batchSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return validationError(c, parsed.error);
  const loc = parsed.data.locationId ?? (await ensureDefaultLocation(ctx.db, ctx.workspaceId)).id;
  const batch = {
    id: uid(),
    workspaceId: ctx.workspaceId,
    productId: parsed.data.productId,
    locationId: loc,
    batchReference: parsed.data.batchReference,
    quantity: roundQty(parsed.data.quantity),
    expiryDate: parsed.data.expiryDate ?? null,
    receivedDate: parsed.data.receivedDate,
    createdAt: new Date().toISOString(),
  };
  await ctx.db.insert(businessProductBatches).values(batch);
  return c.json({ batch }, 201);
});

// =============================================================================
// 5. Suppliers
// =============================================================================

phase6Routes.get("/suppliers", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const includeInactive = c.req.query("includeInactive") === "true";
  const conds = [eq(businessSuppliers.workspaceId, ctx.workspaceId)];
  if (!includeInactive) conds.push(eq(businessSuppliers.isActive, true));
  const suppliers = await ctx.db
    .select()
    .from(businessSuppliers)
    .where(and(...conds))
    .orderBy(businessSuppliers.name);
  return c.json({ suppliers });
});

const supplierSchema = z.object({
  name: z.string().trim().min(1, "Supplier name is required.").max(140),
  contactPerson: z.string().trim().max(120).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  email: z.string().trim().email("Enter a valid email.").or(z.literal("")).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

phase6Routes.post("/suppliers", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const parsed = supplierSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return validationError(c, parsed.error);
  const now = new Date().toISOString();
  const supplier = {
    id: uid(),
    workspaceId: ctx.workspaceId,
    name: parsed.data.name,
    contactPerson: parsed.data.contactPerson ?? null,
    phone: parsed.data.phone ?? null,
    email: parsed.data.email || null,
    address: parsed.data.address ?? null,
    notes: parsed.data.notes ?? null,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };
  await ctx.db.insert(businessSuppliers).values(supplier);
  return c.json({ supplier }, 201);
});

phase6Routes.get("/suppliers/:id", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const id = c.req.param("id");
  const [supplier] = await ctx.db
    .select()
    .from(businessSuppliers)
    .where(and(eq(businessSuppliers.id, id), eq(businessSuppliers.workspaceId, ctx.workspaceId)))
    .limit(1);
  if (!supplier) return c.json({ error: "Supplier not found." }, 404);
  const [purchases, products] = await Promise.all([
    ctx.db
      .select()
      .from(businessPurchaseOrders)
      .where(and(eq(businessPurchaseOrders.workspaceId, ctx.workspaceId), eq(businessPurchaseOrders.supplierId, id)))
      .orderBy(desc(businessPurchaseOrders.orderDate)),
    ctx.db
      .select()
      .from(businessProducts)
      .where(and(eq(businessProducts.workspaceId, ctx.workspaceId), eq(businessProducts.defaultSupplierId, id))),
  ]);
  return c.json({ supplier, purchases, products });
});

const supplierPatchSchema = supplierSchema.partial().extend({ isActive: z.boolean().optional() });

phase6Routes.patch("/suppliers/:id", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const id = c.req.param("id");
  const parsed = supplierPatchSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return validationError(c, parsed.error);
  const [existing] = await ctx.db
    .select()
    .from(businessSuppliers)
    .where(and(eq(businessSuppliers.id, id), eq(businessSuppliers.workspaceId, ctx.workspaceId)))
    .limit(1);
  if (!existing) return c.json({ error: "Supplier not found." }, 404);
  await ctx.db
    .update(businessSuppliers)
    .set({ ...parsed.data, email: parsed.data.email === "" ? null : parsed.data.email, updatedAt: new Date().toISOString() })
    .where(and(eq(businessSuppliers.id, id), eq(businessSuppliers.workspaceId, ctx.workspaceId)));
  const [updated] = await ctx.db.select().from(businessSuppliers).where(eq(businessSuppliers.id, id)).limit(1);
  return c.json({ supplier: updated });
});

// =============================================================================
// 6. Purchase Orders & Stock Receiving
// =============================================================================

phase6Routes.get("/purchases", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const [orders, suppliers] = await Promise.all([
    ctx.db
      .select()
      .from(businessPurchaseOrders)
      .where(eq(businessPurchaseOrders.workspaceId, ctx.workspaceId))
      .orderBy(desc(businessPurchaseOrders.createdAt)),
    ctx.db
      .select({ id: businessSuppliers.id, name: businessSuppliers.name })
      .from(businessSuppliers)
      .where(eq(businessSuppliers.workspaceId, ctx.workspaceId)),
  ]);
  const supMap = new Map(suppliers.map((s) => [s.id, s.name]));
  return c.json({
    purchases: orders.map((o) => ({
      ...o,
      supplierName: supMap.get(o.supplierId) ?? "Supplier",
    })),
  });
});

const poCreateSchema = z.object({
  supplierId: z.string().trim().min(1),
  orderDate: dateStr,
  expectedDeliveryDate: dateStr.nullable().optional(),
  additionalCostMinor: z.number().int().min(0).default(0),
  notes: z.string().trim().max(1000).nullable().optional(),
  status: z.enum(["draft", "ordered"]).default("ordered"),
  items: z
    .array(
      z.object({
        productId: z.string().trim().min(1),
        orderedQuantity: z.number().positive(),
        unitCostMinor: z.number().int().min(0),
      })
    )
    .min(1, "Add at least one product to the purchase order."),
});

phase6Routes.post("/purchases", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const parsed = poCreateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return validationError(c, parsed.error);

  const [sup] = await ctx.db
    .select({ id: businessSuppliers.id })
    .from(businessSuppliers)
    .where(and(eq(businessSuppliers.id, parsed.data.supplierId), eq(businessSuppliers.workspaceId, ctx.workspaceId)))
    .limit(1);
  if (!sup) return c.json({ error: "Supplier not found in this workspace." }, 404);

  const prodIds = [...new Set(parsed.data.items.map((i) => i.productId))];
  const prods = await ctx.db
    .select({ id: businessProducts.id })
    .from(businessProducts)
    .where(and(eq(businessProducts.workspaceId, ctx.workspaceId), inArray(businessProducts.id, prodIds)));
  if (prods.length !== prodIds.length) {
    return c.json({ error: "One or more products do not belong to this workspace." }, 400);
  }

  const now = new Date().toISOString();
  const poId = uid();
  const ref = `PO-${new Date().getFullYear()}-${Date.now().toString(36).toUpperCase().slice(-5)}`;

  let subtotal = 0;
  const itemRows = parsed.data.items.map((item) => {
    const qty = roundQty(item.orderedQuantity);
    const lineTotal = Math.round(qty * item.unitCostMinor);
    subtotal += lineTotal;
    return {
      id: uid(),
      purchaseOrderId: poId,
      productId: item.productId,
      orderedQuantity: qty,
      receivedQuantity: 0,
      unitCostMinor: item.unitCostMinor,
      lineTotalMinor: lineTotal,
    };
  });
  const total = subtotal + parsed.data.additionalCostMinor;

  const po = {
    id: poId,
    workspaceId: ctx.workspaceId,
    supplierId: parsed.data.supplierId,
    purchaseReference: ref,
    orderDate: parsed.data.orderDate,
    expectedDeliveryDate: parsed.data.expectedDeliveryDate ?? null,
    status: parsed.data.status,
    subtotalMinor: subtotal,
    additionalCostMinor: parsed.data.additionalCostMinor,
    totalMinor: total,
    notes: parsed.data.notes ?? null,
    createdBy: ctx.actorUserId,
    createdAt: now,
    updatedAt: now,
  };
  await ctx.db.insert(businessPurchaseOrders).values(po);
  await ctx.db.insert(businessPurchaseOrderItems).values(itemRows);

  // NOTE: Creating a purchase order never increases stock. Stock increases only on receiving.
  return c.json({ purchase: { ...po, items: itemRows } }, 201);
});

phase6Routes.get("/purchases/:id", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const id = c.req.param("id");
  const [po] = await ctx.db
    .select()
    .from(businessPurchaseOrders)
    .where(and(eq(businessPurchaseOrders.id, id), eq(businessPurchaseOrders.workspaceId, ctx.workspaceId)))
    .limit(1);
  if (!po) return c.json({ error: "Purchase order not found." }, 404);
  const [items, supplier, receipts, products] = await Promise.all([
    ctx.db.select().from(businessPurchaseOrderItems).where(eq(businessPurchaseOrderItems.purchaseOrderId, id)),
    ctx.db.select().from(businessSuppliers).where(eq(businessSuppliers.id, po.supplierId)).limit(1),
    ctx.db.select().from(businessPurchaseReceipts).where(eq(businessPurchaseReceipts.purchaseOrderId, id)).orderBy(desc(businessPurchaseReceipts.createdAt)),
    ctx.db.select({ id: businessProducts.id, name: businessProducts.name, unitOfMeasure: businessProducts.unitOfMeasure }).from(businessProducts).where(eq(businessProducts.workspaceId, ctx.workspaceId)),
  ]);
  const pMap = new Map(products.map((p) => [p.id, p]));
  return c.json({
    purchase: {
      ...po,
      supplierName: supplier[0]?.name ?? "Supplier",
      items: items.map((i) => ({
        ...i,
        productName: pMap.get(i.productId)?.name ?? "Product",
        unitOfMeasure: pMap.get(i.productId)?.unitOfMeasure ?? "pieces",
      })),
      receipts,
    },
  });
});

phase6Routes.patch("/purchases/:id", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const id = c.req.param("id");
  const parsed = z.object({ status: z.enum(PURCHASE_ORDER_STATUSES), notes: z.string().max(1000).nullable().optional() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return validationError(c, parsed.error);
  await ctx.db
    .update(businessPurchaseOrders)
    .set({ ...parsed.data, updatedAt: new Date().toISOString() })
    .where(and(eq(businessPurchaseOrders.id, id), eq(businessPurchaseOrders.workspaceId, ctx.workspaceId)));
  const [updated] = await ctx.db.select().from(businessPurchaseOrders).where(eq(businessPurchaseOrders.id, id)).limit(1);
  if (!updated) return c.json({ error: "Purchase order not found." }, 404);
  return c.json({ purchase: updated });
});

const receiveSchema = z.object({
  locationId: z.string().trim().optional(),
  receivedDate: dateStr,
  notes: z.string().trim().max(500).nullable().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().trim().min(1),
        receivedQuantity: z.number().min(0),
        acceptedQuantity: z.number().min(0),
        damagedQuantity: z.number().min(0).default(0),
      })
    )
    .min(1),
});

phase6Routes.post("/purchases/:id/receive", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const poId = c.req.param("id");
  const parsed = receiveSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return validationError(c, parsed.error);

  const [po] = await ctx.db
    .select()
    .from(businessPurchaseOrders)
    .where(and(eq(businessPurchaseOrders.id, poId), eq(businessPurchaseOrders.workspaceId, ctx.workspaceId)))
    .limit(1);
  if (!po) return c.json({ error: "Purchase order not found." }, 404);
  if (po.status === "cancelled") return c.json({ error: "Cannot receive a cancelled purchase order." }, 409);

  const locationId = parsed.data.locationId ?? (await ensureDefaultLocation(ctx.db, ctx.workspaceId)).id;
  const poItems = await ctx.db.select().from(businessPurchaseOrderItems).where(eq(businessPurchaseOrderItems.purchaseOrderId, poId));
  const poItemMap = new Map(poItems.map((i) => [i.productId, i]));

  const receiptId = uid();
  const receiptRef = `RCV-${Date.now().toString(36).toUpperCase().slice(-6)}`;
  const now = new Date().toISOString();

  await ctx.db.insert(businessPurchaseReceipts).values({
    id: receiptId,
    workspaceId: ctx.workspaceId,
    purchaseOrderId: poId,
    locationId,
    receiptReference: receiptRef,
    receivedDate: parsed.data.receivedDate,
    receivedBy: ctx.actorUserId,
    notes: parsed.data.notes ?? null,
    createdAt: now,
  });

  const receiptItemRows = [];
  for (const rItem of parsed.data.items) {
    const poItem = poItemMap.get(rItem.productId);
    if (!poItem) continue;
    const accepted = roundQty(rItem.acceptedQuantity);
    const damaged = roundQty(rItem.damagedQuantity);
    const received = roundQty(Math.max(rItem.receivedQuantity, accepted + damaged));
    receiptItemRows.push({
      id: uid(),
      receiptId,
      productId: rItem.productId,
      receivedQuantity: received,
      acceptedQuantity: accepted,
      damagedQuantity: damaged,
      unitCostMinor: poItem.unitCostMinor,
    });

    if (accepted > 0) {
      await applyStockMovement({
        db: ctx.db,
        workspaceId: ctx.workspaceId,
        productId: rItem.productId,
        locationId,
        movementType: "stock_received",
        quantityDelta: accepted,
        unitCostMinor: poItem.unitCostMinor,
        reason: `PO ${po.purchaseReference} receipt ${receiptRef}`,
        referenceType: "purchase_receipt",
        referenceId: receiptId,
        createdBy: ctx.actorUserId,
      });
      await ctx.db
        .update(businessPurchaseOrderItems)
        .set({ receivedQuantity: roundQty(poItem.receivedQuantity + accepted) })
        .where(eq(businessPurchaseOrderItems.id, poItem.id));
    }
  }
  if (receiptItemRows.length > 0) {
    await ctx.db.insert(businessPurchaseReceiptItems).values(receiptItemRows);
  }

  const updatedItems = await ctx.db.select().from(businessPurchaseOrderItems).where(eq(businessPurchaseOrderItems.purchaseOrderId, poId));
  const allReceived = updatedItems.every((i) => i.receivedQuantity >= i.orderedQuantity);
  const anyReceived = updatedItems.some((i) => i.receivedQuantity > 0);
  const nextStatus = allReceived ? "received" : anyReceived ? "partially_received" : po.status;

  await ctx.db
    .update(businessPurchaseOrders)
    .set({ status: nextStatus, updatedAt: now })
    .where(eq(businessPurchaseOrders.id, poId));

  return c.json({ receiptId, receiptReference: receiptRef, status: nextStatus }, 201);
});

// =============================================================================
// 7. Advanced CRM: Tags, Segmentation & Follow-ups
// =============================================================================

phase6Routes.get("/customers/tags", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const tags = await ctx.db
    .select()
    .from(businessCustomerTags)
    .where(eq(businessCustomerTags.workspaceId, ctx.workspaceId))
    .orderBy(businessCustomerTags.name);
  return c.json({ tags });
});

phase6Routes.post("/customers/tags", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const parsed = z.object({ name: z.string().trim().min(1).max(40) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return validationError(c, parsed.error);
  const tag = { id: uid(), workspaceId: ctx.workspaceId, name: parsed.data.name, createdAt: new Date().toISOString() };
  await ctx.db.insert(businessCustomerTags).values(tag).onConflictDoNothing();
  return c.json({ tag }, 201);
});

phase6Routes.post("/customers/:id/tags", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const customerId = c.req.param("id");
  const parsed = z.object({ tagId: z.string().trim().min(1) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return validationError(c, parsed.error);
  await ctx.db
    .insert(businessCustomerTagAssignments)
    .values({ id: uid(), workspaceId: ctx.workspaceId, customerId, tagId: parsed.data.tagId, createdAt: new Date().toISOString() })
    .onConflictDoNothing();
  return c.json({ ok: true }, 201);
});

phase6Routes.get("/customers/segments", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const [customers, txs] = await Promise.all([
    ctx.db
      .select()
      .from(businessCustomers)
      .where(and(eq(businessCustomers.workspaceId, ctx.workspaceId), isNull(businessCustomers.archivedAt))),
    ctx.db
      .select({ customerId: businessTransactions.customerId, totalMinor: businessTransactions.totalMinor, transactionDate: businessTransactions.transactionDate })
      .from(businessTransactions)
      .where(eq(businessTransactions.workspaceId, ctx.workspaceId)),
  ]);

  const now = Date.now();
  const sixtyDaysAgo = new Date(now - 60 * 86400_000).toISOString().slice(0, 10);
  const stats = new Map<string, { count: number; totalMinor: number; lastDate: string | null }>();
  for (const t of txs) {
    if (!t.customerId) continue;
    const prev = stats.get(t.customerId) ?? { count: 0, totalMinor: 0, lastDate: null };
    prev.count += 1;
    prev.totalMinor += t.totalMinor;
    if (!prev.lastDate || t.transactionDate > prev.lastDate) prev.lastDate = t.transactionDate;
    stats.set(t.customerId, prev);
  }

  const avgTotal = customers.length > 0
    ? customers.reduce((sum, cu) => sum + (stats.get(cu.id)?.totalMinor ?? 0), 0) / customers.length
    : 0;
  const highValueThreshold = Math.max(500_000, Math.round(avgTotal * 1.5)); // ≥ ₱5,000 or 1.5× average

  const segments: Record<string, Array<{ id: string; name: string; count: number; totalMinor: number; lastDate: string | null }>> = {
    new: [],
    returning: [],
    frequent: [],
    inactive: [],
    high_value: [],
  };

  for (const cu of customers) {
    const s = stats.get(cu.id) ?? { count: 0, totalMinor: 0, lastDate: null };
    const entry = { id: cu.id, name: cu.name, count: s.count, totalMinor: s.totalMinor, lastDate: s.lastDate };
    if (s.count <= 1 && (!s.lastDate || s.lastDate >= sixtyDaysAgo)) segments.new.push(entry);
    if (s.count >= 2) segments.returning.push(entry);
    if (s.count >= 5) segments.frequent.push(entry);
    if (!s.lastDate || s.lastDate < sixtyDaysAgo) segments.inactive.push(entry);
    if (s.totalMinor >= highValueThreshold) segments.high_value.push(entry);
  }

  return c.json({
    rules: {
      new: "0–1 recorded transactions within the last 60 days.",
      returning: "2 or more recorded transactions.",
      frequent: "5 or more recorded transactions.",
      inactive: "No recorded transaction in the last 60 days.",
      high_value: `Total recorded purchases ≥ ₱${(highValueThreshold / 100).toLocaleString("en-PH")}.`,
    },
    segments,
  });
});

phase6Routes.get("/customers/follow-ups", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const status = c.req.query("status");
  const conds = [eq(businessCustomerFollowups.workspaceId, ctx.workspaceId)];
  if (status && ["pending", "completed", "cancelled"].includes(status)) {
    conds.push(eq(businessCustomerFollowups.status, status));
  }
  const [followups, customers] = await Promise.all([
    ctx.db
      .select()
      .from(businessCustomerFollowups)
      .where(and(...conds))
      .orderBy(businessCustomerFollowups.dueDate),
    ctx.db
      .select({ id: businessCustomers.id, name: businessCustomers.name })
      .from(businessCustomers)
      .where(eq(businessCustomers.workspaceId, ctx.workspaceId)),
  ]);
  const cMap = new Map(customers.map((cu) => [cu.id, cu.name]));
  return c.json({
    followups: followups.map((f) => ({
      ...f,
      customerName: cMap.get(f.customerId) ?? "Customer",
    })),
  });
});

const followupCreateSchema = z.object({
  customerId: z.string().trim().min(1),
  title: z.string().trim().min(1, "Title is required.").max(140),
  purpose: z.enum(FOLLOWUP_PURPOSES).default("general"),
  dueDate: dateStr,
  priority: z.enum(FOLLOWUP_PRIORITIES).default("medium"),
  notes: z.string().trim().max(1000).nullable().optional(),
});

phase6Routes.post("/customers/follow-ups", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const parsed = followupCreateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return validationError(c, parsed.error);
  const [cust] = await ctx.db
    .select({ id: businessCustomers.id })
    .from(businessCustomers)
    .where(and(eq(businessCustomers.id, parsed.data.customerId), eq(businessCustomers.workspaceId, ctx.workspaceId)))
    .limit(1);
  if (!cust) return c.json({ error: "Customer not found in this workspace." }, 404);
  const now = new Date().toISOString();
  const row = {
    id: uid(),
    workspaceId: ctx.workspaceId,
    customerId: parsed.data.customerId,
    title: parsed.data.title,
    purpose: parsed.data.purpose,
    dueDate: parsed.data.dueDate,
    priority: parsed.data.priority,
    status: "pending" as const,
    notes: parsed.data.notes ?? null,
    createdBy: ctx.actorUserId,
    createdAt: now,
    updatedAt: now,
  };
  await ctx.db.insert(businessCustomerFollowups).values(row);
  return c.json({ followup: row }, 201);
});

const followupPatchSchema = z.object({
  title: z.string().trim().min(1).max(140).optional(),
  purpose: z.enum(FOLLOWUP_PURPOSES).optional(),
  dueDate: dateStr.optional(),
  priority: z.enum(FOLLOWUP_PRIORITIES).optional(),
  status: z.enum(FOLLOWUP_STATUSES).optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

phase6Routes.patch("/customers/follow-ups/:id", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const id = c.req.param("id");
  const parsed = followupPatchSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return validationError(c, parsed.error);
  const [existing] = await ctx.db
    .select()
    .from(businessCustomerFollowups)
    .where(and(eq(businessCustomerFollowups.id, id), eq(businessCustomerFollowups.workspaceId, ctx.workspaceId)))
    .limit(1);
  if (!existing) return c.json({ error: "Follow-up not found." }, 404);
  await ctx.db
    .update(businessCustomerFollowups)
    .set({ ...parsed.data, updatedAt: new Date().toISOString() })
    .where(and(eq(businessCustomerFollowups.id, id), eq(businessCustomerFollowups.workspaceId, ctx.workspaceId)));
  const [updated] = await ctx.db.select().from(businessCustomerFollowups).where(eq(businessCustomerFollowups.id, id)).limit(1);
  return c.json({ followup: updated });
});

phase6Routes.delete("/customers/follow-ups/:id", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const id = c.req.param("id");
  await ctx.db
    .delete(businessCustomerFollowups)
    .where(and(eq(businessCustomerFollowups.id, id), eq(businessCustomerFollowups.workspaceId, ctx.workspaceId)));
  return c.json({ ok: true });
});
