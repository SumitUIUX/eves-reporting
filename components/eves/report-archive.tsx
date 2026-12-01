"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Download,
  Mail,
  MoreHorizontal,
} from "lucide-react";
import { toast } from "sonner";

import { ReportEmailDialog } from "./report-email-dialog";
import { Choice } from "./shared";
import { useTenant } from "./tenant-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  ARCHIVE_CHANGE_EVENT,
  ARCHIVE_STORAGE_KEY,
  archiveOwnerId,
  listArchiveRecords,
  type ArchiveRecord,
  type ArchiveSource,
  type ArchiveStatus,
} from "@/lib/eves/report-archive";
import { csvText, downloadBlob, downloadCsv } from "@/lib/eves/export";
import { createZip, downloadExcel } from "@/lib/eves/xlsx";
import type { ReportDataset } from "@/lib/eves/types";

const PAGE_SIZE = 10;
const statusOptions: Array<"All statuses" | ArchiveStatus> = [
  "All statuses",
  "In Progress",
  "Completed",
  "Email Failed – Saved to Archive",
  "Failed",
];

function archiveDataset(record: ArchiveRecord, report: string): ReportDataset {
  return {
    headers: ["Field", "Value"],
    rows: [
      ["Report", report],
      ["Agency", record.agency],
      ["Generated on", record.generatedOn],
      ["Reporting period", record.period.label],
      ["From", record.period.from],
      ["To", record.period.to],
      [
        "Award IDs",
        record.source === "Master Report"
          ? "—"
          : record.fundingIds.join(", ") || "All",
      ],
      ["Delivery", record.delivery],
    ],
  };
}

function filePart(value: string) {
  return value
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function reportingDays(record: ArchiveRecord) {
  const from = Date.parse(`${record.period.from}T00:00:00Z`);
  const to = Date.parse(`${record.period.to}T00:00:00Z`);
  return Number.isFinite(from) && Number.isFinite(to)
    ? Math.max(1, Math.round((to - from) / 86_400_000) + 1)
    : 0;
}

function attachmentName(record: ArchiveRecord) {
  if (record.reports.length === 1) {
    return `${filePart(record.agency)}-${filePart(record.period.label)}-${filePart(record.reports[0])}.${record.exportType}`;
  }
  return `${filePart(record.agency)}-${filePart(record.period.label)}-Reports.zip`;
}

function downloadRecord(record: ArchiveRecord) {
  if (record.reports.length === 1) {
    const name = `${filePart(record.agency)}-${filePart(record.period.label)}-${filePart(record.reports[0])}`;
    const data = archiveDataset(record, record.reports[0]);
    if (record.exportType === "xlsx")
      downloadExcel([{ name: record.reports[0], data }], name);
    else downloadCsv(data, name);
  } else {
    const files = Object.fromEntries(
      record.reports.map((report) => [
        `${filePart(report)}.csv`,
        csvText(archiveDataset(record, report)),
      ]),
    );
    const bytes = createZip(files);
    downloadBlob(
      new Blob([bytes.buffer as ArrayBuffer], { type: "application/zip" }),
      `${filePart(record.agency)}-${filePart(record.period.label)}-reports.zip`,
    );
  }
  toast.success("Archived report downloaded");
}

function statusClass(status: ArchiveStatus) {
  if (status === "Completed")
    return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (status === "In Progress")
    return "border-blue-200 bg-blue-50 text-blue-700";
  if (status === "Email Failed – Saved to Archive")
    return "border-amber-200 bg-amber-50 py-1 text-center leading-tight whitespace-normal text-amber-800";
  return "border-red-200 bg-red-50 text-red-700";
}

function StatusBadge({ record }: { record: ArchiveRecord }) {
  const badge = (
    <Badge variant="outline" className={statusClass(record.status)}>
      {record.status === "Email Failed – Saved to Archive" ? (
        <span>
          Email Failed –
          <br />
          Saved to Archive
        </span>
      ) : (
        record.status
      )}
    </Badge>
  );
  if (!record.failureReason) return badge;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" className="text-left">
          {badge}
        </button>
      </TooltipTrigger>
      <TooltipContent className="max-w-72">
        {record.failureReason}
      </TooltipContent>
    </Tooltip>
  );
}

function ArchiveView({
  ownerId,
  masterOnly,
}: {
  ownerId: string;
  masterOnly: boolean;
}) {
  const [records, setRecords] = useState<ArchiveRecord[]>([]);
  const [source, setSource] = useState<"All sources" | ArchiveSource>(
    "All sources",
  );
  const [agency, setAgency] = useState("All agencies");
  const [status, setStatus] = useState<(typeof statusOptions)[number]>(
    "All statuses",
  );
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [emailRecord, setEmailRecord] = useState<ArchiveRecord | null>(null);

  useEffect(() => {
    const reload = () => setRecords(listArchiveRecords(ownerId));
    const storage = (event: StorageEvent) => {
      if (event.key === ARCHIVE_STORAGE_KEY) reload();
    };
    reload();
    window.addEventListener(ARCHIVE_CHANGE_EVENT, reload);
    window.addEventListener("storage", storage);
    return () => {
      window.removeEventListener(ARCHIVE_CHANGE_EVENT, reload);
      window.removeEventListener("storage", storage);
    };
  }, [ownerId]);

  const scopedRecords = useMemo(
    () =>
      masterOnly
        ? records.filter((record) => record.source === "Master Report")
        : records,
    [masterOnly, records],
  );
  const agencies = useMemo(
    () => [
      "All agencies",
      ...[...new Set(scopedRecords.map((record) => record.agency))].sort(),
    ],
    [scopedRecords],
  );
  const filtered = useMemo(
    () =>
      scopedRecords.filter((record) => {
        const generatedDate = record.generatedOn.slice(0, 10);
        return (
          (source === "All sources" || record.source === source) &&
          (agency === "All agencies" || record.agency === agency) &&
          (status === "All statuses" || record.status === status) &&
          (!from || generatedDate >= from) &&
          (!to || generatedDate <= to)
        );
      }),
    [scopedRecords, source, agency, status, from, to],
  );
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const visible = filtered.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );

  function resetPage(action: () => void) {
    action();
    setPage(1);
  }

  return (
    <>
      <Card className="h-[calc(100dvh-12rem)] min-h-[32rem] gap-0 overflow-hidden py-0 shadow-none">
        <CardContent className="flex h-full min-h-0 flex-col p-0">
          <div className="grid shrink-0 gap-4 border-b p-5 sm:grid-cols-2 lg:grid-cols-5 sm:p-6">
            <div className="grid gap-2">
              <label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Source
              </label>
              <Choice
                label="Source"
                value={source}
                options={["All sources", "Regulatory", "Master Report"]}
                onChange={(value) =>
                  resetPage(() =>
                    setSource(value as "All sources" | ArchiveSource),
                  )
                }
              />
            </div>
            <div className="grid gap-2">
              <label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Agency
              </label>
              <Choice
                label="Agency"
                value={agency}
                options={agencies}
                onChange={(value) => resetPage(() => setAgency(value))}
              />
            </div>
            <div className="grid gap-2">
              <label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Status
              </label>
              <Choice
                label="Status"
                value={status}
                options={[...statusOptions]}
                onChange={(value) =>
                  resetPage(() =>
                    setStatus(value as (typeof statusOptions)[number]),
                  )
                }
              />
            </div>
            <div className="grid gap-2">
              <label
                htmlFor="archive-generated-from"
                className="text-xs font-medium uppercase tracking-wide text-muted-foreground"
              >
                Generated from
              </label>
              <Input
                id="archive-generated-from"
                type="date"
                value={from}
                onChange={(event) =>
                  resetPage(() => setFrom(event.target.value))
                }
              />
            </div>
            <div className="grid gap-2">
              <label
                htmlFor="archive-generated-to"
                className="text-xs font-medium uppercase tracking-wide text-muted-foreground"
              >
                Generated to
              </label>
              <Input
                id="archive-generated-to"
                type="date"
                value={to}
                min={from || undefined}
                onChange={(event) =>
                  resetPage(() => setTo(event.target.value))
                }
              />
            </div>
          </div>

          {visible.length ? (
            <>
              <div className="min-h-0 flex-1 overflow-auto [&_[data-slot=table-container]]:overflow-visible">
                <Table className="min-w-[1180px]">
                  <TableHeader className="sticky top-0 z-10 bg-background shadow-[0_1px_0_var(--border)]">
                    <TableRow>
                      <TableHead>Sr.</TableHead>
                      <TableHead>Generated On</TableHead>
                      <TableHead>Source</TableHead>
                      <TableHead>Agency</TableHead>
                      <TableHead>Reports</TableHead>
                      <TableHead>Award IDs</TableHead>
                      <TableHead>Reporting Period</TableHead>
                      <TableHead>Delivery</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visible.map((record, index) => {
                      const actionable =
                        record.status === "Completed" ||
                        record.status ===
                          "Email Failed – Saved to Archive";
                      return (
                        <TableRow key={record.id}>
                          <TableCell className="tabular-nums text-muted-foreground">
                            {(currentPage - 1) * PAGE_SIZE + index + 1}
                          </TableCell>
                        <TableCell className="tabular-nums">
                          {new Intl.DateTimeFormat("en-US", {
                            dateStyle: "medium",
                            timeStyle: "short",
                          }).format(new Date(record.generatedOn))}
                        </TableCell>
                        <TableCell>{record.source}</TableCell>
                        <TableCell>{record.agency}</TableCell>
                        <TableCell className="max-w-60 whitespace-normal">
                          {record.reports.join(", ")}
                        </TableCell>
                        <TableCell className="max-w-48 whitespace-normal">
                          {record.source === "Master Report"
                            ? "—"
                            : record.fundingIds.join(", ") || "—"}
                        </TableCell>
                        <TableCell>
                          {record.source !== "Master Report" && (
                            <p>{record.period.label}</p>
                          )}
                          <p
                            className={
                              record.source === "Master Report"
                                ? "tabular-nums"
                                : "text-xs text-muted-foreground"
                            }
                          >
                            {record.period.from} – {record.period.to}
                          </p>
                        </TableCell>
                        <TableCell>{record.delivery}</TableCell>
                        <TableCell>
                          <StatusBadge record={record} />
                        </TableCell>
                        <TableCell>
                          {actionable ? (
                            <div className="flex justify-end">
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    aria-label={`Actions for ${record.reports.join(", ")}`}
                                  >
                                    <MoreHorizontal className="size-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem
                                    onSelect={() => downloadRecord(record)}
                                  >
                                    <Download className="size-4" />
                                    Download
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onSelect={() => setEmailRecord(record)}
                                  >
                                    <Mail className="size-4" />
                                    Email
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>
                          ) : (
                            <span className="block text-right text-muted-foreground">
                              -
                            </span>
                          )}
                        </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t px-5 py-4 text-xs text-muted-foreground">
                <span>
                  Showing{" "}
                  {Math.min((currentPage - 1) * PAGE_SIZE + 1, filtered.length)}–
                  {Math.min(currentPage * PAGE_SIZE, filtered.length)} of{" "}
                  {filtered.length} reports
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label="Previous archive page"
                    disabled={currentPage <= 1}
                    onClick={() => setPage(currentPage - 1)}
                  >
                    <ChevronLeft className="size-4" />
                  </Button>
                  <span className="min-w-12 text-center">
                    {currentPage} / {pages}
                  </span>
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label="Next archive page"
                    disabled={currentPage >= pages}
                    onClick={() => setPage(currentPage + 1)}
                  >
                    <ChevronRight className="size-4" />
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <Empty className="min-h-0 flex-1 border-0 py-16" role="status">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Archive />
                </EmptyMedia>
                <EmptyTitle className="max-w-md text-base font-normal">
                  No archived reports yet. Reports you save to the Archive appear
                  here.
                </EmptyTitle>
              </EmptyHeader>
            </Empty>
          )}
        </CardContent>
      </Card>

      {emailRecord && (
        <ReportEmailDialog
          onClose={() => setEmailRecord(null)}
          onSubmit={({ recipients }) =>
            toast.success(
              `Archived report emailed to ${recipients.length} ${
                recipients.length === 1 ? "recipient" : "recipients"
              }`,
            )
          }
          agency={emailRecord.agency}
          format={emailRecord.exportType}
          periodLabel={emailRecord.period.label}
          days={reportingDays(emailRecord)}
          reports={emailRecord.reports}
          attachmentName={attachmentName(emailRecord)}
          defaultSubject={
            emailRecord.source === "Master Report"
              ? `${filePart(emailRecord.reports[0])}-${filePart(emailRecord.period.label)}-Master-Report`
              : `${filePart(emailRecord.agency)}-${filePart(emailRecord.period.label)}-Regulatory-Report`
          }
          archiveMode
          allowArchive={false}
        />
      )}
    </>
  );
}

export function ReportArchive() {
  const { tenantView, active } = useTenant();
  const ownerId = archiveOwnerId(tenantView, active.id);
  return (
    <ArchiveView
      key={ownerId}
      ownerId={ownerId}
      masterOnly={tenantView}
    />
  );
}
