import React, { useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ErrorBlock,
  LoadingBlock,
  MiniEmpty,
  SectionCard,
  StatCard,
} from "@/features/personal/ui";
import { BusinessLayout } from "@/features/business/BusinessLayout";
import { useBusiness } from "@/features/business/context";
import { useBusinessData } from "@/features/business/use-business";
import { DateRangeControl, useBizRange } from "@/features/business/DateRangeControl";
import { BarChart, HorizontalBars } from "@/features/business/charts";
import { filterBarClass, selectClass } from "@/features/business/form-ui";
import {
  expenseCategoryLabel,
  incomeCategoryLabel,
} from "@/features/business/labels";
import { bizMoney, useBizT } from "@/lib/business/i18n";
import { BUSINESS_REPORT_TYPES, type BusinessReportType } from "@/lib/business/constants";
import {
  downloadReportCsv,
  getBusinessReport,
  listCustomers,
} from "@/lib/business/api";
import { cn } from "@/lib/utilities/cn";

export default function BusinessReportsPage() {
  const { language, bt } = useBizT();
  const { activeWorkspaceId } = useBusiness();
  const range = useBizRange("this_month", { allowAll: false });

  const [type, setType] = useState<BusinessReportType>("sales");
  const [customerFilter, setCustomerFilter] = useState("");
  const [downloading, setDownloading] = useState(false);

  const report = useBusinessData(
    (ws) =>
      getBusinessReport(ws, {
        type,
        preset: range.applied.preset,
        from: range.applied.preset === "custom" ? range.applied.from : undefined,
        to: range.applied.preset === "custom" ? range.applied.to : undefined,
        customerId: customerFilter || undefined,
      }),
    [type, range.rangeKey, customerFilter]
  );

  const customersQuery = useBusinessData((ws) => listCustomers(ws, { includeArchived: true, sort: "name" }), []);
  const customers = customersQuery.data?.customers ?? [];

  async function handleDownload() {
    if (!activeWorkspaceId || downloading) return;
    setDownloading(true);
    try {
      await downloadReportCsv(activeWorkspaceId, {
        type,
        preset: range.applied.preset,
        from: range.applied.preset === "custom" ? range.applied.from : undefined,
        to: range.applied.preset === "custom" ? range.applied.to : undefined,
        customerId: customerFilter || undefined,
      });
    } finally {
      setDownloading(false);
    }
  }

  const r = report.data?.report;
  const loading = report.loading && !report.data;
  const hasError = Boolean(report.error && !report.data);

  return (
    <BusinessLayout
      page="reports"
      title={bt("Reports")}
      subtitle={bt("View your business performance with interactive charts and summaries.")}
      actions={
        <Button size="sm" className="h-10" onClick={handleDownload} disabled={downloading || !r}>
          <Download className="h-4 w-4" />
          {downloading ? bt("Downloading…") : bt("Export CSV")}
        </Button>
      }
    >
      <div className={cn(filterBarClass, "items-start sm:items-center")}>
        <select value={type} onChange={(e) => setType(e.target.value as BusinessReportType)} className={selectClass}>
          {BUSINESS_REPORT_TYPES.map((t) => (
            <option key={t} value={t}>
              {bt(t)}
            </option>
          ))}
        </select>
        <DateRangeControl range={range} />
        <select value={customerFilter} onChange={(e) => setCustomerFilter(e.target.value)} className={selectClass}>
          <option value="">{bt("All customers")}</option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <LoadingBlock label={bt("Generating report…")} />
      ) : hasError ? (
        <ErrorBlock message={report.error || ""} onRetry={report.reload} />
      ) : r ? (
        <div className="space-y-6">
          {/* Summary cards based on report type */}
          {r.summary && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {Object.entries(r.summary).map(([reportKey, value]) => {
                const labelMap: Record<string, string> = {
                  grossSalesMinor: "Gross sales",
                  discountsMinor: "Discounts",
                  netSalesMinor: "Net sales",
                  refundsMinor: "Refunds",
                  netSalesAfterRefundsMinor: "Net sales after refunds",
                  otherIncomeMinor: "Other income",
                  totalIncomeMinor: "Total income",
                  expensesMinor: "Expenses",
                  netOperatingResultMinor: "Net operating result",
                  transactionCount: "Transactions",
                  averageTransactionMinor: "Avg transaction",
                  receivablesMinor: "Receivables",
                  customerCount: "Customers",
                  withPurchasesCount: "Customers with purchases",
                  totalPurchasesMinor: "Total purchases",
                };
                const label = labelMap[reportKey] ?? String(reportKey);
                return (
                  <StatCard key={reportKey} label={bt(label)} value={bizMoney(typeof value === 'number' ? value : 0, language)} />
                );
              })}
            </div>
          )}

          {/* Series / trend chart */}
          {r.series && r.series.length > 0 && (
            <SectionCard title={bt("Trend")}>
              <div className="h-64 p-4">
                <BarChart
                  data={r.series!.map((s: Record<string, unknown>) => ({ 
                    label: s.label as string, 
                    valueMinor: Number(s.netSalesAfterRefundsMinor ?? s.valueMinor ?? s.grossSalesMinor ?? 0) 
                  }))}
                  ariaLabel={bt("Report Trend")}
                  formatValue={(m) => bizMoney(m, language)}
                />
              </div>
            </SectionCard>
          )}

          {r.rows && r.rows.length > 0 && (
            <SectionCard title={bt("Detailed breakdown")} contentClassName="p-0">
              <ul className="divide-y divide-[#E8E8E3]">
                {r.rows!.map((row: Record<string, unknown>, idx: number) => (
                  <li key={idx} className="flex justify-between px-6 py-3 text-sm">
                    <span className="text-[#101014]">{String(row.label ?? row.customerName ?? row.category ?? bt("Item"))}</span>
                    <span className="font-semibold tabular-nums text-[#101014]">{bizMoney(Number(row.valueMinor ?? row.totalPurchasesMinor ?? row.grossSalesMinor ?? 0), language)}</span>
                  </li>
                ))}
              </ul>
            </SectionCard>
          )}

          {/* Category breakdowns when applicable */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {r.incomeByCategory && r.incomeByCategory.length > 0 && (
              <SectionCard title={bt("Income by category")}>
                <HorizontalBars
                  items={r.incomeByCategory!.map((c: { category: string; totalMinor: number }) => ({
                    label: incomeCategoryLabel(c.category, bt),
                    valueMinor: c.totalMinor,
                  }))}
                  formatValue={(m) => bizMoney(m, language)}
                />
              </SectionCard>
            )}
            {r.expensesByCategory && r.expensesByCategory.length > 0 && (
              <SectionCard title={bt("Expenses by category")}>
                <HorizontalBars
                  items={r.expensesByCategory!.map((c: { category: string; totalMinor: number }) => ({
                    label: expenseCategoryLabel(c.category, bt),
                    valueMinor: c.totalMinor,
                  }))}
                  formatValue={(m) => bizMoney(m, language)}
                />
              </SectionCard>
            )}
          </div>

          <p className="text-center text-xs text-[#777780]">{bt("Note: These figures are for management reporting and are not audited or official tax documents.")}</p>
        </div>
      ) : (
        <MiniEmpty title={bt("No report data")} description={bt("Select filters or try a different date range.")} />
      )}
    </BusinessLayout>
  );
}
