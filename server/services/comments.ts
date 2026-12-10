import crypto from 'node:crypto';
import { runInImmediateTransaction, type Db } from '../db/connection.ts';
import type { UserRow } from './auth.ts';
import { assertContractParty, findContractOrThrow } from './contracts.ts';
import { links, notify } from './notifications.ts';
import type { ContractComment } from '../../shared/types.ts';

// Open to both parties whatever the contract's status: this is also where they talk
// after the verdict, and the first step of a dispute under the Terms.

interface CommentRow {
  id: string;
  author_id: string;
  author_name: string;
  body: string;
  created_at: number;
}

/** Oldest first. */
export function listComments(db: Db, contractId: string, viewer: Pick<UserRow, 'id'>): ContractComment[] {
  const contract = findContractOrThrow(db, contractId);
  assertContractParty(contract, viewer);
  const rows = db
    .prepare(
      `SELECT m.id, m.author_id, u.display_name AS author_name, m.body, m.created_at
         FROM comments m JOIN users u ON u.id = m.author_id
        WHERE m.contract_id = ? ORDER BY m.created_at, m.rowid`,
    )
    .all(contract.id) as unknown as CommentRow[];
  return rows.map((r) => ({
    id: r.id,
    authorName: r.author_name,
    authorParty: r.author_id === contract.producer_id ? 'producer' : 'contractor',
    isMine: r.author_id === viewer.id,
    body: r.body,
    createdAt: r.created_at,
  }));
}

export function addComment(db: Db, contractId: string, body: string, author: UserRow, now = Date.now()): ContractComment {
  return runInImmediateTransaction(db, () => {
    const contract = findContractOrThrow(db, contractId);
    const authorParty = assertContractParty(contract, author);
    const id = crypto.randomUUID();
    db.prepare('INSERT INTO comments (id, contract_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?)').run(
      id,
      contract.id,
      author.id,
      body,
      now,
    );
    notify(db, {
      userId: authorParty === 'producer' ? contract.contractor_id : contract.producer_id,
      type: 'comment',
      title: 'New comment',
      body: `${author.display_name} commented on ${contract.title}.`,
      link: links.contract(contract.id),
      now,
    });
    return { id, authorName: author.display_name, authorParty, isMine: true, body, createdAt: now };
  });
}
