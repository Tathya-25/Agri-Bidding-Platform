import { useSearchParams } from 'react-router-dom';
import { cn } from '../../utils/cn';

export interface TabItem<K extends string> {
  key: K;
  label: string;
  count?: number;
}

/** The selected tab, kept in the URL (`?tab=`) so that reload and Back work. Unknown values mean the first tab. */
export function useTab<K extends string>(keys: readonly K[]): [K, (key: K) => void] {
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab') as K | null;
  const tab = requested && keys.includes(requested) ? requested : keys[0];
  return [tab, (key) => setParams({ tab: key })];
}

interface TabsProps<K extends string> {
  tabs: TabItem<K>[];
  active: K;
  onChange: (key: K) => void;
}

export function Tabs<K extends string>({ tabs, active, onChange }: TabsProps<K>) {
  return (
    <div role="tablist" className="mb-6 flex overflow-x-auto border-b border-neutral-200 [scrollbar-width:none] sm:gap-1">
      {tabs.map(({ key, label, count }) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={active === key}
          onClick={() => onChange(key)}
          className={cn(
            'flex items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 py-2.5 text-sm sm:gap-2 sm:px-4 font-semibold transition-colors',
            active === key
              ? 'border-emerald-600 text-emerald-700'
              : 'border-transparent text-neutral-500 hover:text-neutral-800',
          )}
        >
          {label}
          {count !== undefined && (
            <span
              className={cn(
                'rounded-full px-2 py-0.5 text-xs',
                active === key ? 'bg-emerald-100 text-emerald-800' : 'bg-neutral-100 text-neutral-600',
              )}
            >
              {count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
