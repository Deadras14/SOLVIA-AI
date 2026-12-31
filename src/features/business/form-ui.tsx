// Shared Business Desk form control styles so every modal/page looks the same.
// Dark charcoal focus ring + lime halo matches the SOLVIA design system.

export const inputClass =
  "h-10 w-full rounded-xl border border-[#E8E8E3] bg-white px-3 text-sm text-[#101014] placeholder:text-[#9a9aa2] transition-colors focus:border-[#101014] focus:outline-none focus:ring-2 focus:ring-[#B6F184]/60 disabled:cursor-not-allowed disabled:bg-[#F7F7F3] disabled:text-[#777780]";

export const textareaClass =
  "min-h-[84px] w-full rounded-xl border border-[#E8E8E3] bg-white px-3 py-2.5 text-sm text-[#101014] placeholder:text-[#9a9aa2] transition-colors focus:border-[#101014] focus:outline-none focus:ring-2 focus:ring-[#B6F184]/60 disabled:cursor-not-allowed disabled:bg-[#F7F7F3]";

export const selectClass =
  "h-10 w-full cursor-pointer rounded-xl border border-[#E8E8E3] bg-white px-3 text-sm text-[#101014] transition-colors focus:border-[#101014] focus:outline-none focus:ring-2 focus:ring-[#B6F184]/60 disabled:cursor-not-allowed disabled:bg-[#F7F7F3]";

/** Card wrapper for inline list filters. */
export const filterBarClass =
  "flex flex-col gap-2.5 rounded-3xl border border-[#E8E8E3] bg-white p-3 shadow-[0_1px_2px_rgba(16,16,20,0.03)] sm:flex-row sm:flex-wrap sm:items-center sm:p-4";

/** Small pill-style secondary button used in filter bars and inline actions. */
export const pillButtonClass =
  "inline-flex h-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[#E8E8E3] bg-white px-3.5 text-xs font-semibold text-[#101014] transition-colors hover:border-[#101014]/25 hover:bg-[#FAFAF7] disabled:cursor-not-allowed disabled:opacity-50";

/** Status pill for lists/tables. */
export function statusPillClass(status: string): string {
  switch (status) {
    case "paid":
    case "active":
    case "approved":
      return "border-[#B6F184] bg-[#B6F184]/25 text-[#101014]";
    case "partially_paid":
    case "pending":
      return "border-amber-200 bg-amber-50 text-amber-900";
    case "unpaid":
    case "failed":
      return "border-rose-200 bg-rose-50 text-rose-700";
    default:
      return "border-[#E8E8E3] bg-[#F1F1EC] text-[#4b4b55]";
  }
}
