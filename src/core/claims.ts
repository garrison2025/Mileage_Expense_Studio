import { formatCents, type Cents } from './money';

export type ClaimStatus = 'draft' | 'submitted' | 'approved' | 'rejected' | 'voided';

export interface ClaimItemRecord {
  itemId: string;
  claimId: string;
  sourceId: string;
  component: 'mileage' | 'parking' | 'tolls' | 'other';
  claimedCents: Cents;
  approvedCents: Cents | null; // null = pending review (never coerced to 0)
  allocationStatus: 'draft' | 'reserved' | 'approved' | 'released';
}

export interface ClaimRecord {
  claimId: string;
  sourceId: string;
  status: ClaimStatus;
  claimedCents: Cents; // A
  approvedCents: Cents | null; // B (null = pending review)
  revision: number;
  createdAt: string;
}

export interface ReimbursementEvent {
  eventId: string;
  claimId: string;
  type: 'payment' | 'refund';
  amountCents: Cents;
  date: string;
  reversesEventId?: string | null; // required for refunds
  idempotencyKey: string;
}

export interface ClaimReconciliation {
  claimedCents: Cents; // A
  approvedCents: Cents | null; // B
  netPaidCents: Cents; // N = sum(payments) - sum(refunds)
  unapprovedCents: Cents | null; // A - B when B known
  dueCents: Cents | null; // max(B - N, 0) when B known
  overpaidCents: Cents | null; // max(N - B, 0) when B known
  status: 'pending_approval' | 'pending_reconciliation' | 'open' | 'settled' | 'overpaid' | 'voided';
}

/**
 * Reconcile a claim strictly per V4 §3A (M10, M13, M14, M19):
 * - Blank approval (null) is NEVER treated as 0.
 * - Payment received before approval yields `pending_reconciliation` (never overpaid/settled).
 */
export function reconcileClaim(claim: ClaimRecord, events: ReimbursementEvent[]): ClaimReconciliation {
  const claimEvents = events.filter((e) => e.claimId === claim.claimId);
  let payments = 0;
  let refunds = 0;
  for (const e of claimEvents) {
    if (e.type === 'payment') payments += e.amountCents;
    else refunds += e.amountCents;
  }
  const netPaidCents = payments - refunds;

  if (claim.status === 'voided') {
    return {
      claimedCents: claim.claimedCents,
      approvedCents: claim.approvedCents,
      netPaidCents,
      unapprovedCents: claim.approvedCents === null ? null : claim.claimedCents - claim.approvedCents,
      dueCents: 0,
      overpaidCents: 0,
      status: 'voided',
    };
  }

  if (claim.approvedCents === null) {
    return {
      claimedCents: claim.claimedCents,
      approvedCents: null,
      netPaidCents,
      unapprovedCents: null,
      dueCents: null,
      overpaidCents: null,
      status: netPaidCents > 0 ? 'pending_reconciliation' : 'pending_approval',
    };
  }

  const unapprovedCents = claim.claimedCents - claim.approvedCents;
  const dueCents = Math.max(claim.approvedCents - netPaidCents, 0);
  const overpaidCents = Math.max(netPaidCents - claim.approvedCents, 0);

  let status: ClaimReconciliation['status'] = 'open';
  if (overpaidCents > 0) status = 'overpaid';
  else if (dueCents === 0) status = 'settled';

  return {
    claimedCents: claim.claimedCents,
    approvedCents: claim.approvedCents,
    netPaidCents,
    unapprovedCents,
    dueCents,
    overpaidCents,
    status,
  };
}

/**
 * Append a payment or refund event with idempotency (M18) and refundable balance guard (M15).
 */
export function recordReimbursementEvent(
  events: ReimbursementEvent[],
  incoming: ReimbursementEvent
): { ok: boolean; events: ReimbursementEvent[]; duplicate?: boolean; error?: string } {
  // M18: Idempotent deduplication by eventId or idempotencyKey
  const dup = events.find(
    (e) => e.idempotencyKey === incoming.idempotencyKey || e.eventId === incoming.eventId
  );
  if (dup) {
    return { ok: true, events, duplicate: true };
  }

  if (incoming.amountCents <= 0) {
    return { ok: false, events, error: 'Event amount must be positive.' };
  }

  if (incoming.type === 'refund') {
    if (!incoming.reversesEventId) {
      return { ok: false, events, error: 'Refund must reference the original payment event.' };
    }
    const original = events.find(
      (e) => e.eventId === incoming.reversesEventId && e.type === 'payment' && e.claimId === incoming.claimId
    );
    if (!original) {
      return { ok: false, events, error: 'Original payment event not found for this claim.' };
    }
    const refundedSoFar = events
      .filter((e) => e.type === 'refund' && e.reversesEventId === original.eventId)
      .reduce((acc, e) => acc + e.amountCents, 0);
    const refundableBalance = original.amountCents - refundedSoFar;

    // M15: Prevent refunding more than remaining refundable balance
    if (incoming.amountCents > refundableBalance) {
      return {
        ok: false,
        events,
        error: `Refund exceeds refundable balance (${formatCents(refundableBalance)} remaining).`,
      };
    }
  }

  return { ok: true, events: [...events, incoming] };
}

/**
 * Compute remaining claimable quota for a source ID (M16, M17).
 * Voided/rejected claims with no payments release their reservation.
 */
export function getRemainingSourceQuota(
  sourceId: string,
  sourceTotalQuotaCents: Cents,
  claims: ClaimRecord[]
): Cents {
  const used = claims
    .filter((c) => c.sourceId === sourceId && (c.status === 'submitted' || c.status === 'approved'))
    .reduce((acc, c) => acc + (c.status === 'approved' && c.approvedCents !== null ? c.approvedCents : c.claimedCents), 0);
  return Math.max(sourceTotalQuotaCents - used, 0);
}

/**
 * Void an unpaid submitted claim and release its quota reservation (M17).
 */
export function voidUnpaidClaim(
  claims: ClaimRecord[],
  events: ReimbursementEvent[],
  claimId: string
): { ok: boolean; claims: ClaimRecord[]; error?: string } {
  const target = claims.find((c) => c.claimId === claimId);
  if (!target) return { ok: false, claims, error: 'Claim not found.' };

  const hasMoney = events.some((e) => e.claimId === claimId);
  if (hasMoney) {
    return { ok: false, claims, error: 'Cannot void a claim that already has payment or refund events.' };
  }

  return {
    ok: true,
    claims: claims.map((c) => (c.claimId === claimId ? { ...c, status: 'voided', revision: c.revision + 1 } : c)),
  };
}
