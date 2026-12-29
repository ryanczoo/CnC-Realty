import { DEMO_BANNER } from "@/lib/demo";

// Shown at the top of every dashboard page for the shared demo login. Same
// amber style as the upcoming-deadline alerts (DeadlineAlerts.tsx).
export function DemoBanner() {
  return (
    <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 font-sans text-sm text-amber-800">
      {DEMO_BANNER}
    </div>
  );
}
