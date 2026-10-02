import { isStaging } from "@/lib/env";

/** A loud strip so nobody mistakes the staging copy for the live system. */
export function StagingBanner() {
  if (!isStaging()) return null;
  return (
    <div className="bg-warn px-4 py-1.5 text-center text-sm font-bold text-white print:hidden">
      STAGING COPY — test freely: changes here don&apos;t affect the live system, and emails go to the admin only.
    </div>
  );
}
