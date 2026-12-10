import React from 'react';

/** Feature card for the temporary role home pages (replaced by real dashboards in Slice 2+). */
export const UpcomingCard = ({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) => (
  <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
    <div className="mb-3 inline-flex rounded-lg bg-emerald-50 p-2 text-emerald-700">{icon}</div>
    <h2 className="font-semibold text-neutral-900">{title}</h2>
    <p className="mt-1 text-sm text-neutral-500">{text}</p>
    <p className="mt-3 text-xs font-medium uppercase tracking-wide text-amber-700">Coming in the next update</p>
  </div>
);
