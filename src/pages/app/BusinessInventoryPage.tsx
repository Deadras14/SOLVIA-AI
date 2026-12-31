import React, { useState } from "react";
import { AlertTriangle, Edit3, Package, Plus, Trash2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/common/brand";
import { useWorkspace } from "@/features/workspaces/workspace-context";
import { productSchema } from "@/lib/validation/schemas";
import { formatPhp } from "@/lib/utilities/format";
import type { ProductItem } from "@/types/domain";

export default function BusinessInventoryPage() {
  const {
    state,
    businessWorkspace,
    activeWorkspace,
    addProduct,
    updateProduct,
    deleteProduct,
  } = useWorkspace();
  const wsId = businessWorkspace?.id || activeWorkspace.id;
  const products = state.products.filter((p) => p.workspaceId === wsId);

  const [name, setName] = useState("");
  const [sku, setSku] = useState("");
  const [quantity, setQuantity] = useState("10");
  const [unitPrice, setUnitPrice] = useState("100");
  const [lowStockThreshold, setLowStockThreshold] = useState("5");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const parsed = productSchema.safeParse({
      workspaceId: wsId,
      name,
      sku: sku || undefined,
      quantity,
      unitPrice,
      lowStockThreshold,
    });
    if (!parsed.success) {
      setError(
        Object.values(parsed.error.flatten().fieldErrors).flat()[0] ||
          "Please check the product fields."
      );
      return;
    }

    if (editingId) {
      updateProduct(editingId, parsed.data);
      setEditingId(null);
    } else {
      addProduct(parsed.data);
    }

    setName("");
    setSku("");
    setQuantity("10");
    setUnitPrice("100");
    setLowStockThreshold("5");
  }

  function startEdit(p: ProductItem) {
    setEditingId(p.id);
    setName(p.name);
    setSku(p.sku || "");
    setQuantity(String(p.quantity));
    setUnitPrice(String(p.unitPrice));
    setLowStockThreshold(String(p.lowStockThreshold));
  }

  return (
    <div className="space-y-6">
      <div>
        <Badge variant="navy">Business Desk</Badge>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-[#0f294a]">
          Inventory Management
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Add, edit, and monitor stock counts with automatic low-stock alerts.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">
            {editingId ? "Edit Product" : "Add Inventory Item"}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-12">
            <div className="sm:col-span-4">
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Product Name
              </label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Arabica Espresso Beans (1kg)"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-600">SKU</label>
              <Input value={sku} onChange={(e) => setSku(e.target.value)} placeholder="BEAN-001" />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-600">Quantity</label>
              <Input
                type="number"
                min="0"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Unit Price (₱)
              </label>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={unitPrice}
                onChange={(e) => setUnitPrice(e.target.value)}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Low-Stock Alert
              </label>
              <Input
                type="number"
                min="0"
                value={lowStockThreshold}
                onChange={(e) => setLowStockThreshold(e.target.value)}
              />
            </div>
            {error && (
              <p className="sm:col-span-12 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {error}
              </p>
            )}
            <div className="flex gap-2 sm:col-span-12">
              <Button type="submit" size="sm">
                <Plus className="h-4 w-4" />
                {editingId ? "Update Product" : "Add Product"}
              </Button>
              {editingId && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setEditingId(null);
                    setName("");
                    setSku("");
                  }}
                >
                  Cancel
                </Button>
              )}
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Products ({products.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {products.length === 0 ? (
            <EmptyState
              icon={<Package className="h-5 w-5" />}
              title="No inventory items yet"
              description="Add your first product above to track stock levels."
            />
          ) : (
            <div className="space-y-2.5">
              {products.map((p) => {
                const isLow = p.quantity <= p.lowStockThreshold;
                return (
                  <div
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/60 px-4 py-3"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-slate-900">{p.name}</p>
                        {isLow && (
                          <Badge variant="warning">
                            <AlertTriangle className="h-3 w-3" />
                            Low Stock
                          </Badge>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {p.sku ? `SKU: ${p.sku} · ` : ""}
                        Unit Price: {formatPhp(p.unitPrice)} · Alert at ≤{" "}
                        {p.lowStockThreshold}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-lg bg-white px-3 py-1 text-sm font-bold text-[#0f294a] ring-1 ring-slate-200">
                        Qty: {p.quantity}
                      </span>
                      <Button size="sm" variant="outline" onClick={() => startEdit(p)}>
                        <Edit3 className="h-3.5 w-3.5" />
                        Edit
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => deleteProduct(p.id)}>
                        <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
