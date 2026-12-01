export const ARCHIVE_STORAGE_KEY = "eves-report-archive-v1";
export const ARCHIVE_CHANGE_EVENT = "eves-report-archive-change";

export type ArchiveStatus =
  | "In Progress"
  | "Completed"
  | "Email Failed – Saved to Archive"
  | "Failed";

export type ArchiveDelivery = "Download" | "Email" | "Archive only";
export type ArchiveSource = "Regulatory" | "Master Report";

export interface ArchiveRecord {
  id: string;
  ownerId: string;
  generatedOn: string;
  source: ArchiveSource;
  agency: string;
  reports: string[];
  fundingIds: string[];
  period: {
    label: string;
    from: string;
    to: string;
  };
  exportType: "csv" | "xlsx";
  delivery: ArchiveDelivery;
  recipients: string[];
  status: ArchiveStatus;
  failureReason: string;
}

export type NewArchiveRecord = Omit<
  ArchiveRecord,
  "id" | "generatedOn" | "status" | "failureReason"
>;

function readAll(): ArchiveRecord[] {
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(ARCHIVE_STORAGE_KEY) ?? "[]",
    );
    return Array.isArray(parsed)
      ? (parsed as ArchiveRecord[]).map((record) => ({
          ...record,
          source:
            record.source ??
            (record.agency === "—" ? "Master Report" : "Regulatory"),
        }))
      : [];
  } catch {
    return [];
  }
}

function writeAll(records: ArchiveRecord[]) {
  try {
    localStorage.setItem(ARCHIVE_STORAGE_KEY, JSON.stringify(records));
    window.dispatchEvent(new Event(ARCHIVE_CHANGE_EVENT));
    return true;
  } catch {
    return false;
  }
}

function isoDaysAgo(days: number, hour = 10) {
  const value = new Date();
  value.setDate(value.getDate() - days);
  value.setHours(hour, 0, 0, 0);
  return value.toISOString();
}

function seededRecords(ownerId: string): ArchiveRecord[] {
  const base = {
    ownerId,
    source: "Regulatory" as const,
    fundingIds: ["CEC-FND-110"],
    exportType: "csv" as const,
    recipients: ["reports@eves.example"],
    failureReason: "",
  };
  return [
    {
      ...base,
      id: `${ownerId}-sample-completed-1`,
      generatedOn: isoDaysAgo(1, 14),
      agency: "CEC",
      reports: ["Utilization Session"],
      period: {
        label: "Q3 - 2026",
        from: "2026-07-01",
        to: "2026-09-30",
      },
      delivery: "Download",
      status: "Completed",
    },
    {
      ...base,
      id: `${ownerId}-sample-progress`,
      generatedOn: isoDaysAgo(0, 9),
      agency: "CIC",
      reports: ["Utilization Session", "Utilization Interval"],
      fundingIds: ["CIC-FND-204"],
      period: {
        label: "September 2026",
        from: "2026-09-01",
        to: "2026-09-30",
      },
      delivery: "Archive only",
      recipients: [],
      status: "In Progress",
    },
    {
      ...base,
      id: `${ownerId}-sample-email-failed`,
      generatedOn: isoDaysAgo(3, 16),
      agency: "CEC",
      reports: [
        "Utilization Session",
        "Utilization Interval",
        "Reliability Uptime",
        "Reliability Downtime",
      ],
      period: {
        label: "Q2 - 2026",
        from: "2026-04-01",
        to: "2026-06-30",
      },
      delivery: "Email",
      recipients: ["ops@example.com", "finance@example.com"],
      status: "Email Failed – Saved to Archive",
      failureReason: "Attachment exceeds email size limit",
    },
    {
      ...base,
      id: `${ownerId}-sample-failed`,
      generatedOn: isoDaysAgo(7, 11),
      agency: "Cal-EvIP",
      reports: ["Downtime Events"],
      fundingIds: [],
      period: {
        label: "August 2026",
        from: "2026-08-01",
        to: "2026-08-31",
      },
      delivery: "Archive only",
      recipients: [],
      status: "Failed",
      failureReason: "Master Report data unavailable for selected period",
    },
    {
      ...base,
      id: `${ownerId}-sample-completed-2`,
      generatedOn: isoDaysAgo(12, 13),
      agency: "CIC",
      reports: ["Utilization Inventory"],
      fundingIds: ["CIC-FND-204"],
      period: {
        label: "July 2026",
        from: "2026-07-01",
        to: "2026-07-31",
      },
      delivery: "Email",
      status: "Completed",
    },
    {
      ...base,
      id: `${ownerId}-sample-master-completed`,
      generatedOn: isoDaysAgo(2, 12),
      source: "Master Report",
      agency: "—",
      reports: ["Charging Sessions"],
      fundingIds: [],
      period: {
        label: "2026-11-01 – 2026-11-30",
        from: "2026-11-01",
        to: "2026-11-30",
      },
      exportType: "xlsx",
      delivery: "Download",
      recipients: [],
      status: "Completed",
    },
    {
      ...base,
      id: `${ownerId}-sample-master-email-failed`,
      generatedOn: isoDaysAgo(4, 15),
      source: "Master Report",
      agency: "—",
      reports: ["Interval Load Profile"],
      fundingIds: [],
      period: {
        label: "2026-10-01 – 2026-11-15",
        from: "2026-10-01",
        to: "2026-11-15",
      },
      exportType: "xlsx",
      delivery: "Email",
      recipients: ["operations@example.com"],
      status: "Email Failed – Saved to Archive",
      failureReason: "Attachment exceeds email size limit",
    },
  ];
}

export function archiveOwnerId(tenantView: boolean, tenantId: string) {
  return tenantView && tenantId ? `tenant:${tenantId}` : "super-admin";
}

export function listArchiveRecords(ownerId: string) {
  let records = readAll();
  const ids = new Set(records.map((record) => record.id));
  const missingSeeds = seededRecords(ownerId).filter(
    (record) => !ids.has(record.id),
  );
  if (missingSeeds.length) {
    records = [...records, ...missingSeeds];
    writeAll(records);
  }
  return records
    .filter((record) => record.ownerId === ownerId)
    .sort(
      (left, right) =>
        new Date(right.generatedOn).valueOf() -
        new Date(left.generatedOn).valueOf(),
    );
}

export function updateArchiveStatus(
  id: string,
  status: ArchiveStatus,
  failureReason = "",
) {
  const records = readAll();
  writeAll(
    records.map((record) =>
      record.id === id ? { ...record, status, failureReason } : record,
    ),
  );
}

export function createArchiveRecord(
  input: NewArchiveRecord,
  status: ArchiveStatus = "In Progress",
  failureReason = "",
) {
  const record: ArchiveRecord = {
    ...input,
    id: crypto.randomUUID(),
    generatedOn: new Date().toISOString(),
    status,
    failureReason,
  };
  const saved = writeAll([...readAll(), record]);
  if (saved && status === "In Progress") {
    window.setTimeout(
      () => updateArchiveStatus(record.id, "Completed"),
      3_000,
    );
  }
  return { record, saved };
}
