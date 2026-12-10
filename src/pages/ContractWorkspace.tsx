import React, { useCallback, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, CircleDashed, Clock, HardHat, Scale, Sprout, UserX, XCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePolling } from '../hooks/usePolling';
import { contractsApi } from '../services/api';
import { CommentThread } from '../components/contracts/CommentThread';
import { OutcomeBadge } from '../components/contracts/OutcomeBadge';
import { ProofGallery } from '../components/contracts/ProofGallery';
import { ProofUploadForm } from '../components/contracts/ProofUploadForm';
import { Stars } from '../components/contracts/StarRating';
import { VerifyModal } from '../components/contracts/VerifyModal';
import { OrderFacts } from '../components/orders/OrderFacts';
import { OrderImage } from '../components/orders/OrderImage';
import { StatusBadge } from '../components/orders/StatusBadge';
import { Button } from '../components/ui/Button';
import { ErrorBanner, Loading } from '../components/ui/States';
import { cn } from '../utils/cn';
import { formatDate, formatDateTime, formatInr } from '../utils/format';
import type { ContractDetail, ContractParty, VerificationOutcome } from '@/shared/types';

/** Remounted for each contract, so a notification that opens another one never shows the wrong job. */
export const ContractWorkspace = () => {
  const { id = '' } = useParams();
  return <Workspace key={id} id={id} />;
};

const Workspace: React.FC<{ id: string }> = ({ id }) => {
  const load = useCallback(async () => (await contractsApi.get(id)).contract, [id]);
  const { data: contract, error, refresh } = usePolling(load);
  // Holds the contract as it was when the Producer chose, whatever polling brings in meanwhile.
  const [verdict, setVerdict] = useState<{ contract: ContractDetail; outcome: VerificationOutcome } | null>(null);
  const closeModal = useCallback(() => setVerdict(null), []);

  return (
    <div className="mx-auto max-w-5xl p-4 sm:p-6 lg:p-8">
      <BackLink isVerified={contract?.status === 'verified'} />
      {error && <ErrorBanner message={error} onRetry={refresh} />}
      {!contract && !error && <Loading />}
      {contract && (
        <div className="grid items-start gap-6 lg:grid-cols-5">
          <div className="space-y-6 lg:col-span-2">
            <JobCard contract={contract} />
            <LiabilityNotice contract={contract} />
          </div>
          <div className="space-y-6 lg:col-span-3">
            {contract.status === 'verified' ? (
              <VerifiedPanel contract={contract} />
            ) : contract.viewer === 'producer' ? (
              <ProducerPanel contract={contract} onVerdict={(outcome) => setVerdict({ contract, outcome })} />
            ) : (
              <ContractorPanel contract={contract} onChanged={refresh} />
            )}
            <CommentThread contractId={id} />
          </div>
        </div>
      )}
      {verdict && <VerifyModal {...verdict} onClose={closeModal} onChanged={refresh} />}
    </div>
  );
};

const BackLink = ({ isVerified }: { isVerified: boolean }) => {
  const { user } = useAuth();
  const [to, label] =
    user?.role === 'producer'
      ? [`/producer?tab=${isVerified ? 'archived' : 'contracts'}`, 'Your contracts']
      : [`/my-bids?tab=${isVerified ? 'archived' : 'approved'}`, 'My bids'];
  return (
    <Link to={to} className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-neutral-500 hover:text-neutral-800">
      <ArrowLeft className="h-4 w-4" /> {label}
    </Link>
  );
};

// ---- Left column ----

const JobCard = ({ contract }: { contract: ContractDetail }) => {
  const { order, contractor } = contract;
  return (
    <section className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm">
      <OrderImage order={order} />
      <div className="space-y-4 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={contract.status} />
          {contract.verificationOutcome && <OutcomeBadge outcome={contract.verificationOutcome} />}
        </div>
        <h1 className="text-xl font-bold text-neutral-900">{order.title}</h1>
        <div className="rounded-lg bg-neutral-50 px-4 py-3">
          <p className="text-xs text-neutral-500">Agreed amount</p>
          <p className="text-2xl font-bold text-neutral-900">{formatInr(contract.agreedAmountInr)}</p>
        </div>
        <OrderFacts order={order} showNote />
        {order.description && <p className="whitespace-pre-line text-sm text-neutral-700">{order.description}</p>}
        <div className="space-y-3 border-t border-neutral-100 pt-4">
          <Party party="producer" name={order.producer.displayName} org={order.producer.orgName} isViewer={contract.viewer === 'producer'} />
          <Party party="contractor" name={contractor.displayName} org={contractor.orgName} isViewer={contract.viewer === 'contractor'} />
        </div>
        <p className="border-t border-neutral-100 pt-3 text-xs text-neutral-500">
          Bid accepted {formatDateTime(contract.createdAt)}
          {contract.viewer === 'producer' && (
            <>
              {' · '}
              <Link to={`/producer/orders/${order.id}`} className="font-semibold text-emerald-700 hover:underline">
                See the order and all bids
              </Link>
            </>
          )}
        </p>
      </div>
    </section>
  );
};

const Party = ({ party, name, org, isViewer }: { party: ContractParty; name: string; org: string | null; isViewer: boolean }) => {
  const [Icon, label, style] =
    party === 'producer' ? ([Sprout, 'Producer', 'bg-emerald-100 text-emerald-700'] as const) : ([HardHat, 'Contractor', 'bg-sky-100 text-sky-800'] as const);
  return (
    <div className="flex items-center gap-3">
      <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-full', style)}>
        <Icon className="h-4.5 w-4.5" />
      </span>
      <div className="min-w-0 text-sm">
        <p className="text-xs text-neutral-500">{label}</p>
        <p className="font-semibold text-neutral-900">
          {name}
          {isViewer && <span className="font-normal text-neutral-500"> (you)</span>}
        </p>
        {org && <p className="text-xs text-neutral-500">{org}</p>}
      </div>
    </div>
  );
};

const LiabilityNotice = ({ contract: { liabilitySummary } }: { contract: ContractDetail }) => (
  <section className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-amber-950">
    <h2 className="mb-2 flex items-center gap-2 text-sm font-bold">
      <Scale className="h-4 w-4 shrink-0" /> {liabilitySummary.heading}
    </h2>
    <ul className="list-disc space-y-1.5 pl-5 text-xs leading-relaxed">
      {liabilitySummary.points.map((point) => (
        <li key={point}>{point}</li>
      ))}
    </ul>
  </section>
);

// ---- Right column: what happens next, for whoever is looking ----

const Panel = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="space-y-4 rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
    <h2 className="text-lg font-bold text-neutral-900">{title}</h2>
    {children}
  </section>
);

const Waiting = ({ children }: { children: React.ReactNode }) => (
  <p className="flex items-start gap-2 rounded-lg bg-sky-50 px-4 py-3 text-sm text-sky-900">
    <Clock className="mt-0.5 h-4 w-4 shrink-0" />
    <span>{children}</span>
  </p>
);

const ContractorPanel = ({ contract, onChanged }: { contract: ContractDetail; onChanged: () => void }) =>
  contract.status === 'active' ? (
    <Panel title="Submit your finished work">
      <p className="text-sm text-neutral-600">
        When the job is done, add photos of the field. {contract.order.producer.displayName} will check them and give the final verdict.
      </p>
      <ProofUploadForm contractId={contract.id} onChanged={onChanged} />
    </Panel>
  ) : (
    <Panel title="Your proof of work">
      <Waiting>Waiting for {contract.order.producer.displayName} to review your work.</Waiting>
      <ProofGallery submission={contract.submission} />
    </Panel>
  );

const ProducerPanel = ({ contract, onVerdict }: { contract: ContractDetail; onVerdict: (outcome: VerificationOutcome) => void }) =>
  contract.status === 'active' ? (
    <Panel title="Work in progress">
      <Waiting>Waiting for {contract.contractor.displayName} to submit proof. You will be notified when it arrives.</Waiting>
      <div className="border-t border-neutral-100 pt-4">
        <p className="mb-2 text-sm text-neutral-600">Did the Contractor never turn up, or leave without finishing?</p>
        <Button type="button" variant="outline" size="sm" onClick={() => onVerdict('not_done')} className="h-auto min-h-8 py-1.5 text-red-700 hover:bg-red-50">
          <UserX className="mr-1.5 h-4 w-4 shrink-0" /> Mark Not Done (No-Show / Incomplete)
        </Button>
      </div>
    </Panel>
  ) : (
    <Panel title="Review the work">
      <ProofGallery submission={contract.submission} />
      <div className="border-t border-neutral-100 pt-4">
        <p className="mb-3 text-sm font-semibold text-neutral-900">Was the job done?</p>
        <div className="grid gap-2 sm:grid-cols-3">
          <Button type="button" size="lg" onClick={() => onVerdict('done')}>
            <CheckCircle2 className="mr-2 h-5 w-5" /> Done
          </Button>
          <Button type="button" size="lg" onClick={() => onVerdict('half_done')} className="bg-amber-400 text-amber-950 hover:bg-amber-500">
            <CircleDashed className="mr-2 h-5 w-5" /> Half Done
          </Button>
          <Button type="button" size="lg" variant="danger" onClick={() => onVerdict('not_done')}>
            <XCircle className="mr-2 h-5 w-5" /> Not Done
          </Button>
        </div>
        <p className="mt-2 text-xs text-neutral-500">You will add a rating and a review before anything is saved.</p>
      </div>
    </Panel>
  );

const BANNERS: Record<VerificationOutcome, string> = {
  done: 'border-emerald-200 bg-emerald-50',
  half_done: 'border-amber-200 bg-amber-50',
  not_done: 'border-red-200 bg-red-50',
};

const VerifiedPanel = ({ contract }: { contract: ContractDetail }) => {
  const { verificationOutcome: outcome, review, verifiedAt } = contract;
  return (
    <>
      <section className={cn('rounded-xl border p-5', outcome && BANNERS[outcome])}>
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-lg font-bold text-neutral-900">Verified</h2>
          {outcome && <OutcomeBadge outcome={outcome} className="px-3 py-1 text-sm" />}
        </div>
        {review && (
          <div className="mt-3">
            <Stars rating={review.rating} />
            <p className="mt-2 whitespace-pre-line break-words text-sm text-neutral-800">“{review.body}”</p>
            <p className="mt-2 text-xs text-neutral-600">
              {contract.order.producer.displayName}
              {verifiedAt && `, ${formatDate(verifiedAt)}`}. This verdict is final.
            </p>
          </div>
        )}
      </section>
      <Panel title="Proof of work">
        <ProofGallery submission={contract.submission} />
      </Panel>
    </>
  );
};
