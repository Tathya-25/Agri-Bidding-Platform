import { useState } from 'react';
import { ChevronLeft, ChevronRight, ImageOff } from 'lucide-react';
import { formatDateTime } from '../../utils/format';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import type { ProofSubmission } from '@/shared/types';

/** The Contractor's proof: note and photos, which enlarge when clicked. */
export const ProofGallery = ({ submission }: { submission: ProofSubmission | null }) => {
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  if (!submission) {
    return (
      <p className="flex items-center gap-2 rounded-lg bg-neutral-100 px-4 py-3 text-sm text-neutral-600">
        <ImageOff className="h-4 w-4 shrink-0" /> No proof submitted
      </p>
    );
  }

  const { photos } = submission;
  const open = openIndex === null ? null : photos[openIndex];
  const step = (by: number) => setOpenIndex((i) => (i === null ? null : (i + by + photos.length) % photos.length));
  const altFor = (i: number) => `Proof photo ${i + 1} of ${photos.length}${photos[i].isPlaceholder ? ' (placeholder)' : ''}`;

  return (
    <div>
      <p className="mb-2 text-xs text-neutral-500">Submitted {formatDateTime(submission.submittedAt)}</p>
      {submission.note && <p className="mb-3 whitespace-pre-line break-words text-sm text-neutral-700">“{submission.note}”</p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {photos.map((photo, i) => (
          <button
            key={photo.id}
            type="button"
            onClick={() => setOpenIndex(i)}
            className="aspect-[4/3] cursor-zoom-in overflow-hidden rounded-lg border border-neutral-200 bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <img src={photo.url} alt={altFor(i)} loading="lazy" className="h-full w-full object-cover transition-transform hover:scale-105" />
          </button>
        ))}
      </div>

      {open && (
        <Modal
          isOpen
          onClose={() => setOpenIndex(null)}
          title={`Proof photo ${openIndex! + 1} of ${photos.length}`}
          size="xl"
          footer={
            photos.length > 1 && (
              <div className="flex justify-between">
                <Button type="button" variant="outline" onClick={() => step(-1)}>
                  <ChevronLeft className="mr-1 h-4 w-4" /> Previous
                </Button>
                <Button type="button" variant="outline" onClick={() => step(1)}>
                  Next <ChevronRight className="ml-1 h-4 w-4" />
                </Button>
              </div>
            )
          }
        >
          <img src={open.url} alt={altFor(openIndex!)} className="mx-auto max-h-[60vh] w-auto object-contain" />
        </Modal>
      )}
    </div>
  );
};
