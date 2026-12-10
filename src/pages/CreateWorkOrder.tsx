import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ImagePlus, Trash2 } from 'lucide-react';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import { ApiError, errorMessage, workOrdersApi } from '../services/api';
import { TermsConsent } from '../components/legal/TermsConsent';
import { Button } from '../components/ui/Button';
import { Select, Textarea } from '../components/ui/Field';
import { Input } from '../components/ui/Input';
import { CROP_TYPES, IMAGE_MIME_TYPES, INDIAN_STATES, MAX_AREA_ACRES, MAX_IMAGE_BYTES } from '@/shared/constants';

const OTHER = 'Other';
const MAX_IMAGE_MB = MAX_IMAGE_BYTES / 1024 / 1024;

/** `<input type="date">` gives "yyyy-mm-dd": read it in the user's own time zone (Date would assume UTC). */
const startOfDay = (date: string) => new Date(`${date}T00:00:00`).getTime();
const endOfDay = (date: string) => new Date(`${date}T23:59:59.999`).getTime();

export const CreateWorkOrder = () => {
  const navigate = useNavigate();
  const [crop, setCrop] = useState<string>(CROP_TYPES[0]);
  const [form, setForm] = useState({
    otherCrop: '',
    title: '',
    areaAcres: '',
    village: '',
    district: '',
    state: '',
    locationNote: '',
    description: '',
    harvestStart: '',
    harvestEnd: '',
    biddingCloses: '',
  });
  const [image, setImage] = useState<File | null>(null);
  const [termsVersion, setTermsVersion] = useState<string | null>(null);
  const [termsKey, setTermsKey] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const bind = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setForm((prev) => ({ ...prev, [key]: e.target.value })),
  });

  // Quick feedback only: the server checks all of this again.
  const problem = (): string | null => {
    const closesAt = new Date(form.biddingCloses).getTime();
    if (!form.harvestStart || !form.harvestEnd || Number.isNaN(closesAt)) return 'Fill in the harvest window and the bidding deadline.';
    if (form.harvestEnd < form.harvestStart) return 'The harvest window must end on or after the day it starts.';
    if (closesAt <= Date.now()) return 'The bidding deadline must be in the future.';
    if (closesAt >= endOfDay(form.harvestEnd)) return 'Bidding must close before the harvest window ends.';
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!termsVersion || isSubmitting) return;
    const invalid = problem();
    if (invalid) {
      toast.error(invalid);
      return;
    }

    const body = new FormData();
    body.append('cropType', crop === OTHER ? form.otherCrop : crop);
    for (const key of ['title', 'areaAcres', 'village', 'district', 'state', 'locationNote', 'description'] as const) {
      body.append(key, form[key]);
    }
    body.append('harvestWindowStart', String(startOfDay(form.harvestStart)));
    body.append('harvestWindowEnd', String(endOfDay(form.harvestEnd)));
    body.append('biddingClosesAt', String(new Date(form.biddingCloses).getTime()));
    body.append('termsVersion', termsVersion);
    if (image) body.append('image', image);

    setIsSubmitting(true);
    try {
      const { order } = await workOrdersApi.create(body);
      toast.success('Work order posted. Bidders can see it now.');
      navigate(`/producer/orders/${order.id}`, { replace: true });
    } catch (err) {
      toast.error(errorMessage(err, 'Could not post the work order.'));
      if (err instanceof ApiError && err.code === 'TERMS_VERSION_MISMATCH') {
        setTermsVersion(null);
        setTermsKey((k) => k + 1);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const today = format(new Date(), 'yyyy-MM-dd');

  return (
    <div className="mx-auto max-w-3xl p-4 sm:p-6 lg:p-8">
      <Link to="/producer" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-neutral-500 hover:text-neutral-800">
        <ArrowLeft className="h-4 w-4" /> Your work orders
      </Link>
      <h1 className="mb-6 text-2xl font-bold text-neutral-900">New harvesting work order</h1>

      <form onSubmit={handleSubmit} className="space-y-6">
        <Section title="The crop">
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label="Crop *" value={crop} onChange={(e) => setCrop(e.target.value)}>
              {[...CROP_TYPES, OTHER].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
            <Input label="Area (acres) *" type="number" min="0.1" max={MAX_AREA_ACRES} step="0.1" placeholder="e.g. 25" required {...bind('areaAcres')} />
          </div>
          {crop === OTHER && <Input label="Which crop? *" required maxLength={40} {...bind('otherCrop')} />}
          <Input label="Title (optional)" maxLength={120} placeholder="Left empty, we write one, e.g. “Wheat harvesting – 25 acres”" {...bind('title')} />
          <Textarea
            label="Description (optional)"
            maxLength={2000}
            placeholder="Crop condition, machine needed, straw management…"
            {...bind('description')}
          />
          <ImagePicker image={image} onChange={setImage} />
        </Section>

        <Section title="Where it is">
          <div className="grid gap-4 sm:grid-cols-3">
            <Input label="Village *" required maxLength={80} {...bind('village')} />
            <Input label="District *" required maxLength={80} {...bind('district')} />
            <Select label="State *" required {...bind('state')}>
              <option value="">Choose…</option>
              {INDIAN_STATES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </Select>
          </div>
          <Input label="How to find the field (optional)" maxLength={300} placeholder="Landmark, road access…" {...bind('locationNote')} />
        </Section>

        <Section title="When">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Harvest from *" type="date" min={today} required {...bind('harvestStart')} />
            <Input label="Harvest until *" type="date" min={form.harvestStart || today} required {...bind('harvestEnd')} />
          </div>
          <div>
            <Input label="Bidding closes *" type="datetime-local" required {...bind('biddingCloses')} />
            <p className="mt-1 text-xs text-neutral-500">
              No bids are taken after this. If you have not accepted one by then, the order expires.
            </p>
          </div>
        </Section>

        <TermsConsent key={termsKey} policyKey="producer_terms" value={termsVersion} onChange={setTermsVersion}>
          I am entitled to engage a contractor for this land, and the details above are accurate.
        </TermsConsent>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => navigate('/producer')}>
            Cancel
          </Button>
          <Button type="submit" disabled={!termsVersion || isSubmitting}>
            {isSubmitting ? 'Posting…' : 'Post work order'}
          </Button>
        </div>
      </form>
    </div>
  );
};

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="space-y-4 rounded-xl border border-neutral-200 bg-white p-5 shadow-sm sm:p-6">
    <h2 className="font-bold text-neutral-900">{title}</h2>
    {children}
  </section>
);

const ImagePicker = ({ image, onChange }: { image: File | null; onChange: (file: File | null) => void }) => {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!image) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(image);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);

  const handlePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // so that picking the same file again still counts as a change
    if (!file) return;
    if (!(IMAGE_MIME_TYPES as readonly string[]).includes(file.type)) {
      toast.error('Choose a JPEG, PNG or WebP photo.');
    } else if (file.size > MAX_IMAGE_BYTES) {
      toast.error(`That photo is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is ${MAX_IMAGE_MB} MB.`);
    } else {
      onChange(file);
    }
  };

  return (
    <div>
      <p className="mb-1 text-sm font-medium text-neutral-700">Photo of the field (optional)</p>
      {previewUrl ? (
        <div className="relative overflow-hidden rounded-lg border border-neutral-200">
          <img src={previewUrl} alt="Preview of the chosen photo" className="max-h-72 w-full object-cover" />
          <Button type="button" variant="outline" size="sm" onClick={() => onChange(null)} className="absolute right-3 top-3 bg-white">
            <Trash2 className="mr-1.5 h-3.5 w-3.5" /> Remove
          </Button>
        </div>
      ) : (
        <label className="flex cursor-pointer flex-col items-center gap-1 rounded-lg border-2 border-dashed border-neutral-300 p-6 text-center hover:border-emerald-400 hover:bg-emerald-50/50 focus-within:ring-2 focus-within:ring-emerald-500">
          <ImagePlus className="h-7 w-7 text-neutral-400" />
          <span className="text-sm font-medium text-neutral-700">Choose a photo</span>
          <span className="text-xs text-neutral-500">JPEG, PNG or WebP, up to {MAX_IMAGE_MB} MB</span>
          <input type="file" accept={IMAGE_MIME_TYPES.join(',')} onChange={handlePick} className="sr-only" />
        </label>
      )}
    </div>
  );
};
