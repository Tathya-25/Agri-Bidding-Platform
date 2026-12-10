import { useId, useState } from 'react';
import { Star } from 'lucide-react';
import { cn } from '../../utils/cn';

const STARS = [1, 2, 3, 4, 5];
const MEANINGS = ['', 'Poor', 'Below average', 'Average', 'Good', 'Excellent'];

const starClass = (filled: boolean) => (filled ? 'fill-amber-400 text-amber-400' : 'text-neutral-300');

/** A rating that has been given. */
export const Stars = ({ rating }: { rating: number }) => (
  <span role="img" aria-label={`${rating} out of 5 stars`} className="inline-flex gap-0.5">
    {STARS.map((n) => (
      <Star key={n} className={cn('h-5 w-5', starClass(n <= rating))} />
    ))}
  </span>
);

interface StarInputProps {
  label: string;
  /** 0 until one is chosen. */
  value: number;
  onChange: (rating: number) => void;
}

/** Choose 1–5 stars. Radio buttons underneath, so the keyboard and screen readers work. */
export const StarInput = ({ label, value, onChange }: StarInputProps) => {
  const name = useId();
  const [hovered, setHovered] = useState(0);
  const shown = hovered || value;
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium text-neutral-700">{label}</legend>
      <div className="flex items-center gap-1" onMouseLeave={() => setHovered(0)}>
        {STARS.map((n) => (
          <label key={n} onMouseEnter={() => setHovered(n)} className="cursor-pointer rounded p-1 focus-within:ring-2 focus-within:ring-emerald-500">
            <input type="radio" name={name} value={n} checked={value === n} onChange={() => onChange(n)} className="sr-only" />
            <span className="sr-only">
              {n} {n === 1 ? 'star' : 'stars'}, {MEANINGS[n]}
            </span>
            <Star aria-hidden className={cn('h-8 w-8 transition-colors', starClass(n <= shown))} />
          </label>
        ))}
        <span aria-hidden className="ml-2 text-sm text-neutral-600">
          {MEANINGS[shown]}
        </span>
      </div>
    </fieldset>
  );
};
