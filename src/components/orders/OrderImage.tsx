import { useState } from 'react';
import { Sprout } from 'lucide-react';
import { cn } from '../../utils/cn';
import type { WorkOrderBase } from '@/shared/types';

interface OrderImageProps {
  order: Pick<WorkOrderBase, 'imageUrl' | 'imageIsPlaceholder' | 'cropType' | 'village'>;
  className?: string;
}

/** The order's photo, or a crop tile if it has none (or it cannot be loaded). */
export const OrderImage = ({ order, className }: OrderImageProps) => {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const frame = cn('aspect-[16/10] w-full overflow-hidden', className);

  if (!order.imageUrl || order.imageUrl === failedUrl) {
    return (
      <div className={cn(frame, 'flex flex-col items-center justify-center gap-2 bg-gradient-to-b from-emerald-50 to-emerald-200 text-emerald-800')}>
        <Sprout className="h-10 w-10" />
        <span className="text-sm font-semibold">{order.cropType}</span>
      </div>
    );
  }
  return (
    <div className={cn(frame, 'bg-neutral-100')}>
      <img
        src={order.imageUrl}
        alt={order.imageIsPlaceholder ? `${order.cropType} (placeholder image)` : `${order.cropType} field at ${order.village}`}
        loading="lazy"
        onError={() => setFailedUrl(order.imageUrl)}
        className="h-full w-full object-cover"
      />
    </div>
  );
};
