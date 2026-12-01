"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowDownUp,
  Download,
  Gauge,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@/components/ui/toggle-group";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import datasets from "@/data/reference-reports.json";
import { useDataSource } from "@/lib/eves/data-source";
import {
  archiveOwnerId,
  createArchiveRecord,
  type ArchiveDelivery,
  type NewArchiveRecord,
} from "@/lib/eves/report-archive";
import { num } from "@/lib/eves/report-config";
import { referenceSites, referenceTags } from "@/lib/eves/seed";
import type { ProjectTag, ReportDataset } from "@/lib/eves/types";
import { useTags } from "@/lib/eves/use-tags";
import { downloadExcel } from "@/lib/eves/xlsx";
import { ColumnVisibilityControl } from "./column-visibility-control";
import { ReportEmailDialog } from "./report-email-dialog";
import {
  DataEmpty,
  Metric,
  PageActions,
  SearchInput,
  TablePagination,
} from "./shared";
import { useTenant } from "./tenant-context";
import {
  defaultUptimeReliabilityFilters,
  UptimeReliabilityFilterPanel,
  yesterdayKey,
  type UptimeReliabilityFilters,
} from "./uptime-reliability-filters";
import styles from "./report-page.module.css";

type View = "summary" | "events";
const summarySource = datasets.uptime as ReportDataset;
const eventSource = datasets.events as ReportDataset;
const summaryIndex = Object.fromEntries(
  summarySource.headers.map((header, index) => [header, index]),
) as Record<string, number>;
const eventIndex = Object.fromEntries(
  eventSource.headers.map((header, index) => [header, index]),
) as Record<string, number>;
const DATE = summaryIndex["Date"];
const S_SITE = summaryIndex["Site Name"];
const S_SITE_ID = summaryIndex["Site ID"];
const S_CHARGER = summaryIndex["Charger ID"];
const S_CONNECTOR = summaryIndex["Connector ID"];
const S_TOTAL = summaryIndex["Total Time"];
const S_UPTIME = summaryIndex["Uptime Duration"];
const S_UPTIME_PERCENT = summaryIndex["Uptime %"];
const S_PROJECT_TAG = summaryIndex["Project Tag"];
const FIRST_FAULT = summaryIndex["connector_lock_failure"];
const summaryColumns = summarySource.headers
  .map((_, column) => column)
  .filter((column) => column !== S_PROJECT_TAG);
const E_SITE = eventIndex["Site Name"];
const E_SITE_ID = eventIndex["Site ID"];
const E_CHARGER = eventIndex["Charger ID"];
const E_CONNECTOR = eventIndex["Connector ID"];
const E_TYPE = eventIndex["Type"];
const E_REASON = eventIndex["Downtime Reason"];
const E_OCCURRED = eventIndex["Issue Occurred Datetime"];
const E_RESOLVED = eventIndex["Resolved Datetime"];
const E_DURATION = eventIndex["Issue Duration"];
const E_ISSUE_STATUS = eventIndex["Issue Status"];
const E_ERROR = eventIndex["Error Code"];
const eventColumns = eventSource.headers.map((_, column) => column);

function tenantIdForSite(siteName: string) {
  return referenceSites.find((site) => site.name === siteName)?.tenantId ?? "";
}

function dateKey(value: Date) {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}

function rebaseDate(value: string, sourceEnd: number, targetEnd: Date) {
  const source = new Date(value);
  const offset = Math.round(
    (Date.UTC(
      source.getUTCFullYear(),
      source.getUTCMonth(),
      source.getUTCDate(),
    ) -
      sourceEnd) /
      86_400_000,
  );
  return new Date(
    targetEnd.getFullYear(),
    targetEnd.getMonth(),
    targetEnd.getDate() + offset,
    source.getUTCHours(),
    source.getUTCMinutes(),
    source.getUTCSeconds(),
  );
}

function sampleData() {
  const targetEnd = new Date(`${yesterdayKey()}T00:00:00`);
  const sourceEnd = Date.parse("2026-09-07T00:00:00Z");
  const summaries = summarySource.rows.map((sourceRow) => {
    const row = sourceRow.map((value) => String(value ?? "–"));
    row[DATE] = dateKey(
      rebaseDate(`${row[DATE]}T00:00:00Z`, sourceEnd, targetEnd),
    );
    return row;
  });
  const events = eventSource.rows.map((sourceRow) => {
    const row = sourceRow.map((value) => String(value ?? "–"));
    const occurred = rebaseDate(row[E_OCCURRED], sourceEnd, targetEnd);
    row[E_OCCURRED] = occurred.toISOString().replace(".000Z", "Z");
    if (row[E_RESOLVED] !== "–") {
      const resolved = rebaseDate(row[E_RESOLVED], sourceEnd, targetEnd);
      row[E_RESOLVED] = resolved.toISOString().replace(".000Z", "Z");
      row[E_DURATION] = String(
        Math.max(0, (resolved.valueOf() - occurred.valueOf()) / 1000),
      );
    }
    return row;
  });
  return { summaries, events };
}

function durationSeconds(value: string) {
  if (!value || value === "–" || value === "-") return 0;
  if (/^\d+$/.test(value)) return Number(value);
  const parts = value.split(":").map(Number);
  return parts.length === 3
    ? parts[0] * 3600 + parts[1] * 60 + parts[2]
    : 0;
}

function hms(seconds: number) {
  const safe = Math.max(0, Math.round(seconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const remainder = safe % 60;
  return [hours, minutes, remainder]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

function displayDate(value: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
  }).format(new Date(`${value}T00:00:00`));
}

function displayDateTime(value: string) {
  if (value === "–" || value === "-") return "–";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function titleReason(value: string) {
  return value
    .split("_")
    .map((part) => part[0]?.toUpperCase() + part.slice(1))
    .join(" ");
}

function rangeDays(from: string, to: string) {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  return Number.isFinite(start) && Number.isFinite(end)
    ? Math.max(1, Math.round((end - start) / 86_400_000) + 1)
    : 0;
}

function chargerSlots(rows: string[][]) {
  const result = new Map<string, string[]>();
  for (const row of rows) {
    const chargers = result.get(row[S_SITE]) ?? [];
    if (!chargers.includes(row[S_CHARGER])) chargers.push(row[S_CHARGER]);
    result.set(row[S_SITE], chargers);
  }
  return result;
}

function rowMatchesTag(
  row: string[],
  siteColumn: number,
  chargerColumn: number,
  tag: ProjectTag,
  slots: Map<string, string[]>,
) {
  const charger =
    slots.get(row[siteColumn])?.indexOf(row[chargerColumn]) ?? -1;
  return (
    charger >= 0 &&
    tag.mappings[row[siteColumn]]?.includes(String(charger + 1))
  );
}

function TypeBadge({ type }: { type: string }) {
  return (
    <Badge
      variant="outline"
      className={
        type === "Included"
          ? "border-blue-200 bg-blue-50 text-blue-700"
          : "border-slate-200 bg-slate-50 text-slate-700"
      }
    >
      {type}
    </Badge>
  );
}

function IssueBadge({ status }: { status: string }) {
  return (
    <Badge
      variant="outline"
      className={
        status === "Resolved"
          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
          : "border-amber-200 bg-amber-50 text-amber-800"
      }
    >
      {status}
    </Badge>
  );
}

export function UptimeReliabilityReport() {
  const { tenantView } = useTenant();
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setMounted(true), 0);
    return () => window.clearTimeout(timer);
  }, []);
  if (!mounted) return null;
  return <UptimeReliabilityView key={tenantView ? "tenant" : "admin"} />;
}

function UptimeReliabilityView() {
  const { source: dataSource } = useDataSource();
  const { tenantView, active, tenants } = useTenant();
  const tagState = useTags();
  const tags =
    tagState.errorCode === "TAG_STORAGE_NOT_CONFIGURED"
      ? referenceTags
      : tagState.tags;
  const data = useMemo(
    () =>
      dataSource === "sample"
        ? sampleData()
        : { summaries: [] as string[][], events: [] as string[][] },
    [dataSource],
  );
  const slots = useMemo(() => chargerSlots(data.summaries), [data.summaries]);
  const [view, setView] = useState<View>("summary");
  const [applied, setApplied] = useState<UptimeReliabilityFilters>(() =>
    defaultUptimeReliabilityFilters(),
  );
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [summarySort, setSummarySort] = useState<{
    column: number;
    asc: boolean;
  } | null>(null);
  const [eventSort, setEventSort] = useState<{
    column: number;
    asc: boolean;
  } | null>(null);
  const [saveToArchive, setSaveToArchive] = useState(true);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);
  const tenantNames = useMemo(
    () => new Map(tenants.map((tenant) => [tenant.id, tenant.name])),
    [tenants],
  );
  const selectedTenantIds = useMemo(
    () =>
      applied.tenants.length
        ? tenants
            .filter((tenant) => applied.tenants.includes(tenant.name))
            .map((tenant) => tenant.id)
        : [],
    [applied.tenants, tenants],
  );
  const zones = tags.filter(
    (tag) => tag.type === "Zone" && applied.zones.includes(tag.name),
  );
  const agencies = tags.filter(
    (tag) =>
      tag.type === "Funding Agency" &&
      applied.agencies.includes(tag.agency),
  );
  const scopeMatches = (
    row: string[],
    siteColumn: number,
    chargerColumn: number,
  ) => {
    const tenantId = tenantIdForSite(row[siteColumn]);
    return (
      (!tenantView || tenantId === active.id) &&
      (tenantView ||
        !selectedTenantIds.length ||
        selectedTenantIds.includes(tenantId)) &&
      (!applied.sites.length || applied.sites.includes(row[siteColumn])) &&
      (!applied.chargers.length ||
        applied.chargers.includes(row[chargerColumn])) &&
      (!zones.length ||
        zones.some((tag) =>
          rowMatchesTag(row, siteColumn, chargerColumn, tag, slots),
        )) &&
      (!agencies.length ||
        agencies.some((tag) =>
          rowMatchesTag(row, siteColumn, chargerColumn, tag, slots),
        ))
    );
  };
  const scopedSummaries = data.summaries.filter(
    (row) =>
      row[DATE] >= applied.from &&
      row[DATE] <= applied.to &&
      scopeMatches(row, S_SITE, S_CHARGER),
  );
  const scopedEvents = data.events.filter((row) => {
    const occurred = row[E_OCCURRED].slice(0, 10);
    const resolved =
      row[E_RESOLVED] === "–" ? "9999-12-31" : row[E_RESOLVED].slice(0, 10);
    return (
      occurred <= applied.to &&
      resolved >= applied.from &&
      scopeMatches(row, E_SITE, E_CHARGER)
    );
  });
  const summaryTerm = search.trim().toLowerCase();
  const summaryRows = scopedSummaries.filter(
    (row) =>
      !summaryTerm ||
      [row[S_SITE], row[S_SITE_ID], row[S_CHARGER]]
        .join(" ")
        .toLowerCase()
        .includes(summaryTerm),
  );
  const eventRows = scopedEvents.filter(
    (row) =>
      !summaryTerm ||
      [row[E_SITE], row[E_SITE_ID], row[E_CHARGER], row[E_ERROR]]
        .join(" ")
        .toLowerCase()
        .includes(summaryTerm),
  );
  const sortedSummaries = (() => {
    const rows = [...summaryRows];
    if (!summarySort) {
      rows.sort(
        (left, right) =>
          right[DATE].localeCompare(left[DATE]) ||
          left[S_SITE].localeCompare(right[S_SITE]) ||
          left[S_CHARGER].localeCompare(right[S_CHARGER], undefined, {
            numeric: true,
          }) ||
          left[S_CONNECTOR].localeCompare(right[S_CONNECTOR], undefined, {
            numeric: true,
          }),
      );
      return rows;
    }
    const baseColumn = tenantView
      ? summaryColumns[summarySort.column]
      : summarySort.column === 0
        ? null
        : summaryColumns[summarySort.column - 1];
    rows.sort((left, right) => {
      const leftValue =
        baseColumn === null
          ? tenantNames.get(tenantIdForSite(left[S_SITE])) ?? ""
          : left[baseColumn];
      const rightValue =
        baseColumn === null
          ? tenantNames.get(tenantIdForSite(right[S_SITE])) ?? ""
          : right[baseColumn];
      const result =
        baseColumn !== null &&
        (baseColumn >= summaryIndex["Utilization %"] ||
          baseColumn === summaryIndex["Downtime Count"])
          ? num(leftValue) - num(rightValue)
          : leftValue.localeCompare(rightValue, undefined, { numeric: true });
      return result * (summarySort.asc ? 1 : -1);
    });
    return rows;
  })();
  const sortedEvents = (() => {
    const rows = [...eventRows];
    if (!eventSort) {
      rows.sort((left, right) =>
        right[E_OCCURRED].localeCompare(left[E_OCCURRED]),
      );
      return rows;
    }
    const baseColumn = tenantView
      ? eventColumns[eventSort.column]
      : eventSort.column === 0
        ? null
        : eventColumns[eventSort.column - 1];
    rows.sort((left, right) => {
      const leftValue =
        baseColumn === null
          ? tenantNames.get(tenantIdForSite(left[E_SITE])) ?? ""
          : left[baseColumn];
      const rightValue =
        baseColumn === null
          ? tenantNames.get(tenantIdForSite(right[E_SITE])) ?? ""
          : right[baseColumn];
      return (
        leftValue.localeCompare(rightValue, undefined, { numeric: true }) *
        (eventSort.asc ? 1 : -1)
      );
    });
    return rows;
  })();

  const totalTime = scopedSummaries.reduce(
    (total, row) => total + durationSeconds(row[S_TOTAL]),
    0,
  );
  const uptimeTime = scopedSummaries.reduce(
    (total, row) => total + durationSeconds(row[S_UPTIME]),
    0,
  );
  const averageUptime = totalTime ? (uptimeTime / totalTime) * 100 : 0;
  const excludedCount = scopedEvents.filter(
    (row) => row[E_TYPE] === "Excluded",
  ).length;
  const faultCounts = new Map<string, number>();
  for (const row of scopedEvents) {
    if (row[E_TYPE] === "Included")
      faultCounts.set(row[E_REASON], (faultCounts.get(row[E_REASON]) ?? 0) + 1);
  }
  const commonFault = [...faultCounts].sort((left, right) => right[1] - left[1])[0];
  const connectorPeriods = new Map<string, { total: number; uptime: number }>();
  for (const row of scopedSummaries) {
    const key = `${row[S_CHARGER]}|${row[S_CONNECTOR]}`;
    const period = connectorPeriods.get(key) ?? { total: 0, uptime: 0 };
    period.total += durationSeconds(row[S_TOTAL]);
    period.uptime += durationSeconds(row[S_UPTIME]);
    connectorPeriods.set(key, period);
  }
  const belowSla = [...connectorPeriods.values()].filter(
    (period) => period.total && (period.uptime / period.total) * 100 < 95,
  ).length;
  const metrics = [
    {
      label: "Avg. uptime",
      value: `${averageUptime.toFixed(2)}%`,
      note: "Time-weighted across connectors",
    },
    {
      label: "Downtime events",
      value: scopedEvents.length.toLocaleString(),
      note: `${excludedCount} excluded`,
    },
    {
      label: "Most common fault",
      value: commonFault ? titleReason(commonFault[0]) : "–",
      note: `${commonFault?.[1] ?? 0} occurrences`,
    },
    {
      label: "Connectors below SLA",
      value: belowSla.toLocaleString(),
      note: "Uptime below 95%",
    },
  ];
  const summaryHeaders = tenantView
    ? summaryColumns.map((column) => summarySource.headers[column])
    : ["Tenant", ...summaryColumns.map((column) => summarySource.headers[column])];
  const eventHeaders = tenantView
    ? eventColumns.map((column) => eventSource.headers[column])
    : ["Tenant", ...eventColumns.map((column) => eventSource.headers[column])];
  const summaryBaseCount = tenantView ? FIRST_FAULT : FIRST_FAULT + 1;
  const [summaryVisible, setSummaryVisible] = useState(() =>
    summaryHeaders.map((_, column) => column).slice(0, summaryBaseCount),
  );
  const [eventVisible, setEventVisible] = useState(() =>
    eventHeaders.map((_, column) => column),
  );
  const activeRows = view === "summary" ? sortedSummaries : sortedEvents;
  const current = Math.min(
    page,
    Math.max(1, Math.ceil(activeRows.length / size)),
  );
  const days = rangeDays(applied.from, applied.to);
  const requiresEmail = days > 31;
  const rangeLabel = `${applied.from} – ${applied.to}`;
  const exportName = `Uptime-Reliability-${applied.from}_${applied.to}`;
  const ownerId = archiveOwnerId(tenantView, active.id);

  function summaryDisplayRow(row: string[]) {
    const values = summaryColumns.map((column) => {
      if (column === DATE) return displayDate(row[column]);
      if (column === summaryIndex["Connection Start Datetime"])
        return displayDateTime(row[column]);
      if (
        [
          summaryIndex["Utilization %"],
          summaryIndex["Total Downtime %"],
          summaryIndex["Excluded Downtime %"],
          S_UPTIME_PERCENT,
        ].includes(column)
      )
        return `${num(row[column]).toFixed(2)}%`;
      return row[column];
    });
    if (!tenantView)
      values.unshift(
        tenantNames.get(tenantIdForSite(row[S_SITE])) ?? "Unassigned",
      );
    return values;
  }

  function eventDuration(row: string[]) {
    const end =
      row[E_RESOLVED] === "–" ? Date.now() : Date.parse(row[E_RESOLVED]);
    const seconds = Math.max(0, (end - Date.parse(row[E_OCCURRED])) / 1000);
    return `${hms(seconds)}${row[E_RESOLVED] === "–" ? " (ongoing)" : ""}`;
  }

  function eventDisplayRow(row: string[]) {
    const values = eventColumns.map((column) => {
      if (column === E_OCCURRED || column === E_RESOLVED)
        return displayDateTime(row[column]);
      if (column === E_DURATION) return eventDuration(row);
      if (column === E_REASON) return titleReason(row[column]);
      return row[column];
    });
    if (!tenantView)
      values.unshift(
        tenantNames.get(tenantIdForSite(row[E_SITE])) ?? "Unassigned",
      );
    return values;
  }

  function summarySheet(): ReportDataset {
    return {
      headers: ["Metric", "Value"],
      rows: [
        ["Reporting Range", rangeLabel],
        ...metrics.map((metric) => [metric.label, metric.value]),
      ],
    };
  }

  function archiveInput(
    delivery: ArchiveDelivery,
    recipients: string[],
  ): NewArchiveRecord {
    return {
      ownerId,
      source: "Master Report",
      agency: "—",
      reports: ["Uptime & Reliability"],
      fundingIds: [],
      period: {
        label: rangeLabel,
        from: applied.from,
        to: applied.to,
      },
      exportType: "xlsx",
      delivery,
      recipients,
    };
  }

  function download() {
    downloadExcel(
      [
        { name: "Summary", data: summarySheet() },
        {
          name: "Connector Day Summary",
          data: {
            headers: summaryHeaders,
            rows: sortedSummaries.map(summaryDisplayRow),
          },
        },
        {
          name: "Downtime Events",
          data: {
            headers: eventHeaders,
            rows: sortedEvents.map(eventDisplayRow),
          },
        },
      ],
      exportName,
    );
    if (saveToArchive) createArchiveRecord(archiveInput("Download", []));
    setConfirmOpen(false);
    toast.success(
      `Uptime & Reliability exported${saveToArchive ? " and saved to the Archive" : ""}`,
    );
  }

  const exportButton = (
    <Button
      disabled={!sortedSummaries.length && !sortedEvents.length}
      onClick={requiresEmail ? () => setEmailOpen(true) : undefined}
    >
      <Download className="size-4" />
      Export report
    </Button>
  );
  const faultVisible = summaryVisible.filter((column) => {
    const baseColumn = tenantView
      ? summaryColumns[column]
      : column === 0
        ? null
        : summaryColumns[column - 1];
    return baseColumn !== null && baseColumn >= FIRST_FAULT;
  });

  return (
    <>
      <div className={styles.header}>
        <PageActions>
          <UptimeReliabilityFilterPanel
            rows={data.summaries}
            tags={tags}
            tenants={tenants}
            tenantView={tenantView}
            activeTenantId={active.id}
            summaryView={view === "summary"}
            applied={applied}
            onApply={(filters) => {
              setApplied(filters);
              setPage(1);
            }}
          />
          <TooltipProvider>
            {!sortedSummaries.length && !sortedEvents.length ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex">{exportButton}</span>
                </TooltipTrigger>
                <TooltipContent>
                  No data available for the selected filters.
                </TooltipContent>
              </Tooltip>
            ) : requiresEmail ? (
              exportButton
            ) : (
              <Popover open={confirmOpen} onOpenChange={setConfirmOpen}>
                <PopoverTrigger asChild>{exportButton}</PopoverTrigger>
                <PopoverContent align="end" className="w-80">
                  <p className="text-sm font-medium">
                    Export Uptime & Reliability
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Export {sortedSummaries.length} summary rows and{" "}
                    {sortedEvents.length} events · {rangeLabel}
                  </p>
                  <label className="mt-4 flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={saveToArchive}
                      onCheckedChange={(checked) =>
                        setSaveToArchive(checked === true)
                      }
                    />
                    Save to Archive
                  </label>
                  <Button className="mt-4 w-full" onClick={download}>
                    <Download className="size-4" />
                    Download
                  </Button>
                </PopoverContent>
              </Popover>
            )}
          </TooltipProvider>
        </PageActions>
      </div>

      <div className="metrics report-metrics">
        {metrics.map((metric, index) => (
          <Metric
            key={metric.label}
            {...metric}
            icon={[Gauge, Activity, AlertTriangle, AlertTriangle][index]}
          />
        ))}
      </div>

      <section className="panel">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
          <ToggleGroup
            type="single"
            value={view}
            variant="outline"
            onValueChange={(value) => {
              if (!value) return;
              setView(value as View);
              setPage(1);
            }}
            aria-label="Uptime report view"
          >
            <ToggleGroupItem value="summary">
              Connector/Day Summary ({sortedSummaries.length})
            </ToggleGroupItem>
            <ToggleGroupItem value="events">
              Downtime Events ({sortedEvents.length})
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
        <div className="table-toolbar">
          <div className="toolbar-left">
            <SearchInput
              value={search}
              onChange={(value) => {
                setSearch(value);
                setPage(1);
              }}
              placeholder={
                view === "summary"
                  ? "Search connectors…"
                  : "Search events…"
              }
            />
          </div>
          <div className="toolbar-right">
            <ColumnVisibilityControl
              labels={view === "summary" ? summaryHeaders : eventHeaders}
              columns={view === "summary" ? summaryVisible : eventVisible}
              onChange={
                view === "summary" ? setSummaryVisible : setEventVisible
              }
            />
          </div>
        </div>

        {activeRows.length ? (
          view === "summary" ? (
            <Table className="eves-table report-table">
              <TableHeader>
                <TableRow>
                  {summaryVisible.map((column) => {
                    const baseColumn = tenantView
                      ? summaryColumns[column]
                      : column === 0
                        ? null
                        : summaryColumns[column - 1];
                    if (baseColumn !== null && baseColumn >= FIRST_FAULT)
                      return column === faultVisible[0] ? (
                        <TableHead
                          key="fault-group"
                          colSpan={faultVisible.length}
                          className="text-center"
                        >
                          Fault durations
                        </TableHead>
                      ) : null;
                    return (
                      <TableHead key={column} rowSpan={2}>
                        <button
                          onClick={() =>
                            setSummarySort((previous) => ({
                              column,
                              asc:
                                previous?.column === column
                                  ? !previous.asc
                                  : true,
                            }))
                          }
                        >
                          {summaryHeaders[column]}
                          <ArrowDownUp size={11} />
                        </button>
                      </TableHead>
                    );
                  })}
                </TableRow>
                {faultVisible.length > 0 && (
                  <TableRow>
                    {faultVisible.map((column) => (
                      <TableHead key={column}>
                        {titleReason(summaryHeaders[column])}
                      </TableHead>
                    ))}
                  </TableRow>
                )}
              </TableHeader>
              <TableBody>
                {sortedSummaries
                  .slice((current - 1) * size, current * size)
                  .map((row) => {
                    const values = summaryDisplayRow(row);
                    return (
                      <TableRow
                        key={`${row[DATE]}-${row[S_CHARGER]}-${row[S_CONNECTOR]}`}
                      >
                        {summaryVisible.map((column) => {
                          const baseColumn = tenantView
                            ? summaryColumns[column]
                            : column === 0
                              ? null
                              : summaryColumns[column - 1];
                          return (
                            <TableCell
                              key={column}
                              className={
                                baseColumn === S_UPTIME_PERCENT &&
                                num(row[S_UPTIME_PERCENT]) < 95
                                  ? "font-medium text-red-600"
                                  : ""
                              }
                            >
                              {values[column]}
                            </TableCell>
                          );
                        })}
                      </TableRow>
                    );
                  })}
              </TableBody>
            </Table>
          ) : (
            <Table className="eves-table report-table">
              <TableHeader>
                <TableRow>
                  {eventVisible.map((column) => (
                    <TableHead key={column}>
                      <button
                        onClick={() =>
                          setEventSort((previous) => ({
                            column,
                            asc:
                              previous?.column === column
                                ? !previous.asc
                                : true,
                          }))
                        }
                      >
                        {eventHeaders[column]}
                        <ArrowDownUp size={11} />
                      </button>
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedEvents
                  .slice((current - 1) * size, current * size)
                  .map((row) => {
                    const values = eventDisplayRow(row);
                    return (
                      <TableRow
                        key={`${row[E_CHARGER]}-${row[E_CONNECTOR]}-${row[E_OCCURRED]}`}
                      >
                        {eventVisible.map((column) => {
                          const baseColumn = tenantView
                            ? eventColumns[column]
                            : column === 0
                              ? null
                              : eventColumns[column - 1];
                          return (
                            <TableCell key={column}>
                              {baseColumn === E_TYPE ? (
                                <TypeBadge type={row[E_TYPE]} />
                              ) : baseColumn === E_ISSUE_STATUS ? (
                                <IssueBadge status={row[E_ISSUE_STATUS]} />
                              ) : (
                                values[column]
                              )}
                            </TableCell>
                          );
                        })}
                      </TableRow>
                    );
                  })}
              </TableBody>
            </Table>
          )
        ) : (
          <DataEmpty>
            <Button
              variant="outline"
              onClick={() => {
                setApplied(defaultUptimeReliabilityFilters());
                setSearch("");
              }}
            >
              Clear filters
            </Button>
          </DataEmpty>
        )}
        <TablePagination
          total={activeRows.length}
          page={current}
          size={size}
          setPage={setPage}
          setSize={setSize}
        />
      </section>

      {emailOpen && (
        <ReportEmailDialog
          onClose={() => setEmailOpen(false)}
          onSubmit={(selection) => {
            const emailFailed =
              selection.email && selection.recipients.length > 3;
            if (selection.saveToArchive || emailFailed) {
              createArchiveRecord(
                archiveInput(
                  selection.email ? "Email" : "Archive only",
                  selection.email ? selection.recipients : [],
                ),
                emailFailed
                  ? "Email Failed – Saved to Archive"
                  : "In Progress",
                emailFailed ? "Attachment exceeds email size limit" : "",
              );
            }
            toast.success(
              "Export queued. You can leave this page. The file will be emailed or saved to the Report Archive when ready.",
            );
          }}
          agency="—"
          format="xlsx"
          periodLabel={rangeLabel}
          days={days}
          summaryTitle="Uptime & Reliability"
          defaultSubject={exportName}
        />
      )}
    </>
  );
}
