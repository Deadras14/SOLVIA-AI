import React, { useState } from "react";
import { ClipboardList, PackageCheck, Plus, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorBlock, Field, LoadingBlock, MiniEmpty, Modal, SectionCard } from "@/features/personal/ui";
import { BusinessLayout } from "@/features/business/BusinessLayout";
import { useBusiness } from "@/features/business/context";
import { useBusinessData } from "@/features/business/use-business";
import { BusinessNotice, type BusinessFlash } from "@/features/business/BusinessNotice";
import { inputClass, selectClass } from "@/features/business/form-ui";
import { bizMoney, useBizT } from "@/lib/business/i18n";
import { businessErrorMessage, listProducts } from "@/lib/business/api";
import {
  createPurchaseOrder,
  getPurchaseOrder,
  listPurchaseOrders,
  listSuppliers,
  receivePurchaseOrder,
  type PurchaseOrderSummary,
} from "@/lib/business/phase6-api";
import { cn } from "@/lib/utilities/cn";

export default function BusinessPurchasesPage() {
  const { activeWorkspaceId } = useBusiness();
  const { language } = useBizT();
  const [flash, setFlash] = useState<BusinessFlash | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [supplierId, setSupplierId] = useState("");
  const [productId, setProductId] = useState("");
  const [qty, setQty] = useState("10");
  const [unitCost, setUnitCost] = useState("100.00");
  const [orderDate, setOrderDate] = useState(() => new Date().toISOString().slice(0, 10));

  const [receivingPo, setReceivingPo] = useState<PurchaseOrderSummary | null>(null);
  const [acceptQty, setAcceptQty] = useState<Record<string, string>>({});

  const posReq = useBusinessData((ws) => listPurchaseOrders(ws), []);
  const supReq = useBusinessData((ws) => listSuppliers(ws), []);
  const prodReq = useBusinessData((ws) => listProducts(ws), []);

  const orders = posReq.data?.purchases ?? [];
  const suppliers = supReq.data?.suppliers ?? [];
  const products = prodReq.data?.products ?? [];

  async function submitPo(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspaceId) return;
    try {
      await createPurchaseOrder(activeWorkspaceId, {
        supplierId,
        orderDate,
        status: "ordered",
        items: [
          {
            productId,
            orderedQuantity: Number(qty),
            unitCostMinor: Math.round(Number(unitCost) * 100),
          },
        ],
      });
      setFlash({ tone: "success", text: "Purchase order created. Stock will update only when you receive items." });
      setNewOpen(false);
      posReq.reload();
    } catch (err) {
      setFlash({ tone: "danger", text: businessErrorMessage(err) });
    }
  }

  async function openReceive(poId: string) {
    if (!activeWorkspaceId) return;
    try {
      const res = await getPurchaseOrder(activeWorkspaceId, poId);
      setReceivingPo(res.purchase);
      const defaults: Record<string, string> = {};
      for (const item of res.purchase.items ?? []) {
        const remaining = Math.max(0, item.orderedQuantity - item.receivedQuantity);
        defaults[item.productId] = String(remaining);
      }
      setAcceptQty(defaults);
    } catch (err) {
      setFlash({ tone: "danger", text: businessErrorMessage(err) });
    }
  }

  async function confirmReceive(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspaceId || !receivingPo) return;
    try {
      const items = (receivingPo.items ?? []).map((i) => ({
        productId: i.productId,
        receivedQuantity: Number(acceptQty[i.productId] ?? 0),
        acceptedQuantity: Number(acceptQty[i.productId] ?? 0),
        damagedQuantity: 0,
      }));
      const res = await receivePurchaseOrder(activeWorkspaceId, receivingPo.id, {
        receivedDate: new Date().toISOString().slice(0, 10),
        items,
      });
      setFlash({ tone: "success", text: `Received (${res.receiptReference}). Stock balances and weighted average cost updated.` });
      setReceivingPo(null);
      posReq.reload();
    } catch (err) {
      setFlash({ tone: "danger", text: businessErrorMessage(err) });
    }
  }

  return (
    <BusinessLayout
      page="purchases"
      title="Purchase Orders"
      subtitle="Create supplier purchase orders and receive partial or complete deliveries into inventory."
      actions={
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={posReq.reload}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
          <Button variant="accent" size="sm" onClick={() => setNewOpen(true)}>
            <Plus className="h-4 w-4" /> New Purchase Order
          </Button>
        </div>
      }
    >
      <div className="space-y-6">
        <BusinessNotice flash={flash} onDismiss={() => setFlash(null)} />
        <SectionCard title="Purchase orders" description="Stock increases strictly when goods are accepted on receiving.">
          {posReq.loading ? (
            <LoadingBlock label="Loading purchase orders…" />
          ) : posReq.error ? (
            <ErrorBlock message={posReq.error} onRetry={posReq.reload} />
          ) : orders.length === 0 ? (
            <MiniEmpty
              icon={<ClipboardList className="h-4 w-4" />}
              title="No purchase orders yet"
              description="Add a supplier and product, then create your first purchase order."
              action={<Button size="sm" onClick={() => setNewOpen(true)}>New Purchase Order</Button>}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E8E8E3] text-[#777780]">
                  <tr>
                    <th className="py-2 pr-3">Reference</th>
                    <th className="py-2 pr-3">Supplier</th>
                    <th className="py-2 pr-3">Order Date</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3 text-right">Total</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8E8E3]">
                  {orders.map((po) => (
                    <tr key={po.id}>
                      <td className="py-2.5 pr-3 font-mono font-semibold text-[#101014]">{po.purchaseReference}</td>
                      <td className="py-2.5 pr-3">{po.supplierName ?? "Supplier"}</td>
                      <td className="py-2.5 pr-3 text-[#777780]">{po.orderDate}</td>
                      <td className="py-2.5 pr-3">
                        <span className={cn(
                          "inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize",
                          po.status === "received" ? "border-[#B6F184] bg-[#B6F184]/25 text-[#101014]" : "border-[#E8E8E3] bg-[#FAFAF7] text-[#4b4b55]"
                        )}>
                          {po.status.replace("_", " ")}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">{bizMoney(po.totalMinor, language)}</td>
                      <td className="py-2.5 text-right">
                        {po.status !== "received" && po.status !== "cancelled" && (
                          <Button size="sm" variant="outline" onClick={() => openReceive(po.id)}>
                            <PackageCheck className="h-3.5 w-3.5" /> Receive
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      </div>

      <Modal open={newOpen} onClose={() => setNewOpen(false)} title="Create purchase order">
        <form onSubmit={submitPo} className="space-y-4">
          <Field label="Supplier">
            <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className={selectClass} required>
              <option value="">Select supplier…</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Product">
            <select value={productId} onChange={(e) => setProductId(e.target.value)} className={selectClass} required>
              <option value="">Select product…</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Quantity">
              <input type="number" step="any" min="0.0001" value={qty} onChange={(e) => setQty(e.target.value)} className={inputClass} required />
            </Field>
            <Field label="Unit cost (PHP)">
              <input type="number" step="0.01" min="0" value={unitCost} onChange={(e) => setUnitCost(e.target.value)} className={inputClass} required />
            </Field>
            <Field label="Order date">
              <input type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} className={inputClass} required />
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setNewOpen(false)}>Cancel</Button>
            <Button type="submit">Create PO</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(receivingPo)} onClose={() => setReceivingPo(null)} title={`Receive ${receivingPo?.purchaseReference ?? ""}`}>
        <form onSubmit={confirmReceive} className="space-y-4">
          {(receivingPo?.items ?? []).map((item) => (
            <div key={item.id} className="flex items-center justify-between gap-3 rounded-2xl border border-[#E8E8E3] p-3">
              <div>
                <p className="text-sm font-semibold text-[#101014]">{item.productName}</p>
                <p className="text-xs text-[#777780]">
                  Ordered: {item.orderedQuantity} · Already received: {item.receivedQuantity}
                </p>
              </div>
              <input
                type="number"
                step="any"
                min="0"
                value={acceptQty[item.productId] ?? "0"}
                onChange={(e) => setAcceptQty((prev) => ({ ...prev, [item.productId]: e.target.value }))}
                className="w-24 rounded-xl border border-[#E8E8E3] px-2.5 py-1.5 text-right text-sm"
              />
            </div>
          ))}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setReceivingPo(null)}>Cancel</Button>
            <Button type="submit">Confirm receiving</Button>
          </div>
        </form>
      </Modal>
    </BusinessLayout>
  );
}
