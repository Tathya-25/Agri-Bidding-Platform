import React, { useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { useObjectUrl } from '../../hooks/useObjectUrl';
import { ApiError, contractsApi, errorMessage } from '../../services/api';
import { prepareImage } from '../../utils/prepareImage';
import { Button } from '../ui/Button';
import { Textarea } from '../ui/Field';
import { IMAGE_MIME_TYPES, MAX_PROOF_NOTE_LENGTH, MAX_PROOF_PHOTOS } from '@/shared/constants';

interface ProofUploadFormProps {
  contractId: string;
  /** The page is out of date: proof was submitted, or the server said the contract has changed. */
  onChanged: () => void;
}

/** The Contractor's one submission: 1–5 photos and a note. */
export const ProofUploadForm = ({ contractId, onChanged }: ProofUploadFormProps) => {
  const [photos, setPhotos] = useState<File[]>([]);
  const [note, setNote] = useState('');
  const [isPreparing, setIsPreparing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const busy = isPreparing || isSubmitting;
  const room = MAX_PROOF_PHOTOS - photos.length;

  const handlePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = ''; // so that picking the same file again still counts as a change
    if (picked.length > room) toast.error(`You can add up to ${MAX_PROOF_PHOTOS} photos. Only the first ${room} of these were kept.`);

    setIsPreparing(true);
    // One at a time: a phone may not have the memory to resize five large photos at once.
    for (const file of picked.slice(0, room)) {
      try {
        const ready = await prepareImage(file);
        setPhotos((prev) => [...prev, ready]);
      } catch (err) {
        toast.error(errorMessage(err, 'That photo could not be used.'));
      }
    }
    setIsPreparing(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (photos.length === 0 || busy) return;
    const form = new FormData();
    form.append('note', note);
    for (const photo of photos) form.append('photos', photo);

    setIsSubmitting(true);
    try {
      await contractsApi.submitProof(contractId, form);
      toast.success('Submitted. The Producer has been told.');
      onChanged();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not submit your work.'));
      // Submitted in another tab, or marked as a no-show: there is nothing left to submit here.
      if (err instanceof ApiError && err.status === 409) onChanged();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <p className="mb-2 text-sm font-medium text-neutral-700">
          Photos of the finished work * ({photos.length} of {MAX_PROOF_PHOTOS})
        </p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map((photo, i) => (
            <Preview
              key={i}
              photo={photo}
              label={`Photo ${i + 1}`}
              onRemove={busy ? undefined : () => setPhotos((prev) => prev.filter((p) => p !== photo))}
            />
          ))}
          {room > 0 && (
            <label className="flex aspect-[4/3] cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-neutral-300 p-2 text-center hover:border-emerald-400 hover:bg-emerald-50/50 focus-within:ring-2 focus-within:ring-emerald-500 has-disabled:cursor-wait has-disabled:opacity-60">
              <ImagePlus className="h-7 w-7 text-neutral-400" />
              <span className="text-sm font-medium text-neutral-700">{isPreparing ? 'Preparing…' : 'Add photos'}</span>
              <span className="text-xs text-neutral-500">JPEG, PNG or WebP</span>
              <input type="file" multiple accept={IMAGE_MIME_TYPES.join(',')} onChange={handlePick} disabled={busy} className="sr-only" />
            </label>
          )}
        </div>
      </div>

      <Textarea
        label="Completion note (optional)"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={MAX_PROOF_NOTE_LENGTH}
        placeholder="What was done, and anything the Producer should know…"
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-neutral-500">You can submit only once, so check your photos first.</p>
        <Button type="submit" disabled={photos.length === 0 || busy} className="ml-auto">
          {isSubmitting ? 'Uploading…' : 'Submit Work for Review'}
        </Button>
      </div>
    </form>
  );
};

const Preview: React.FC<{ photo: File; label: string; onRemove?: () => void }> = ({ photo, label, onRemove }) => {
  const url = useObjectUrl(photo);
  return (
    <div className="relative aspect-[4/3] overflow-hidden rounded-lg border border-neutral-200 bg-neutral-100">
      {url && <img src={url} alt={label} className="h-full w-full object-cover" />}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${label.toLowerCase()}`}
          className="absolute right-1.5 top-1.5 rounded-full bg-white/90 p-1.5 text-neutral-700 shadow hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      )}
    </div>
  );
};
