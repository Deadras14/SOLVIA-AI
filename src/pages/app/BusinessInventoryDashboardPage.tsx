import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeftRight,
  Boxes,
  Check,
  MapPin,
  Package,
  Plus,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ErrorBlock,
  Field,
  LoadingBlock,
  MiniEmpty,
  Modal,
  SectionCard,
  StatCard,
} from "@/features/personal/ui";
import { BusinessLayout } from "@/features/business/BusinessLayout";
import { useBusiness } from "@/features/business/context";
import { useBusinessData } from "@/features/business/use-business";
import { BusinessNotice, type BusinessFlash } from "@/features/business/BusinessNotice";
import { inputClass, selectClass } from "@/features/business/form-ui";
import { bizMoney, useBizT } from "@/lib/business/i18n";
import { businessErrorMessage } from "@/lib/business/api";
import {
  createInventoryLocation,
  createStockAdjustment,
  getInventoryOverview,
  listInventoryLocations,
  listStockMovements,
  markInventoryAlertRead,
  transferInventoryStock,
  updateInventoryProduct,
  type InventoryProductRow,
} from "@/lib/business/phase6-api";
import {
  INVENTORY_UNITS,
  STOCK_MOVEMENT_LABELS,
  STOCK_MOVEMENT_TYPES,
  type InventoryUnit,
  type StockMovementType,
} from "@/lib/business/phase6-constants";
import { cn } from "@/lib/utilities/cn";

export type InventoryTab = "overview" | "products" | "locations" | "movements" | "low_stock";

function stockBadge(status: InventoryProductRow["stockStatus"]) {
  switch (status) {
    case "in_stock":
      return "border-[#B6F184] bg-[#B6F184]/25 text-[#101014]";
    case "low_stock":
      return "border-amber-200 bg-amber-50 text-amber-900";
    case "out_of_stock":
      return "border-rose-200 bg-rose-50 text-rose-700";
    default:
      return "border-[#E8E8E3] bg-[#F1F1EC] text-[#777780]";
  }
}

export default function BusinessInventoryDashboardPage({ initialTab = "overview" }: { initialTab?: InventoryTab }) {
  const { activeWorkspaceId } = useBusiness();
  const { language, bt } = useBizT();
  const [tab, setTab] = useState<InventoryTab>(initialTab);
  const [filter, setFilter] = useState<"all" | "in_stock" | "low_stock" | "out_of_stock" | "archived">("all");
  const [flash, setFlash] = useState<BusinessFlash | null>(null);

  // Modals
  const [editingProduct, setEditingProduct] = useState<InventoryProductRow | null>(null);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [locOpen, setLocOpen] = useState(false);

  // Product tracking form
  const [trackInv, setTrackInv] = useState(true);
  const [unit, setUnit] = useState<InventoryUnit>("pieces");
  const [minStock, setMinStock] = useState("5");
  const [reorderQty, setReorderQty] = useState("10");
  const [openingStock, setOpeningStock] = useState("");
  const [costPesos, setCostPesos] = useState("");

  // Adjustment form
  const [adjProdId, setAdjProdId] = useState("");
  const [adjType, setAdjType] = useState<StockMovementType>("manual_adjustment");
  const [adjDelta, setAdjDelta] = useState("");
  const [adjReason, setAdjReason] = useState("");

  // Transfer form
  const [trfProdId, setTrfProdId] = useState("");
  const [trfFrom, setTrfFrom] = useState("");
  const [trfTo, setTrfTo] = useState("");
  const [trfQty, setTrfQty] = useState("");
  const [trfReason, setTrfReason] = useState("");

  // Location form
  const [locName, setLocName] = useState("");
  const [locDesc, setLocDesc] = useState("");

  const overviewReq = useBusinessData((ws) => getInventoryOverview(ws), []);
  const locsReq = useBusinessData((ws) => listInventoryLocations(ws), []);
  const movsReq = useBusinessData((ws) => listStockMovements(ws), []);

  const ov = overviewReq.data;
  const products = useMemo(() => ov?.products ?? [], [ov?.products]);
  const locations = locsReq.data?.locations ?? [];
  const movements = movsReq.data?.movements ?? [];

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      if (filter === "all") return true;
      return p.stockStatus === filter;
    });
  }, [products, filter]);

  function reloadAll() {
    overviewReq.reload();
    locsReq.reload();
    movsReq.reload();
  }

  function openTrackModal(p: InventoryProductRow) {
    setEditingProduct(p);
    setTrackInv(p.trackInventory);
    setUnit(p.unitOfMeasure);
    setMinStock(String(p.minStockLevel));
    setReorderQty(String(p.reorderQuantity));
    setOpeningStock("");
    setCostPesos(p.costPerUnitMinor > 0 ? (p.costPerUnitMinor / 100).toFixed(2) : "");
  }

  async function saveTracking(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspaceId || !editingProduct) return;
    try {
      const costMinor = costPesos.trim() ? Math.round(Number(costPesos) * 100) : 0;
      const openVal = openingStock.trim() ? Number(openingStock) : undefined;
      await updateInventoryProduct(activeWorkspaceId, editingProduct.id, {
        trackInventory: trackInv,
        unitOfMeasure: unit,
        minStockLevel: Number(minStock) || 0,
        reorderQuantity: Number(reorderQty) || 0,
        costPerUnitMinor: Number.isFinite(costMinor) ? Math.max(0, costMinor) : 0,
        openingStock: openVal && openVal > 0 ? openVal : undefined,
      });
      setFlash({ tone: "success", text: `Updated inventory settings for ${editingProduct.name}.` });
      setEditingProduct(null);
      reloadAll();
    } catch (err) {
      setFlash({ tone: "danger", text: businessErrorMessage(err) });
    }
  }

  async function submitAdjustment(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspaceId) return;
    try {
      await createStockAdjustment(activeWorkspaceId, {
        productId: adjProdId,
        movementType: adjType,
        quantityDelta: Number(adjDelta),
        reason: adjReason,
      });
      setFlash({ tone: "success", text: "Stock adjustment recorded in movement ledger." });
      setAdjustOpen(false);
      setAdjDelta("");
      setAdjReason("");
      reloadAll();
    } catch (err) {
      setFlash({ tone: "danger", text: businessErrorMessage(err) });
    }
  }

  async function submitTransfer(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspaceId) return;
    try {
      await transferInventoryStock(activeWorkspaceId, {
        productId: trfProdId,
        fromLocationId: trfFrom,
        toLocationId: trfTo,
        quantity: Number(trfQty),
        reason: trfReason || undefined,
      });
      setFlash({ tone: "success", text: "Stock transferred between locations atomically." });
      setTransferOpen(false);
      setTrfQty("");
      setTrfReason("");
      reloadAll();
    } catch (err) {
      setFlash({ tone: "danger", text: businessErrorMessage(err) });
    }
  }

  async function submitLocation(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspaceId || !locName.trim()) return;
    try {
      await createInventoryLocation(activeWorkspaceId, {
        name: locName.trim(),
        description: locDesc.trim() || null,
      });
      setFlash({ tone: "success", text: "Inventory location added." });
      setLocOpen(false);
      setLocName("");
      setLocDesc("");
      reloadAll();
    } catch (err) {
      setFlash({ tone: "danger", text: businessErrorMessage(err) });
    }
  }

  async function dismissAlert(id: string) {
    if (!activeWorkspaceId) return;
    await markInventoryAlertRead(activeWorkspaceId, id);
    overviewReq.reload();
  }

  return (
    <BusinessLayout
      page="inventory"
      title={bt("Inventory & Stock")}
      subtitle={bt("Multi-location stock ledger, weighted average costing, low-stock alerts, and automatic sales deductions.")}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={reloadAll}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
          <Button variant="outline" size="sm" onClick={() => setTransferOpen(true)}>
            <ArrowLeftRight className="h-3.5 w-3.5" />
            Transfer
          </Button>
          <Button variant="accent" size="sm" onClick={() => setAdjustOpen(true)}>
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Adjust Stock
          </Button>
        </div>
      }
    >
      <div className="space-y-6">
        <BusinessNotice flash={flash} onDismiss={() => setFlash(null)} />

        {/* Tabs */}
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["overview", "Overview"],
              ["products", "Products & Stock"],
              ["locations", "Locations"],
              ["movements", "Movement Ledger"],
              ["low_stock", `Alerts (${ov?.summary.unreadAlertsCount ?? 0})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={cn(
                "cursor-pointer rounded-full px-4 py-2 text-xs font-semibold transition-colors",
                tab === key
                  ? "bg-[#101014] text-[#B6F184]"
                  : "border border-[#E8E8E3] bg-white text-[#4b4b55] hover:bg-[#FAFAF7]"
              )}
            >
              {label}
            </button>
          ))}
          <Link
            to="/app/business/suppliers"
            className="rounded-full border border-[#E8E8E3] bg-white px-4 py-2 text-xs font-semibold text-[#4b4b55] hover:bg-[#FAFAF7]"
          >
            Suppliers
          </Link>
          <Link
            to="/app/business/purchases"
            className="rounded-full border border-[#E8E8E3] bg-white px-4 py-2 text-xs font-semibold text-[#4b4b55] hover:bg-[#FAFAF7]"
          >
            Purchase Orders
          </Link>
        </div>

        {overviewReq.loading ? (
          <LoadingBlock label="Loading inventory data…" />
        ) : overviewReq.error ? (
          <ErrorBlock message={overviewReq.error} onRetry={reloadAll} />
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Active products"
                value={String(ov?.summary.totalActiveProducts ?? 0)}
                hint={`${ov?.summary.trackedProducts ?? 0} tracked`}
                icon={<Package className="h-4 w-4" />}
              />
              <StatCard
                label="Total recorded stock"
                value={String(ov?.summary.totalStockUnits ?? 0)}
                hint={`${locations.length} location(s)`}
                icon={<Boxes className="h-4 w-4" />}
              />
              <StatCard
                label="Inventory valuation"
                value={bizMoney(ov?.summary.totalValuationMinor ?? 0, language)}
                hint="Weighted average cost"
                tone="accent"
              />
              <StatCard
                label="Low / out of stock"
                value={`${ov?.summary.lowStockCount ?? 0} / ${ov?.summary.outOfStockCount ?? 0}`}
                hint={`${ov?.summary.unreadAlertsCount ?? 0} unread alerts`}
                icon={<AlertTriangle className="h-4 w-4" />}
              />
            </div>

            {(tab === "overview" || tab === "products") && (
              <SectionCard
                title="Product stock levels"
                description="Click Track / Edit to enable inventory tracking, set minimum thresholds, or initialize opening stock."
              >
                <div className="mb-4 flex flex-wrap gap-1.5">
                  {(["all", "in_stock", "low_stock", "out_of_stock", "archived"] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setFilter(f)}
                      className={cn(
                        "cursor-pointer rounded-full px-3 py-1 text-[11px] font-semibold capitalize",
                        filter === f ? "bg-[#101014] text-white" : "border border-[#E8E8E3] text-[#777780]"
                      )}
                    >
                      {f.replace("_", " ")}
                    </button>
                  ))}
                </div>
                {filteredProducts.length === 0 ? (
                  <MiniEmpty
                    title="No matching products"
                    description="Add products in Products, then configure inventory tracking here."
                    action={
                      <Link to="/app/business/products">
                        <Button size="sm">Go to Products</Button>
                      </Link>
                    }
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#E8E8E3] text-[#777780]">
                        <tr>
                          <th className="py-2 pr-3">Product</th>
                          <th className="py-2 pr-3">Status</th>
                          <th className="py-2 pr-3 text-right">Stock</th>
                          <th className="py-2 pr-3 text-right">Min / Reorder</th>
                          <th className="py-2 pr-3 text-right">Avg Cost</th>
                          <th className="py-2 pr-3 text-right">Value</th>
                          <th className="py-2 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E8E8E3]">
                        {filteredProducts.map((p) => (
                          <tr key={p.id}>
                            <td className="py-2.5 pr-3">
                              <p className="font-semibold text-[#101014]">{p.name}</p>
                              <p className="text-[11px] text-[#777780]">
                                {p.sku ? `${p.sku} · ` : ""}{p.category} · {p.unitOfMeasure}
                              </p>
                            </td>
                            <td className="py-2.5 pr-3">
                              <span className={cn("inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize", stockBadge(p.stockStatus))}>
                                {p.stockStatus.replace("_", " ")}
                              </span>
                            </td>
                            <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">
                              {p.trackInventory ? `${p.currentStock}` : "—"}
                            </td>
                            <td className="py-2.5 pr-3 text-right tabular-nums text-[#777780]">
                              {p.minStockLevel} / {p.reorderQuantity}
                            </td>
                            <td className="py-2.5 pr-3 text-right tabular-nums">{bizMoney(p.costPerUnitMinor, language)}</td>
                            <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">{bizMoney(p.valuationMinor, language)}</td>
                            <td className="py-2.5 text-right">
                              <Button size="sm" variant="outline" onClick={() => openTrackModal(p)}>
                                Track / Edit
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </SectionCard>
            )}

            {tab === "locations" && (
              <SectionCard
                title="Inventory locations"
                description="Track stock across stores, warehouses, kitchens, or branches."
                action={
                  <Button size="sm" onClick={() => setLocOpen(true)}>
                    <Plus className="h-3.5 w-3.5" /> Add Location
                  </Button>
                }
              >
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {locations.map((loc) => (
                    <div key={loc.id} className="rounded-2xl border border-[#E8E8E3] bg-[#FAFAF7] p-4">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1.5 font-semibold text-[#101014]">
                          <MapPin className="h-4 w-4" /> {loc.name}
                        </span>
                        {loc.isDefault && (
                          <span className="rounded-full bg-[#101014] px-2 py-0.5 text-[10px] font-semibold text-[#B6F184]">
                            Default
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-[#777780]">{loc.description || "Active inventory location"}</p>
                      <p className="mt-3 text-sm font-semibold tabular-nums text-[#101014]">
                        {loc.totalUnits ?? 0} total units
                      </p>
                    </div>
                  ))}
                </div>
              </SectionCard>
            )}

            {(tab === "overview" || tab === "movements") && (
              <SectionCard title="Stock movement ledger" description="Every stock change is audited with previous and new quantities.">
                {movements.length === 0 ? (
                  <MiniEmpty title="No stock movements yet" description="Initialize opening stock, receive a PO, or record a sale to populate the ledger." />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#E8E8E3] text-[#777780]">
                        <tr>
                          <th className="py-2 pr-3">Product</th>
                          <th className="py-2 pr-3">Type</th>
                          <th className="py-2 pr-3">Location</th>
                          <th className="py-2 pr-3 text-right">Change</th>
                          <th className="py-2 pr-3 text-right">Balance</th>
                          <th className="py-2">Reason</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E8E8E3]">
                        {movements.slice(0, tab === "overview" ? 8 : 100).map((m) => (
                          <tr key={m.id}>
                            <td className="py-2.5 pr-3 font-semibold text-[#101014]">{m.productName}</td>
                            <td className="py-2.5 pr-3">{STOCK_MOVEMENT_LABELS[m.movementType] ?? m.movementType}</td>
                            <td className="py-2.5 pr-3 text-[#777780]">{m.locationName}</td>
                            <td className={cn("py-2.5 pr-3 text-right font-semibold tabular-nums", m.quantityDelta >= 0 ? "text-emerald-700" : "text-rose-700")}>
                              {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                            </td>
                            <td className="py-2.5 pr-3 text-right tabular-nums text-[#777780]">
                              {m.previousQuantity} → {m.newQuantity}
                            </td>
                            <td className="py-2.5 text-[#4b4b55]">{m.reason}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </SectionCard>
            )}

            {tab === "low_stock" && (
              <SectionCard title="Inventory alerts" description="Low-stock, out-of-stock, and large manual adjustment alerts.">
                {(ov?.alerts ?? []).length === 0 ? (
                  <MiniEmpty title="No unread alerts" description="Alerts appear automatically when tracked products drop to or below minimum stock." />
                ) : (
                  <div className="space-y-2.5">
                    {(ov?.alerts ?? []).map((a) => (
                      <div key={a.id} className="flex items-start justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs">
                        <div>
                          <p className="font-semibold text-amber-950">{a.title}</p>
                          <p className="mt-0.5 text-amber-900">{a.message}</p>
                        </div>
                        <Button size="sm" variant="outline" onClick={() => dismissAlert(a.id)}>
                          <Check className="h-3.5 w-3.5" /> Mark read
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </SectionCard>
            )}
          </>
        )}
      </div>

      {/* Track / edit product inventory modal */}
      <Modal open={Boolean(editingProduct)} onClose={() => setEditingProduct(null)} title={`Inventory: ${editingProduct?.name ?? ""}`}>
        <form onSubmit={saveTracking} className="space-y-4">
          <label className="flex items-center gap-2 text-sm font-medium text-[#101014]">
            <input type="checkbox" checked={trackInv} onChange={(e) => setTrackInv(e.target.checked)} className="h-4 w-4" />
            Track inventory for this product
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Unit of measure">
              <select value={unit} onChange={(e) => setUnit(e.target.value as InventoryUnit)} className={selectClass}>
                {INVENTORY_UNITS.map((u) => (
                  <option key={u} value={u}>{u}</option>
                ))}
              </select>
            </Field>
            <Field label="Cost per unit (PHP)">
              <input value={costPesos} onChange={(e) => setCostPesos(e.target.value)} placeholder="0.00" className={inputClass} />
            </Field>
            <Field label="Minimum stock threshold">
              <input value={minStock} onChange={(e) => setMinStock(e.target.value)} className={inputClass} />
            </Field>
            <Field label="Reorder quantity">
              <input value={reorderQty} onChange={(e) => setReorderQty(e.target.value)} className={inputClass} />
            </Field>
          </div>
          <Field label="Optional opening stock to add now">
            <input value={openingStock} onChange={(e) => setOpeningStock(e.target.value)} placeholder="Leave blank if unchanged" className={inputClass} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setEditingProduct(null)}>Cancel</Button>
            <Button type="submit">Save settings</Button>
          </div>
        </form>
      </Modal>

      {/* Stock adjustment modal */}
      <Modal open={adjustOpen} onClose={() => setAdjustOpen(false)} title="Record stock adjustment">
        <form onSubmit={submitAdjustment} className="space-y-4">
          <Field label="Product">
            <select value={adjProdId} onChange={(e) => setAdjProdId(e.target.value)} className={selectClass} required>
              <option value="">Select product…</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({p.currentStock} {p.unitOfMeasure})</option>
              ))}
            </select>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Movement type">
              <select value={adjType} onChange={(e) => setAdjType(e.target.value as StockMovementType)} className={selectClass}>
                {STOCK_MOVEMENT_TYPES.map((m) => (
                  <option key={m} value={m}>{STOCK_MOVEMENT_LABELS[m]}</option>
                ))}
              </select>
            </Field>
            <Field label="Quantity delta (+ / -)">
              <input type="number" step="any" value={adjDelta} onChange={(e) => setAdjDelta(e.target.value)} placeholder="e.g. 10 or -2" className={inputClass} required />
            </Field>
          </div>
          <Field label="Reason (required)">
            <input value={adjReason} onChange={(e) => setAdjReason(e.target.value)} placeholder="e.g. Damaged during delivery, physical count" className={inputClass} required />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setAdjustOpen(false)}>Cancel</Button>
            <Button type="submit">Save movement</Button>
          </div>
        </form>
      </Modal>

      {/* Transfer modal */}
      <Modal open={transferOpen} onClose={() => setTransferOpen(false)} title="Transfer stock between locations">
        <form onSubmit={submitTransfer} className="space-y-4">
          <Field label="Product">
            <select value={trfProdId} onChange={(e) => setTrfProdId(e.target.value)} className={selectClass} required>
              <option value="">Select product…</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="From location">
              <select value={trfFrom} onChange={(e) => setTrfFrom(e.target.value)} className={selectClass} required>
                <option value="">Select source…</option>
                {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </Field>
            <Field label="To location">
              <select value={trfTo} onChange={(e) => setTrfTo(e.target.value)} className={selectClass} required>
                <option value="">Select destination…</option>
                {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Quantity">
            <input type="number" step="any" min="0.0001" value={trfQty} onChange={(e) => setTrfQty(e.target.value)} className={inputClass} required />
          </Field>
          <Field label="Reason (optional)">
            <input value={trfReason} onChange={(e) => setTrfReason(e.target.value)} className={inputClass} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setTransferOpen(false)}>Cancel</Button>
            <Button type="submit">Transfer stock</Button>
          </div>
        </form>
      </Modal>

      {/* New location modal */}
      <Modal open={locOpen} onClose={() => setLocOpen(false)} title="Add inventory location">
        <form onSubmit={submitLocation} className="space-y-4">
          <Field label="Location name">
            <input value={locName} onChange={(e) => setLocName(e.target.value)} placeholder="e.g. Warehouse, Branch 2" className={inputClass} required />
          </Field>
          <Field label="Description">
            <input value={locDesc} onChange={(e) => setLocDesc(e.target.value)} className={inputClass} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setLocOpen(false)}>Cancel</Button>
            <Button type="submit">Add location</Button>
          </div>
        </form>
      </Modal>
    </BusinessLayout>
  );
}
