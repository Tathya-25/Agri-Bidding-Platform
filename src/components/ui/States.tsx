import React from 'react';
import { WifiOff } from 'lucide-react';
import { Button } from './Button';

export const Loading = () => (
  <div className="flex justify-center py-16" role="status" aria-label="Loading">
    <div className="h-8 w-8 animate-spin rounded-full border-4 border-emerald-500 border-t-transparent" />
  </div>
);

export const EmptyState = ({ title, children }: { title: string; children?: React.ReactNode }) => (
  <div className="rounded-xl border border-dashed border-neutral-300 bg-white p-10 text-center">
    <h3 className="text-lg font-medium text-neutral-900">{title}</h3>
    {children && <div className="mt-2 text-sm text-neutral-500">{children}</div>}
  </div>
);

/** A failed load. The last data, if any, stays on screen below it. */
export const ErrorBanner = ({ message, onRetry }: { message: string; onRetry: () => void }) => (
  <div role="alert" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
    <span className="flex items-center gap-2">
      <WifiOff className="h-4 w-4 shrink-0" />
      {message}
    </span>
    <Button type="button" variant="outline" size="sm" onClick={onRetry} className="border-red-200 bg-white">
      Try again
    </Button>
  </div>
);
