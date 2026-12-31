import React from "react";
import { Clock } from "lucide-react";
import { useBizT } from "@/lib/business/i18n";
import { BusinessLayout, type BusinessPageKey } from "./BusinessLayout";

/**
 * Temporary in-progress panel used while a Business Desk section is being
 * built stage by stage. Replaced by the real page in its stage.
 */
export function BusinessStagePlaceholder({
  page,
  title,
  note,
}: {
  page: BusinessPageKey;
  title: string;
  note: string;
}) {
  const { bt } = useBizT();
  return (
    <BusinessLayout page={page} title={bt(title)} subtitle={bt(note)}>
      <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-[#E8E8E3] bg-white px-6 py-14 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#101014] text-[#B6F184]">
          <Clock className="h-5 w-5" />
        </div>
        <h2 className="mt-4 text-lg font-semibold text-[#101014]">{bt(title)}</h2>
        <p className="mt-1.5 max-w-md text-sm leading-relaxed text-[#777780]">
          {bt("This section is being finished in the current build stage. The navigation, workspace switcher and isolation checks are already active.")}
        </p>
      </div>
    </BusinessLayout>
  );
}
