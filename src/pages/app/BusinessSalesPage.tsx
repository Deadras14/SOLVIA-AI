import React, { useCallback, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, CheckCircle2, Receipt, ShoppingBag } from "lucide-react";
import {
  ErrorBlock,
  LoadingBlock,
  MiniEmpty,
  SectionCard,
} from "@/features/personal/ui";
import { BusinessLayout } from "@/features/business/BusinessLayout";
import { useBusinessData } from "@/features/business/use-business";
import { BusinessNotice, type BusinessFlash } from "@/features/business/BusinessNotice";
import { SaleForm, type AddRequest, type SaleCatalog } from "@/features/business/SaleForm";
import { paymentStatusLabel } from "@/features/business/labels";
import { statusPillClass } from "@/features/business/form-ui";
import { bizDate, bizMoney, useBizT } from "@/lib/business/i18n";
import {
  getCatalog,
  listTransactions,
  type BusinessCustomer,
  type BusinessTransaction,
} from "@/lib/business/api";
import { getClientTimeZone } from "@/lib/personal/api";
import { dateStringInTz } from "@/lib/personal/timezone";
import { cn } from "@/lib/utilities/cn";

export default function BusinessSalesPage() {
  const { language, bt } = useBizT();
  const [searchParams, setSearchParams] = useSearchParams();
  const timezone = getClientTimeZone();

  const [formNonce, setFormNonce] = useState(0);
  const [catalogExtraCustomers, setCatalogExtraCustomers] = useState<BusinessCustomer[]>([]);
  const [flash, setFlash] = useState<BusinessFlash | null>(null);
  const [lastSale, setLastSale] = useState<{ transaction: BusinessTransaction; duplicate: boolean } | null>(null);

  const catalogQuery = useBusinessData<SaleCatalog>(
    (ws) => getCatalog(ws),
    [formNonce]
  );
  const recentQuery = useBusinessData<{ transactions: BusinessTransaction[] }>(
    (ws) => listTransactions(ws, { preset: "all", pageSize: 5, sort: "date_desc" }),
    [formNonce]
  );

  const catalog = useMemo<SaleCatalog | null>(() => {
    if (!catalogQuery.data) return null;
    const seen = new Set(catalogQuery.data.customers.map((c) => c.id));
    const extra = catalogExtraCustomers.filter((c) => !seen.has(c.id));
    return { ...catalogQuery.data, customers: [...catalogQuery.data.customers, ...extra] };
  }, [catalogQuery.data, catalogExtraCustomers]);

  // `?add=product:<id>` / `?add=service:<id>` comes from the catalogue pages.
  const addRequest = useMemo<AddRequest | null>(() => {
    const raw = searchParams.get("add");
    if (!raw) return null;
    const [kind, id] = raw.split(":");
    if ((kind === "product" || kind === "service") && id) return { kind, id };
    return null;
  }, [searchParams]);

  const consumeAddRequest = useCallback(() => {
    const next = new URLSearchParams(searchParams);
    next.delete("add");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  function handleCustomerCreated(customer: BusinessCustomer) {
    setCatalogExtraCustomers((prev) => [...prev.filter((c) => c.id !== customer.id), customer]);
  }

  function handleDone(result: { transaction: BusinessTransaction; duplicate: boolean }) {
    setLastSale(result);
    setFormNonce((n) => n + 1);
    setCatalogExtraCustomers([]);
    if (result.duplicate) {
      setFlash({
        tone: "info",
        text: bt("Duplicate submission prevented — showing the already recorded transaction."),
      });
    } else {
      setFlash({ tone: "success", text: bt("Sale recorded.") });
    }
  }

  const today = dateStringInTz(new Date(), timezone);

  return (
    <BusinessLayout
      page="sales"
      title={bt("Record a sale")}
      subtitle={bt(
        "Record a sale with products, services, or custom items. Totals are calculated and verified on the server; prices are saved as snapshots on each line."
      )}
      actions={
        <Link
          to="/app/business/transactions"
          className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#E8E8E3] bg-white px-4 text-xs font-semibold text-[#101014] transition-colors hover:bg-[#FAFAF7]"
        >
          <Receipt className="h-3.5 w-3.5" />
          {bt("All transactions")}
        </Link>
      }
    >
      <BusinessNotice flash={flash} onDismiss={() => setFlash(null)} />

      {lastSale && (
        <div className="flex flex-col gap-3 rounded-2xl border border-[#E8E8E3] bg-white px-4 py-3.5 text-sm shadow-[0_1px_2px_rgba(16,16,20,0.03)] sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <div>
              <p className="font-semibold text-[#101014]">
                {lastSale.transaction.transactionReference} · {bizMoney(lastSale.transaction.totalMinor, language)}
              </p>
              <p className="mt-0.5 text-xs text-[#777780]">
                {bt("Recorded")} {bizDate(lastSale.transaction.transactionDate, language)} ·{" "}
                {paymentStatusLabel(lastSale.transaction.paymentStatus, bt)}
              </p>
            </div>
          </div>
          <Link
            to={`/app/business/transactions?tx=${lastSale.transaction.id}`}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#101014] px-4 text-xs font-semibold text-[#B6F184] transition-colors hover:bg-[#1B1B22]"
          >
            {bt("View transaction")}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      {catalogQuery.loading && !catalog ? (
        <LoadingBlock label={bt("Loading your catalogue…")} />
      ) : catalogQuery.error && !catalog ? (
        <ErrorBlock message={catalogQuery.error} onRetry={catalogQuery.reload} />
      ) : catalog && catalogQuery.workspaceId ? (
        <SectionCard
          title={
            <span className="inline-flex items-center gap-2">
              <ShoppingBag className="h-4 w-4" />
              {bt("New sale")}
            </span>
          }
          description={bt(
            "Sales are recorded as transactions and reported under Sales/Transactions. They are never copied into additional income, so revenue is counted once."
          )}
        >
          <SaleForm
            key={formNonce}
            mode="create"
            workspaceId={catalogQuery.workspaceId}
            catalog={catalog}
            timezone={timezone}
            addRequest={addRequest}
            onAddRequestConsumed={consumeAddRequest}
            onCustomerCreated={handleCustomerCreated}
            onDone={handleDone}
          />
        </SectionCard>
      ) : null}

      <SectionCard
        title={bt("Recently recorded sales")}
        description={bt("The five latest transactions in this workspace")}
        action={
          <Link
            to="/app/business/transactions"
            className="text-xs font-semibold text-[#101014] underline-offset-2 hover:underline"
          >
            {bt("View all transactions")}
          </Link>
        }
        contentClassName="p-0 sm:p-0"
      >
        {recentQuery.loading && !recentQuery.data ? (
          <div className="p-5 sm:p-6">
            <LoadingBlock label={bt("Loading recent sales…")} />
          </div>
        ) : !recentQuery.data || recentQuery.data.transactions.length === 0 ? (
          <div className="p-5 sm:p-6">
            <MiniEmpty
              icon={<Receipt className="h-4 w-4" />}
              title={bt("No transactions yet")}
              description={bt("Your recorded sales will appear here and on the Transactions page.")}
            />
          </div>
        ) : (
          <ul className="divide-y divide-[#E8E8E3]">
            {recentQuery.data.transactions.map((tx) => (
              <li key={tx.id}>
                <Link
                  to={`/app/business/transactions?tx=${tx.id}`}
                  className="flex items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-[#FAFAF7] sm:px-6"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#101014]">
                      {tx.customerName || bt("Walk-in customer")}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-[#777780]">
                      {tx.transactionReference} · {bizDate(tx.transactionDate, language)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <div className="flex flex-col items-end gap-1">
                      <span className="text-sm font-semibold tabular-nums text-[#101014]">
                        {bizMoney(tx.totalMinor, language)}
                      </span>
                      <span
                        className={cn(
                          "inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                          statusPillClass(tx.paymentStatus)
                        )}
                      >
                        {paymentStatusLabel(tx.paymentStatus, bt)}
                      </span>
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <p className="px-1 pb-2 text-[11px] leading-relaxed text-[#777780]">
        {bt("Today in your timezone")}: {today} ({timezone}).{" "}
        {bt("Financial records are never silently deleted — sales are edited with an audit trail, and refunds are recorded as separate refund records.")}
      </p>
    </BusinessLayout>
  );
}
