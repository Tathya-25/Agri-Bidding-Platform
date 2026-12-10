import { Link } from 'react-router-dom';
import { ChevronRight, HardHat } from 'lucide-react';
import { formatDate, formatInr } from '../../utils/format';
import { OrderFacts } from '../orders/OrderFacts';
import { OrderImage } from '../orders/OrderImage';
import { StatusBadge } from '../orders/StatusBadge';
import type { ContractSummary } from '@/shared/types';

/** A contract in its Producer's list. */
export const ContractCard = ({ contract }: { contract: ContractSummary }) => (
  <Link
    to={`/contracts/${contract.id}`}
    className="flex flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 sm:flex-row"
  >
    <OrderImage order={contract.order} className="sm:aspect-auto sm:w-56 sm:shrink-0" />
    <div className="flex flex-1 flex-col gap-3 p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <StatusBadge status={contract.status} />
          <h2 className="mt-2 text-lg font-bold text-neutral-900">{contract.order.title}</h2>
        </div>
        <div className="text-right">
          <p className="text-xs text-neutral-500">Agreed</p>
          <p className="text-xl font-bold text-neutral-900">{formatInr(contract.agreedAmountInr)}</p>
        </div>
      </div>
      <p className="flex items-center gap-2 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900">
        <HardHat className="h-4 w-4 shrink-0" />
        <span>
          Contractor: <span className="font-semibold">{contract.contractor.displayName}</span>
          {contract.contractor.orgName && ` · ${contract.contractor.orgName}`}
        </span>
      </p>
      <OrderFacts order={contract.order} />
      <div className="mt-auto flex items-center justify-between border-t border-neutral-100 pt-3 text-sm">
        <span className="text-xs text-neutral-500">Accepted {formatDate(contract.createdAt)}</span>
        <span className="flex items-center font-medium text-emerald-700">
          {contract.status === 'submitted_for_review' ? 'Review the work' : 'Open contract'} <ChevronRight className="h-4 w-4" />
        </span>
      </div>
    </div>
  </Link>
);
