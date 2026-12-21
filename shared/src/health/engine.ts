import { DEFAULT_HEALTH_THRESHOLDS, TERMINAL_LIFECYCLE_STATES } from '../constants.js';
import { addMonths, diffDays, formatCalendarDate, getTodayInTimezone } from '../dates.js';
import type {
  AssetRecord,
  CoverageRecord,
  DocumentRecord,
  HealthSnapshot,
  MaintenancePlanRecord,
} from '../schemas/index.js';

export interface HealthEvaluationInput {
  asset: Pick<
    AssetRecord,
    | 'lifecycleState'
    | 'verified'
    | 'ocrStatus'
    | 'primaryDocumentId'
    | 'noWarrantyExpected'
    | 'noDocumentExpected'
  >;
  coverages: CoverageRecord[];
  maintenancePlans: MaintenancePlanRecord[];
  primaryDocument: DocumentRecord | null;
  thresholds?: {
    warrantyExpiringDays: number;
    returnWindowAlertDays: number;
    serviceDueSoonDays: number;
  };
  today?: string;
  timeZone?: string;
  mode?: 'local' | 'cloud';
}

export interface HealthEvaluationResult extends HealthSnapshot {
  warrantySummary: string;
  serviceSummary: string | null;
  returnWindowClosingDays: number | null;
}

export function evaluateAssetHealth(input: HealthEvaluationInput): HealthEvaluationResult {
  const thresholds = input.thresholds ?? DEFAULT_HEALTH_THRESHOLDS;
  const today = input.today ?? getTodayInTimezone(input.timeZone ?? 'Asia/Kolkata');
  const mode = input.mode ?? 'local';
  const nowIso = new Date().toISOString();

  // Terminal assets (sold, disposed, returned, replaced, transferred) are archived
  if (TERMINAL_LIFECYCLE_STATES.has(input.asset.lifecycleState)) {
    return {
      warranty: input.asset.noWarrantyExpected ? 'not-applicable' : 'unknown',
      service: 'not-applicable',
      integrity: input.primaryDocument ? input.primaryDocument.integrity.status : 'not-applicable',
      attention: 'grey',
      primaryReasonCode: 'ARCHIVED_STATE',
      primaryReason: `Asset marked ${input.asset.lifecycleState}`,
      computedForDate: today,
      computedAt: nowIso,
      warrantySummary: 'Archived record',
      serviceSummary: null,
      returnWindowClosingDays: null,
    };
  }

  // 1. Evaluate Warranty Coverage
  const warrantyCoverages = input.coverages.filter(
    (c) =>
      !c.deletedAt &&
      c.status !== 'cancelled' &&
      c.kind !== 'return-window' &&
      Boolean(c.endDate)
  );

  let warranty: HealthSnapshot['warranty'] = 'unknown';
  let warrantySummary = 'Warranty not set';
  let warrantyDaysRemaining: number | null = null;

  if (warrantyCoverages.length > 0) {
    // Pick the coverage with the furthest endDate
    const sorted = [...warrantyCoverages].sort((a, b) =>
      (b.endDate ?? '').localeCompare(a.endDate ?? '')
    );
    const best = sorted[0];
    const endDate = best.endDate!;
    const daysLeft = diffDays(today, endDate);
    warrantyDaysRemaining = daysLeft;

    if (daysLeft < 0) {
      warranty = 'expired';
      warrantySummary = `Warranty ended ${formatCalendarDate(endDate)}`;
    } else if (daysLeft <= thresholds.warrantyExpiringDays) {
      warranty = 'expiring-soon';
      warrantySummary =
        daysLeft === 0 ? 'Warranty expires today' : `Warranty ends in ${daysLeft}d`;
    } else {
      warranty = 'active';
      warrantySummary =
        daysLeft > 60
          ? `Warranty until ${formatCalendarDate(endDate)}`
          : `Warranty: ${daysLeft} days left`;
    }
  } else if (input.asset.noWarrantyExpected) {
    warranty = 'not-applicable';
    warrantySummary = 'No warranty applies';
  }

  // 2. Evaluate Return Window Sub-Check
  const activeReturns = input.coverages.filter(
    (c) => !c.deletedAt && c.status === 'active' && c.kind === 'return-window' && Boolean(c.endDate)
  );
  let returnWindowClosingDays: number | null = null;
  for (const rw of activeReturns) {
    const daysLeft = diffDays(today, rw.endDate!);
    if (daysLeft >= 0 && daysLeft <= thresholds.returnWindowAlertDays) {
      if (returnWindowClosingDays === null || daysLeft < returnWindowClosingDays) {
        returnWindowClosingDays = daysLeft;
      }
    }
  }

  // 3. Evaluate Maintenance / Service Plans
  const activePlans = input.maintenancePlans.filter((p) => !p.deletedAt && p.active);
  let service: HealthSnapshot['service'] = 'not-applicable';
  let serviceSummary: string | null = null;
  let nearestServiceDiff: number | null = null;

  if (activePlans.length > 0) {
    const sortedPlans = [...activePlans].sort((a, b) =>
      a.nextDueDate.localeCompare(b.nextDueDate)
    );
    const nextPlan = sortedPlans[0];
    const diff = diffDays(today, nextPlan.nextDueDate);
    nearestServiceDiff = diff;
    if (diff < 0) {
      service = 'overdue';
      serviceSummary = `Service overdue by ${Math.abs(diff)}d`;
    } else if (diff <= thresholds.serviceDueSoonDays) {
      service = 'due-soon';
      serviceSummary = diff === 0 ? 'Service due today' : `Service due in ${diff}d`;
    } else {
      service = 'ok';
      serviceSummary = `Next service ${formatCalendarDate(nextPlan.nextDueDate)}`;
    }
  }

  // 4. Evaluate Document Integrity
  let integrity: HealthSnapshot['integrity'] = 'no-document';
  if (input.primaryDocument && !input.primaryDocument.deletedAt) {
    integrity = input.primaryDocument.integrity.status;
  } else if (input.asset.primaryDocumentId && !input.primaryDocument) {
    integrity = 'file-missing';
  } else if (input.asset.noDocumentExpected) {
    integrity = 'not-applicable';
  }

  // 5. Overall Attention Resolver (Priority Rules — expired warranty NEVER triggers red!)
  let attention: HealthSnapshot['attention'] = 'green';
  let primaryReasonCode = 'HEALTHY';
  let primaryReason =
    warranty === 'expired' ? `All records healthy · ${warrantySummary}` : 'All records healthy';

  if (integrity === 'mismatch' || integrity === 'file-missing') {
    attention = 'red';
    primaryReasonCode = integrity === 'mismatch' ? 'INTEGRITY_MISMATCH' : 'INTEGRITY_FILE_MISSING';
    primaryReason =
      integrity === 'mismatch'
        ? 'Invoice bytes differ from recorded hash'
        : 'Original invoice file missing';
  } else if (service === 'overdue') {
    attention = 'red';
    primaryReasonCode = 'SERVICE_OVERDUE';
    primaryReason = `Maintenance overdue by ${Math.abs(nearestServiceDiff ?? 0)} days`;
  } else if (returnWindowClosingDays !== null) {
    attention = 'red';
    primaryReasonCode = 'RETURN_WINDOW_CLOSING';
    primaryReason =
      returnWindowClosingDays === 0
        ? 'Return window closes today'
        : `Return window closes in ${returnWindowClosingDays} days`;
  } else if (!input.asset.verified || input.asset.ocrStatus === 'pending') {
    attention = 'grey';
    primaryReasonCode = 'AWAITING_VERIFICATION';
    primaryReason = 'Details awaiting user confirmation';
  } else if (warranty === 'unknown' || integrity === 'no-document') {
    attention = 'grey';
    primaryReasonCode = warranty === 'unknown' && integrity === 'no-document'
      ? 'INCOMPLETE_RECORDS'
      : warranty === 'unknown'
        ? 'WARRANTY_UNKNOWN'
        : 'DOCUMENT_MISSING';
    primaryReason =
      warranty === 'unknown' && integrity === 'no-document'
        ? 'Add warranty dates or invoice proof'
        : warranty === 'unknown'
          ? 'Warranty coverage unknown'
          : 'Original invoice not attached';
  } else if (mode === 'cloud' && integrity === 'unchecked') {
    attention = 'yellow';
    primaryReasonCode = 'INTEGRITY_UNCHECKED_CLOUD';
    primaryReason = 'Document integrity pending verification';
  } else if (warranty === 'expiring-soon') {
    attention = 'yellow';
    primaryReasonCode = 'WARRANTY_EXPIRING';
    primaryReason =
      warrantyDaysRemaining === 0
        ? 'Warranty expires today'
        : `Warranty ends in ${warrantyDaysRemaining} days`;
  } else if (service === 'due-soon') {
    attention = 'yellow';
    primaryReasonCode = 'SERVICE_DUE_SOON';
    primaryReason =
      nearestServiceDiff === 0
        ? 'Maintenance due today'
        : `Maintenance due in ${nearestServiceDiff} days`;
  }

  return {
    warranty,
    service,
    integrity,
    attention,
    primaryReasonCode,
    primaryReason,
    computedForDate: today,
    computedAt: nowIso,
    warrantySummary,
    serviceSummary,
    returnWindowClosingDays,
  };
}

export function computeWarrantyEndDate(startDate: string, months: number): string {
  return months > 0 ? addMonths(startDate, months) : startDate;
}
