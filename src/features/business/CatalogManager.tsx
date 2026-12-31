import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Archive,
  ArchiveRestore,
  ImagePlus,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Wrench,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ConfirmDialog,
  ErrorBlock,
  Field,
  LoadingBlock,
  MiniEmpty,
  Modal,
  SectionCard,
} from "@/features/personal/ui";
import { BusinessLayout, type BusinessPageKey } from "@/features/business/BusinessLayout";
import { useBusiness } from "@/features/business/context";
import { useBusinessData } from "@/features/business/use-business";
import { useDebouncedValue } from "@/features/business/use-debounced";
import { BusinessNotice, type BusinessFlash } from "@/features/business/BusinessNotice";
import { filterBarClass, inputClass, selectClass, statusPillClass, textareaClass } from "@/features/business/form-ui";
import { bizMoney, parsePesoInput, toPesoInput, useBizT } from "@/lib/business/i18n";
import {
  archiveProduct,
  archiveService,
  businessErrorMessage,
  createProduct,
  createService,
  listProducts,
  listServices,
  productImageUrl,
  restoreProduct,
  restoreService,
  updateProduct,
  updateService,
  uploadProductImage,
  type BusinessProduct,
  type BusinessService,
} from "@/lib/business/api";
import { MAX_BUSINESS_AMOUNT_MINOR } from "@/lib/business/constants";
import { cn } from "@/lib/utilities/cn";

type CatalogKind = "product" | "service";

interface CatalogItem {
  id: string;
  name: string;
  description: string | null;
  category: string;
  priceMinor: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  sku?: string | null;
  imageKey?: string | null;
  estimatedDurationMinutes?: number | null;
}

interface FormValues {
  name: string;
  description: string;
  category: string;
  sku: string;
  price: string;
  durationMinutes: string;
}

const EMPTY_FORM: FormValues = {
  name: "",
  description: "",
  category: "General",
  sku: "",
  price: "",
  durationMinutes: "",
};

function fromProduct(p: BusinessProduct): CatalogItem {
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    category: p.category,
    priceMinor: p.sellingPriceMinor,
    isActive: p.isActive,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    sku: p.sku,
    imageKey: p.imageKey,
  };
}

function fromService(s: BusinessService): CatalogItem {
  return {
    id: s.id,
    name: s.name,
    description: s.description,
    category: s.category,
    priceMinor: s.priceMinor,
    isActive: s.isActive,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    estimatedDurationMinutes: s.estimatedDurationMinutes,
  };
}

const SUGGESTED_PRODUCT_CATEGORIES = ["General", "Coffee beans", "Drinks", "Pastries", "Merch", "Supplies"];
const SUGGESTED_SERVICE_CATEGORIES = ["General", "Events", "Training", "Subscriptions", "Consulting", "Delivery"];

// ============================================================================
// Item form modal
// ============================================================================

function CatalogFormModal({
  kind,
  open,
  workspaceId,
  editing,
  knownCategories,
  onClose,
  onSaved,
}: {
  kind: CatalogKind;
  open: boolean;
  workspaceId: string;
  editing: CatalogItem | null;
  knownCategories: string[];
  onClose: () => void;
  onSaved: (item: CatalogItem, mode: "created" | "updated", imageWarning?: string | null) => void;
}) {
  const { bt } = useBizT();
  const isProduct = kind === "product";
  const [values, setValues] = useState<FormValues>(EMPTY_FORM);
  const [errors, setErrors] = useState<Partial<Record<keyof FormValues | "image", string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    setSaving(false);
    setImageFile(null);
    setImagePreview(null);
    if (editing) {
      setValues({
        name: editing.name,
        description: editing.description ?? "",
        category: editing.category || "General",
        sku: editing.sku ?? "",
        price: toPesoInput(editing.priceMinor),
        durationMinutes:
          editing.estimatedDurationMinutes !== null && editing.estimatedDurationMinutes !== undefined
            ? String(editing.estimatedDurationMinutes)
            : "",
      });
    } else {
      setValues(EMPTY_FORM);
    }
  }, [open, editing]);

  useEffect(() => {
    return () => {
      if (imagePreview) URL.revokeObjectURL(imagePreview);
    };
  }, [imagePreview]);

  function set<K extends keyof FormValues>(key: K, value: FormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  }

  function handleImageChange(file: File | null) {
    setErrors((e) => ({ ...e, image: undefined }));
    if (!file) {
      setImageFile(null);
      setImagePreview(null);
      return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setErrors((e) => ({ ...e, image: bt("Only JPG, PNG, or WebP images are supported.") }));
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setErrors((e) => ({ ...e, image: bt("Image must be 2 MB or smaller.") }));
      return;
    }
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setFormError(null);
    const next: Partial<Record<keyof FormValues | "image", string>> = {};
    const name = values.name.trim();
    const category = values.category.trim() || "General";
    if (!name) next.name = bt("Name is required.");
    else if (name.length > 120) next.name = bt("Name must be 120 characters or fewer.");
    if (category.length > 60) next.category = bt("Category must be 60 characters or fewer.");
    const priceMinor = parsePesoInput(values.price);
    if (priceMinor === null) next.price = bt("Enter a valid amount (for example 150 or 149.50).");
    else if (priceMinor > MAX_BUSINESS_AMOUNT_MINOR) next.price = bt("Amount is too large.");
    let duration: number | null = null;
    if (!isProduct && values.durationMinutes.trim() !== "") {
      const d = Number(values.durationMinutes);
      if (!Number.isInteger(d) || d < 1 || d > 10_000) {
        next.durationMinutes = bt("Enter the estimated duration in whole minutes (1–10000) or leave it blank.");
      } else {
        duration = d;
      }
    }
    if (isProduct && values.sku.trim().length > 40) next.sku = bt("SKU must be 40 characters or fewer.");
    if (values.description.trim().length > 1000) next.description = bt("Description must be 1000 characters or fewer.");
    setErrors(next);
    if (Object.keys(next).length > 0 || priceMinor === null) return;

    setSaving(true);
    let imageWarning: string | null = null;
    try {
      let saved: CatalogItem;
      if (isProduct) {
        const payload = {
          name,
          description: values.description.trim() || null,
          category,
          sku: values.sku.trim() || null,
          sellingPriceMinor: priceMinor,
        };
        if (editing) {
          const res = await updateProduct(workspaceId, editing.id, payload);
          saved = fromProduct(res.product);
        } else {
          const res = await createProduct(workspaceId, payload);
          saved = fromProduct(res.product);
        }
      } else {
        const payload = {
          name,
          description: values.description.trim() || null,
          category,
          priceMinor,
          estimatedDurationMinutes: duration,
        };
        if (editing) {
          const res = await updateService(workspaceId, editing.id, payload);
          saved = fromService(res.service);
        } else {
          const res = await createService(workspaceId, payload);
          saved = fromService(res.service);
        }
      }
      if (isProduct && imageFile) {
        try {
          const up = await uploadProductImage(workspaceId, saved.id, imageFile);
          saved = fromProduct(up.product);
        } catch (err) {
          imageWarning = `${bt("Saved, but the image upload failed")}: ${businessErrorMessage(err)}`;
        }
      }
      onSaved(saved, editing ? "updated" : "created", imageWarning);
    } catch (err) {
      setFormError(businessErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const suggestions = isProduct ? SUGGESTED_PRODUCT_CATEGORIES : SUGGESTED_SERVICE_CATEGORIES;
  const categoryOptions = [...new Set([...knownCategories, ...suggestions])];
  const title = editing
    ? isProduct
      ? bt("Edit product")
      : bt("Edit service")
    : isProduct
      ? bt("Add product")
      : bt("Add service");
  const existingImageUrl =
    isProduct && editing && editing.imageKey && workspaceId
      ? productImageUrl(workspaceId, editing.id, editing.updatedAt)
      : null;

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!saving) onClose();
      }}
      title={title}
      description={
        isProduct
          ? bt("Products appear in the sale form with their selling price. Changing a price never alters past transactions.")
          : bt("Services appear in the sale form with their price. Changing a price never alters past transactions.")
      }
      size="lg"
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>
            {bt("Cancel")}
          </Button>
          <Button type="submit" form="catalog-form" size="sm" disabled={saving}>
            {saving ? bt("Saving…") : editing ? bt("Save changes") : isProduct ? bt("Add product") : bt("Add service")}
          </Button>
        </>
      }
    >
      <form id="catalog-form" onSubmit={handleSubmit} className="space-y-4" noValidate>
        {formError && (
          <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {formError}
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={bt("Name")} htmlFor="catalog-name" error={errors.name} className="sm:col-span-2">
            <input
              id="catalog-name"
              type="text"
              value={values.name}
              onChange={(e) => set("name", e.target.value)}
              placeholder={isProduct ? bt("e.g. Barako Coffee 250g") : bt("e.g. Coffee Cart Catering")}
              className={inputClass}
              maxLength={120}
              autoFocus
              required
            />
          </Field>
          <Field label={bt("Category")} htmlFor="catalog-category" error={errors.category}>
            <input
              id="catalog-category"
              type="text"
              list="catalog-category-options"
              value={values.category}
              onChange={(e) => set("category", e.target.value)}
              placeholder={bt("e.g. Drinks")}
              className={inputClass}
              maxLength={60}
            />
            <datalist id="catalog-category-options">
              {categoryOptions.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <Field
            label={isProduct ? bt("Selling price (₱)") : bt("Price (₱)")}
            htmlFor="catalog-price"
            error={errors.price}
            hint={bt("Use up to two decimal places, e.g. 149.50. Enter 0 for a free item.")}
          >
            <input
              id="catalog-price"
              type="text"
              inputMode="decimal"
              value={values.price}
              onChange={(e) => set("price", e.target.value)}
              placeholder="0.00"
              className={inputClass}
              required
            />
          </Field>
          {isProduct ? (
            <Field
              label={bt("SKU (optional)")}
              htmlFor="catalog-sku"
              error={errors.sku}
              hint={bt("Your own item code. Must be unique inside this workspace.")}
            >
              <input
                id="catalog-sku"
                type="text"
                value={values.sku}
                onChange={(e) => set("sku", e.target.value)}
                placeholder="e.g. KAP-250"
                className={inputClass}
                maxLength={40}
              />
            </Field>
          ) : (
            <Field
              label={bt("Estimated duration in minutes (optional)")}
              htmlFor="catalog-duration"
              error={errors.durationMinutes}
              hint={bt("Internal estimate only — not shown on receipts.")}
            >
              <input
                id="catalog-duration"
                type="number"
                min={1}
                max={10000}
                step={1}
                value={values.durationMinutes}
                onChange={(e) => set("durationMinutes", e.target.value)}
                placeholder="e.g. 60"
                className={inputClass}
              />
            </Field>
          )}
          <Field
            label={bt("Description (optional)")}
            htmlFor="catalog-description"
            error={errors.description}
            className="sm:col-span-2"
          >
            <textarea
              id="catalog-description"
              value={values.description}
              onChange={(e) => set("description", e.target.value)}
              placeholder={bt("Short description shown in the catalogue and sale form.")}
              className={textareaClass}
              maxLength={1000}
            />
          </Field>

          {isProduct && (
            <div className="sm:col-span-2 rounded-2xl border border-[#E8E8E3] bg-[#FAFAF7] p-4">
              <p className="text-xs font-semibold text-[#101014]">{bt("Product image (optional)")}</p>
              <p className="mt-0.5 text-xs text-[#777780]">{bt("JPG, PNG, or WebP up to 2 MB. Stored privately in this workspace's file bucket.")}</p>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[#E8E8E3] bg-white">
                  {imagePreview || existingImageUrl ? (
                    <img
                      src={imagePreview ?? existingImageUrl ?? undefined}
                      alt={bt("Product image preview")}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <ImagePlus className="h-5 w-5 text-[#9a9aa2]" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <input
                    id="catalog-image"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => handleImageChange(e.target.files?.[0] ?? null)}
                    className="block w-full cursor-pointer text-xs text-[#4b4b55] file:mr-3 file:cursor-pointer file:rounded-full file:border-0 file:bg-[#101014] file:px-3.5 file:py-2 file:text-xs file:font-semibold file:text-[#B6F184] hover:file:bg-[#1B1B22]"
                  />
                  {imageFile && (
                    <button
                      type="button"
                      onClick={() => handleImageChange(null)}
                      className="mt-1.5 inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-[#777780] hover:text-[#101014]"
                    >
                      <X className="h-3 w-3" />
                      {bt("Remove selected image")}
                    </button>
                  )}
                  {errors.image && (
                    <p className="mt-1.5 text-xs font-medium text-rose-600" role="alert">
                      {errors.image}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </form>
    </Modal>
  );
}

// ============================================================================
// Catalog manager page body
// ============================================================================

export function CatalogManager({ kind }: { kind: CatalogKind }) {
  const { language, bt } = useBizT();
  const { activeWorkspace, activeWorkspaceId } = useBusiness();
  const canArchive = activeWorkspace?.role === "owner" || activeWorkspace?.role === "admin";
  const isProduct = kind === "product";

  const page: BusinessPageKey = isProduct ? "products" : "services";

  const [searchInput, setSearchInput] = useState("");
  const search = useDebouncedValue(searchInput, 280);
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState<"active" | "inactive" | "all">(isProduct ? "active" : "active");
  const [sort, setSort] = useState<"name" | "price_asc" | "price_desc" | "newest">("name");
  const [flash, setFlash] = useState<BusinessFlash | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CatalogItem | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<CatalogItem | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const list = useBusinessData<{ items: CatalogItem[]; categories: string[]; count: number }>(
    async (ws) => {
      const params = { q: search, category: category || undefined, status, sort };
      if (isProduct) {
        const res = await listProducts(ws, params);
        return { items: res.products.map(fromProduct), categories: res.categories, count: res.count };
      }
      const res = await listServices(ws, params);
      return { items: res.services.map(fromService), categories: res.categories, count: res.count };
    },
    [search, category, status, sort, kind]
  );

  const items = list.data?.items ?? [];
  const categories = useMemo(() => list.data?.categories ?? [], [list.data?.categories]);
  const hasFilters = Boolean(search || category || status !== "active" || sort !== "name");

  const categoryOptions = useMemo(() => {
    const suggestions = isProduct ? SUGGESTED_PRODUCT_CATEGORIES : SUGGESTED_SERVICE_CATEGORIES;
    return [...new Set([...categories, ...suggestions])];
  }, [categories, isProduct]);

  function clearFilters() {
    setSearchInput("");
    setCategory("");
    setStatus("active");
    setSort("name");
  }

  function handleSaved(item: CatalogItem, mode: "created" | "updated", imageWarning?: string | null) {
    setFormOpen(false);
    setEditing(null);
    if (imageWarning) {
      setFlash({ tone: "warning", text: imageWarning });
    } else {
      const text = isProduct
        ? mode === "created"
          ? bt("Product saved.")
          : bt("Product updated.")
        : mode === "created"
          ? bt("Service saved.")
          : bt("Service updated.");
      setFlash({ tone: "success", text });
    }
    list.reload();
  }

  async function handleArchiveToggle() {
    if (!archiveTarget || !activeWorkspaceId) return;
    setBusyId(archiveTarget.id);
    try {
      const restoring = !archiveTarget.isActive;
      if (isProduct) {
        if (restoring) await restoreProduct(activeWorkspaceId, archiveTarget.id);
        else await archiveProduct(activeWorkspaceId, archiveTarget.id);
      } else {
        if (restoring) await restoreService(activeWorkspaceId, archiveTarget.id);
        else await archiveService(activeWorkspaceId, archiveTarget.id);
      }
      setFlash({
        tone: "success",
        text: restoring
          ? isProduct
            ? bt("Product restored.")
            : bt("Service restored.")
          : isProduct
            ? bt("Product archived. It stays on past transactions but can no longer be selected for new sales.")
            : bt("Service archived. It stays on past transactions but can no longer be selected for new sales."),
      });
      setArchiveTarget(null);
      list.reload();
    } catch (err) {
      setFlash({ tone: "danger", text: businessErrorMessage(err) });
      setArchiveTarget(null);
    } finally {
      setBusyId(null);
    }
  }

  const title = isProduct ? bt("Products") : bt("Services");
  const subtitle = isProduct
    ? bt("Your product catalogue with selling prices and optional images. No stock quantities or inventory tracking in Phase 5.")
    : bt("Your service catalogue with prices and optional estimated duration. Add services to a sale just like products.");

  return (
    <BusinessLayout
      page={page}
      title={title}
      subtitle={subtitle}
      actions={
        <Button size="sm" className="h-10" onClick={() => { setEditing(null); setFormOpen(true); }} disabled={!activeWorkspaceId}>
          <Plus className="h-4 w-4" />
          {isProduct ? bt("Add product") : bt("Add service")}
        </Button>
      }
    >
      <BusinessNotice flash={flash} onDismiss={() => setFlash(null)} />

      <div className={filterBarClass}>
        <div className="relative min-w-0 flex-1 sm:min-w-[220px]">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#9a9aa2]" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={isProduct ? bt("Search products by name, SKU, or category") : bt("Search services by name or category")}
            aria-label={isProduct ? bt("Search products") : bt("Search services")}
            className={cn(inputClass, "pl-9")}
          />
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          aria-label={bt("Category")}
          className={cn(selectClass, "sm:w-44")}
        >
          <option value="">{bt("All categories")}</option>
          {categoryOptions.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as typeof status)}
          aria-label={bt("Status")}
          className={cn(selectClass, "sm:w-40")}
        >
          <option value="active">{bt("Active")}</option>
          <option value="inactive">{bt("Inactive")}</option>
          <option value="all">{bt("All statuses")}</option>
        </select>
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as typeof sort)}
          aria-label={bt("Sort")}
          className={cn(selectClass, "sm:w-44")}
        >
          <option value="name">{bt("Name (A–Z)")}</option>
          <option value="price_asc">{bt("Price: low to high")}</option>
          <option value="price_desc">{bt("Price: high to low")}</option>
          <option value="newest">{bt("Newest added")}</option>
        </select>
        {hasFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex h-10 cursor-pointer items-center gap-1 rounded-full px-3 text-xs font-semibold text-[#777780] hover:bg-[#F1F1EC] hover:text-[#101014]"
          >
            <X className="h-3.5 w-3.5" />
            {bt("Clear")}
          </button>
        )}
        <Button
          variant="outline"
          size="sm"
          className="h-10"
          onClick={list.reload}
          disabled={list.loading || list.refreshing}
          aria-label={bt("Refresh")}
        >
          <RefreshCw className={cn("h-3.5 w-3.5", list.refreshing && "animate-spin")} />
        </Button>
      </div>

      {list.loading && !list.data ? (
        <LoadingBlock label={isProduct ? bt("Loading products…") : bt("Loading services…")} />
      ) : list.error && !list.data ? (
        <ErrorBlock message={list.error} onRetry={list.reload} />
      ) : list.data ? (
        <SectionCard
          title={
            <span className="inline-flex items-center gap-2">
              {isProduct ? <Package className="h-4 w-4" /> : <Wrench className="h-4 w-4" />}
              {isProduct ? bt("Product catalogue") : bt("Service catalogue")}
              <span className="rounded-full bg-[#F1F1EC] px-2 py-0.5 text-[11px] font-semibold text-[#4b4b55]">{items.length}</span>
            </span>
          }
          description={bt("Catalogue only — no stock quantities or inventory tracking in Phase 5. Price changes never alter previously recorded transactions.")}
          action={list.refreshing ? <span className="text-[11px] font-medium text-[#777780]">{bt("Updating…")}</span> : undefined}
          contentClassName="p-0 sm:p-0"
        >
          {list.error && (
            <div className="px-5 pt-4 sm:px-6">
              <BusinessNotice flash={{ tone: "warning", text: list.error }} onDismiss={list.reload} />
            </div>
          )}
          {items.length === 0 ? (
            <div className="p-5 sm:p-6">
              {hasFilters ? (
                <MiniEmpty
                  icon={<Search className="h-4 w-4" />}
                  title={isProduct ? bt("No products match these filters.") : bt("No services match these filters.")}
                  description={bt("Try a different search, category, or status.")}
                  action={
                    <Button variant="outline" size="sm" onClick={clearFilters}>
                      {bt("Clear filters")}
                    </Button>
                  }
                />
              ) : (
                <MiniEmpty
                  icon={isProduct ? <Package className="h-4 w-4" /> : <Wrench className="h-4 w-4" />}
                  title={isProduct ? bt("No products yet.") : bt("No services yet.")}
                  description={
                    isProduct
                      ? bt("Add products you sell so recording a sale is faster.")
                      : bt("Add services you offer so you can add them to a sale.")
                  }
                  action={
                    <Button size="sm" onClick={() => { setEditing(null); setFormOpen(true); }}>
                      <Plus className="h-3.5 w-3.5" />
                      {isProduct ? bt("Add product") : bt("Add service")}
                    </Button>
                  }
                />
              )}
            </div>
          ) : (
            <ul className="divide-y divide-[#E8E8E3]">
              {items.map((item) => {
                const imageUrl =
                  isProduct && item.imageKey && activeWorkspaceId
                    ? productImageUrl(activeWorkspaceId, item.id, item.updatedAt)
                    : null;
                return (
                  <li key={item.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:gap-4 sm:px-6">
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      {isProduct ? (
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[#E8E8E3] bg-[#FAFAF7]">
                          {imageUrl ? (
                            <img src={imageUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
                          ) : (
                            <Package className="h-5 w-5 text-[#9a9aa2]" />
                          )}
                        </div>
                      ) : (
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#101014] text-[#B6F184]">
                          <Wrench className="h-5 w-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate text-sm font-semibold text-[#101014]">{item.name}</p>
                          <span className="rounded-full bg-[#F1F1EC] px-2 py-0.5 text-[10px] font-medium text-[#4b4b55]">{item.category}</span>
                          <span
                            className={cn(
                              "inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                              statusPillClass(item.isActive ? "active" : "archived")
                            )}
                          >
                            {item.isActive ? bt("Active") : bt("Inactive")}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[#777780]">
                          {isProduct && item.sku ? `SKU ${item.sku} · ` : ""}
                          {!isProduct && item.estimatedDurationMinutes
                            ? `${item.estimatedDurationMinutes} ${bt("minutes")} · `
                            : ""}
                          {item.description || bt("No description")}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center justify-between gap-3 pl-15 sm:justify-end sm:pl-0">
                      <div className="text-right">
                        <p className="text-sm font-semibold tabular-nums text-[#101014]">{bizMoney(item.priceMinor, language)}</p>
                        <p className="text-[10px] text-[#777780]">{isProduct ? bt("Selling price") : bt("Price")}</p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {item.isActive && (
                          <Link
                            to={`/app/business/sales?add=${kind}:${item.id}`}
                            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#101014] px-3.5 text-xs font-semibold text-[#B6F184] transition-colors hover:bg-[#1B1B22]"
                            title={bt("Add to sale")}
                          >
                            <ShoppingBag className="h-3.5 w-3.5" />
                            <span className="hidden md:inline">{bt("Add to sale")}</span>
                          </Link>
                        )}
                        <button
                          type="button"
                          onClick={() => { setEditing(item); setFormOpen(true); }}
                          className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[#E8E8E3] bg-white text-[#101014] transition-colors hover:bg-[#FAFAF7]"
                          aria-label={`${bt("Edit")} ${item.name}`}
                          title={bt("Edit")}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {canArchive && (
                          <button
                            type="button"
                            onClick={() => setArchiveTarget(item)}
                            disabled={busyId === item.id}
                            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[#E8E8E3] bg-white text-[#101014] transition-colors hover:bg-[#FAFAF7] disabled:opacity-50"
                            aria-label={`${item.isActive ? bt("Archive") : bt("Restore")} ${item.name}`}
                            title={item.isActive ? bt("Archive") : bt("Restore")}
                          >
                            {item.isActive ? <Archive className="h-3.5 w-3.5" /> : <ArchiveRestore className="h-3.5 w-3.5" />}
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>
      ) : null}

      {activeWorkspaceId && (
        <CatalogFormModal
          kind={kind}
          open={formOpen}
          workspaceId={activeWorkspaceId}
          editing={editing}
          knownCategories={categories}
          onClose={() => {
            setFormOpen(false);
            setEditing(null);
          }}
          onSaved={handleSaved}
        />
      )}

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title={archiveTarget?.isActive ? (isProduct ? bt("Archive this product?") : bt("Archive this service?")) : isProduct ? bt("Restore this product?") : bt("Restore this service?")}
        body={
          archiveTarget?.isActive
            ? bt("Archived items cannot be selected for new sales, but they stay on past transactions and reports exactly as recorded. You can restore them later.")
            : bt("Restoring makes this item selectable for new sales again.")
        }
        confirmLabel={archiveTarget?.isActive ? bt("Archive") : bt("Restore")}
        busy={busyId === archiveTarget?.id}
        onConfirm={handleArchiveToggle}
        onCancel={() => setArchiveTarget(null)}
      />
    </BusinessLayout>
  );
}
