import { ClipboardList, FileCheck2, Sprout } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { UpcomingCard } from './UpcomingCard';

// Placeholder until Slice 2 brings the Producer dashboard (orders, bids, contracts).
export const ProducerHome = () => {
  const { user } = useAuth();
  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 lg:p-8">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-neutral-900 mb-1">Welcome, {user?.displayName}</h1>
        <p className="text-neutral-500">
          Producer dashboard{user?.orgName ? ` · ${user.orgName}` : ''}. Post harvesting work orders and choose the best bid.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <UpcomingCard icon={<Sprout className="h-5 w-5" />} title="Post work orders" text="Crop, area, location, photo, harvest window and bidding deadline." />
        <UpcomingCard icon={<ClipboardList className="h-5 w-5" />} title="Compare sealed bids" text="See each bidder's price and reputation, with AI-assisted ranking." />
        <UpcomingCard icon={<FileCheck2 className="h-5 w-5" />} title="Verify the work" text="Review proof photos and mark the job Done, Half Done or Not Done." />
      </div>
    </div>
  );
};
