import React, { useState } from "react";
import { Plus, RefreshCw, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorBlock, Field, LoadingBlock, MiniEmpty, Modal, SectionCard } from "@/features/personal/ui";
import { BusinessLayout } from "@/features/business/BusinessLayout";
import { useBusiness } from "@/features/business/context";
import { useBusinessData } from "@/features/business/use-business";
import { BusinessNotice, type BusinessFlash } from "@/features/business/BusinessNotice";
import { inputClass, textareaClass } from "@/features/business/form-ui";
import { businessErrorMessage } from "@/lib/business/api";
import { createSupplier, listSuppliers, updateSupplier, type SupplierRow } from "@/lib/business/phase6-api";

export default function BusinessSuppliersPage() {
  const { activeWorkspaceId } = useBusiness();
  const [flash, setFlash] = useState<BusinessFlash | null>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<SupplierRow | null>(null);
  const [name, setName] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");

  const req = useBusinessData((ws) => listSuppliers(ws), []);
  const suppliers = req.data?.suppliers ?? [];

  function openNew() {
    setEditing(null);
    setName("");
    setContactPerson("");
    setPhone("");
    setEmail("");
    setAddress("");
    setNotes("");
    setOpen(true);
  }

  function openEdit(s: SupplierRow) {
    setEditing(s);
    setName(s.name);
    setContactPerson(s.contactPerson ?? "");
    setPhone(s.phone ?? "");
    setEmail(s.email ?? "");
    setAddress(s.address ?? "");
    setNotes(s.notes ?? "");
    setOpen(true);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspaceId || !name.trim()) return;
    try {
      const payload = {
        name: name.trim(),
        contactPerson: contactPerson.trim() || null,
        phone: phone.trim() || null,
        email: email.trim() || null,
        address: address.trim() || null,
        notes: notes.trim() || null,
      };
      if (editing) {
        await updateSupplier(activeWorkspaceId, editing.id, payload);
        setFlash({ tone: "success", text: "Supplier updated." });
      } else {
        await createSupplier(activeWorkspaceId, payload);
        setFlash({ tone: "success", text: "Supplier added." });
      }
      setOpen(false);
      req.reload();
    } catch (err) {
      setFlash({ tone: "danger", text: businessErrorMessage(err) });
    }
  }

  return (
    <BusinessLayout
      page="suppliers"
      title="Suppliers"
      subtitle="Manage suppliers, contact information, and link them to purchase orders and products."
      actions={
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={req.reload}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
          <Button variant="accent" size="sm" onClick={openNew}>
            <Plus className="h-4 w-4" /> Add Supplier
          </Button>
        </div>
      }
    >
      <div className="space-y-6">
        <BusinessNotice flash={flash} onDismiss={() => setFlash(null)} />
        <SectionCard title="Active suppliers" description={`${suppliers.length} supplier(s)`}>
          {req.loading ? (
            <LoadingBlock label="Loading suppliers…" />
          ) : req.error ? (
            <ErrorBlock message={req.error} onRetry={req.reload} />
          ) : suppliers.length === 0 ? (
            <MiniEmpty
              icon={<Truck className="h-4 w-4" />}
              title="No suppliers yet"
              description="Add your first supplier to start creating purchase orders and receiving stock."
              action={<Button size="sm" onClick={openNew}>Add Supplier</Button>}
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {suppliers.map((s) => (
                <div key={s.id} className="rounded-2xl border border-[#E8E8E3] bg-[#FAFAF7] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#101014]">{s.name}</p>
                      <p className="text-xs text-[#777780]">{s.contactPerson || "No contact person"}</p>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => openEdit(s)}>Edit</Button>
                  </div>
                  <div className="mt-3 space-y-0.5 text-xs text-[#4b4b55]">
                    {s.phone && <p>{s.phone}</p>}
                    {s.email && <p>{s.email}</p>}
                    {s.address && <p className="text-[#777780]">{s.address}</p>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title={editing ? "Edit supplier" : "Add supplier"}>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Supplier / business name">
            <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} required />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Contact person">
              <input value={contactPerson} onChange={(e) => setContactPerson(e.target.value)} className={inputClass} />
            </Field>
            <Field label="Phone">
              <input value={phone} onChange={(e) => setPhone(e.target.value)} className={inputClass} />
            </Field>
          </div>
          <Field label="Email">
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
          </Field>
          <Field label="Address">
            <input value={address} onChange={(e) => setAddress(e.target.value)} className={inputClass} />
          </Field>
          <Field label="Notes">
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} className={textareaClass} rows={2} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit">Save supplier</Button>
          </div>
        </form>
      </Modal>
    </BusinessLayout>
  );
}
