import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MessageSquare, Send } from 'lucide-react';
import toast from 'react-hot-toast';
import { usePolling } from '../../hooks/usePolling';
import { contractsApi, errorMessage } from '../../services/api';
import { cn } from '../../utils/cn';
import { formatDateTime } from '../../utils/format';
import { Button } from '../ui/Button';
import { Textarea } from '../ui/Field';
import { ErrorBanner, Loading } from '../ui/States';
import { MAX_COMMENT_LENGTH } from '@/shared/constants';
import type { ContractComment } from '@/shared/types';

const POLL_INTERVAL_MS = 10_000;

/** The two parties' conversation. Open in every status, including after the verdict. */
export const CommentThread = ({ contractId }: { contractId: string }) => {
  const load = useCallback(() => contractsApi.comments(contractId), [contractId]);
  const { data, error, refresh } = usePolling(load, POLL_INTERVAL_MS);
  const [body, setBody] = useState('');
  const [isSending, setIsSending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const count = data?.comments.length ?? 0;
  useEffect(() => {
    // Keep the newest comment in view, scrolling the list only and never the page.
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [count]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = body.trim();
    if (!text || isSending) return;
    setIsSending(true);
    try {
      await contractsApi.addComment(contractId, text);
      setBody('');
      await refresh();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not send your comment.'));
    } finally {
      setIsSending(false);
    }
  };

  return (
    <section className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
      <h2 className="mb-4 flex items-center gap-2 font-bold text-neutral-900">
        <MessageSquare className="h-5 w-5 text-emerald-600" /> Comments{count > 0 && ` (${count})`}
      </h2>
      {error && <ErrorBanner message={error} onRetry={refresh} />}
      {!data && !error && <Loading />}
      {data && (
        <div ref={listRef} className="mb-4 max-h-96 space-y-3 overflow-y-auto">
          {count === 0 && <p className="text-sm text-neutral-500">No comments yet. Use this to agree timing, access and payment.</p>}
          {data.comments.map((comment) => (
            <Comment key={comment.id} comment={comment} />
          ))}
        </div>
      )}
      <form onSubmit={handleSend} className="space-y-2">
        <Textarea label="Add a comment" value={body} onChange={(e) => setBody(e.target.value)} maxLength={MAX_COMMENT_LENGTH} rows={2} />
        <div className="flex justify-end">
          <Button type="submit" size="sm" disabled={!body.trim() || isSending}>
            <Send className="mr-1.5 h-3.5 w-3.5" /> {isSending ? 'Sending…' : 'Send'}
          </Button>
        </div>
      </form>
    </section>
  );
};

const Comment: React.FC<{ comment: ContractComment }> = ({ comment: c }) => (
  <article className={cn('max-w-[85%] rounded-xl px-4 py-2.5 text-sm', c.isMine ? 'ml-auto bg-emerald-50' : 'bg-neutral-100')}>
    <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
      <span className="font-semibold text-neutral-900">{c.isMine ? 'You' : c.authorName}</span>
      <span
        className={cn(
          'rounded-full px-2 py-0.5 font-semibold',
          c.authorParty === 'producer' ? 'bg-emerald-100 text-emerald-800' : 'bg-sky-100 text-sky-900',
        )}
      >
        {c.authorParty === 'producer' ? 'Producer' : 'Contractor'}
      </span>
      <time dateTime={new Date(c.createdAt).toISOString()} className="text-neutral-500">
        {formatDateTime(c.createdAt)}
      </time>
    </p>
    <p className="mt-1 whitespace-pre-line break-words text-neutral-800">{c.body}</p>
  </article>
);
