import { FileText } from 'lucide-react';
import type { LegalPolicy } from '@/shared/types';

/** The full text of a Terms & Conditions policy, key points first. */
export const PolicyText = ({ policy }: { policy: LegalPolicy }) => (
  <div className="space-y-5 text-sm text-neutral-700">
    <p className="text-xs text-neutral-500">Effective {policy.effectiveDate}</p>
    <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
      <p className="mb-2 flex items-center gap-2 font-semibold text-emerald-900">
        <FileText className="h-4 w-4" /> Key points
      </p>
      <ul className="list-disc space-y-1 pl-5 text-emerald-900">
        {policy.summary.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
    </div>
    {policy.sections.map((section) => (
      <section key={section.heading}>
        <h3 className="mb-1.5 font-semibold text-neutral-900">{section.heading}</h3>
        <div className="space-y-2 leading-relaxed">
          {section.body.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      </section>
    ))}
  </div>
);
