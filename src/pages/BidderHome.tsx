import { Gavel, HardHat, Search } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { UpcomingCard } from './UpcomingCard';

// Placeholder until Slice 2 brings the marketplace and "My bids".
export const BidderHome = () => {
  const { user, activeContractCount } = useAuth();
  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 lg:p-8">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-neutral-900 mb-1">Welcome, {user?.displayName}</h1>
        <p className="text-neutral-500">
          Bidder marketplace{user?.orgName ? ` · ${user.orgName}` : ''}.
          {activeContractCount > 0 && ` You are the Contractor on ${activeContractCount} active job(s).`}
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <UpcomingCard icon={<Search className="h-5 w-5" />} title="Browse open orders" text="Harvesting jobs near you with photos, location and deadlines." />
        <UpcomingCard icon={<Gavel className="h-5 w-5" />} title="Place sealed bids" text="One binding bid per order; other bidders never see your price." />
        <UpcomingCard icon={<HardHat className="h-5 w-5" />} title="Work as Contractor" text="Win a bid, do the job, upload proof photos and build your reputation." />
      </div>
    </div>
  );
};
