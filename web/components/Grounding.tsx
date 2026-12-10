import { CircleCheck, CircleAlert, SearchX, ShieldOff, FileQuestion, TriangleAlert } from "lucide-react";
import type { Grounding } from "@/lib/api";

const MAP: Record<Grounding, { icon: typeof CircleCheck; label: string; className: string; hint: string }> = {
  grounded: { icon: CircleCheck, label: "Backed by your documents", className: "text-verified", hint: "Every part of this answer cites a passage. Click a yellow number to read it." },
  partial: { icon: CircleAlert, label: "Partly backed", className: "text-caution", hint: "Some statements in this answer don't cite a source. Check them before relying on them." },
  unverified: { icon: TriangleAlert, label: "No sources cited — don't rely on this", className: "text-danger", hint: "The model answered without pointing to a passage. Treat this as unverified." },
  not_found: { icon: SearchX, label: "Not in your documents", className: "text-muted", hint: "Cited didn't find an answer, so it didn't guess." },
  no_documents: { icon: FileQuestion, label: "No documents yet", className: "text-muted", hint: "Upload a document to start asking questions." },
  redacted: { icon: ShieldOff, label: "Removed", className: "text-muted", hint: "A document this answer relied on was deleted, so the answer was deleted too." },
};

export function GroundingBadge({ grounding }: { grounding: Grounding | null }) {
  if (!grounding) return null;
  const g = MAP[grounding];
  const Icon = g.icon;
  return (
    <p className={`mt-3 flex items-center gap-1.5 text-[0.8rem] font-medium ${g.className}`} title={g.hint}>
      <Icon size={15} aria-hidden />
      {g.label}
    </p>
  );
}
