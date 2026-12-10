import { CalendarDays, Map, MapPin, Navigation } from 'lucide-react';
import { formatAcres, formatWindow } from '../../utils/format';
import type { WorkOrderBase } from '@/shared/types';

/** Location, area and harvest window, one per line. */
export const OrderFacts = ({ order, showNote = false }: { order: WorkOrderBase; showNote?: boolean }) => (
  <div className="space-y-2 text-sm text-neutral-600">
    <p className="flex items-start gap-2">
      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-neutral-400" />
      <span>
        <span className="font-medium text-neutral-900">{order.village}</span>, {order.district}, {order.state}
      </span>
    </p>
    {showNote && order.locationNote && (
      <p className="flex items-start gap-2">
        <Navigation className="mt-0.5 h-4 w-4 shrink-0 text-neutral-400" />
        <span>{order.locationNote}</span>
      </p>
    )}
    <p className="flex items-start gap-2">
      <Map className="mt-0.5 h-4 w-4 shrink-0 text-neutral-400" />
      <span>
        {order.cropType} · {formatAcres(order.areaAcres)}
      </span>
    </p>
    <p className="flex items-start gap-2">
      <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-neutral-400" />
      <span>Harvest {formatWindow(order.harvestWindowStart, order.harvestWindowEnd)}</span>
    </p>
  </div>
);
