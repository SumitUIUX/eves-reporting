"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowDownUp,
  Download,
  Gauge,
  Percent,
  Zap,
} from "lucide-react";
import { toast } from "sonner";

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
import {
  defaultIntervalLoadProfileFilters,
  IntervalLoadProfileFilters,
  type IntervalLoadProfileFilters as IntervalFilters,
} from "./interval-load-profile-filters";
import { ReportEmailDialog } from "./report-email-dialog";
import {
  DataEmpty,
  Metric,
  PageActions,
  SearchInput,
  TablePagination,
} from "./shared";
import { useTenant } from "./tenant-context";
import styles from "./report-page.module.css";

const source = datasets.intervals as ReportDataset;
const index = Object.fromEntries(
  source.headers.map((header, headerIndex) => [header, headerIndex]),
) as Record<string, number>;
const SITE = index["Site Name"];
const SITE_ID = index["Site ID"];
const CHARGER = index["Charger ID"];
const CONNECTOR = index["Connector ID"];
const INTERVAL_ID = index["Interval ID"];
const START = index["Interval Start"];
const END = index["Interval End"];
const ENERGY = index["Energy delivered (kWh)"];
const PEAK = index["Meter Peak Power (kW)"];
const AVERAGE = index["Meter Average Power (kW)"];
const PROJECT_TAG = index["Project Tag"];
const tableColumns = source.headers
  .map((_, column) => column)
  .filter((column) => column !== PROJECT_TAG);

function tenantIdForSite(siteName: string) {
  return referenceSites.find((site) => site.name === siteName)?.tenantId ?? "";
}

function rebaseRowsToToday() {
  const today = new Date();
  return source.rows.map((sourceRow) => {
    const row = sourceRow.map((value) => String(value ?? "–"));
    const sourceStart = new Date(row[START]);
    const start = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate(),
      sourceStart.getUTCHours(),
      sourceStart.getUTCMinutes(),
    );
    const end = new Date(start.valueOf() + 15 * 60_000);
    row[START] = start.toISOString().replace(".000Z", "Z");
    row[END] = end.toISOString().replace(".000Z", "Z");
    row[INTERVAL_ID] =
      `${row[CHARGER]}_${row[CONNECTOR]}_${row[START]}`;
    return row;
  });
}

function localDateKey(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return "";
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function displayTimestamp(value: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .format(new Date(value))
    .replace(/, (?=\d{2}:\d{2}$)/, " ");
}

function chargerSlots(rows: string[][]) {
  const result = new Map<string, string[]>();
  for (const row of rows) {
    const chargers = result.get(row[SITE]) ?? [];
    if (!chargers.includes(row[CHARGER])) chargers.push(row[CHARGER]);
    result.set(row[SITE], chargers);
  }
  return result;
}

function rowMatchesTag(
  row: string[],
  tag: ProjectTag,
  slots: Map<string, string[]>,
) {
  const charger = slots.get(row[SITE])?.indexOf(row[CHARGER]) ?? -1;
  return charger >= 0 && tag.mappings[row[SITE]]?.includes(String(charger + 1));
}

function rangeDays(from: string, to: string) {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  return Number.isFinite(start) && Number.isFinite(end)
    ? Math.max(1, Math.round((end - start) / 86_400_000) + 1)
    : 0;
}

function baseColumnForDisplay(column: number, tenantView: boolean) {
  return tenantView ? tableColumns[column] : column === 0 ? null : tableColumns[column - 1];
}

export function IntervalLoadProfileReport() {
  const { tenantView } = useTenant();
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setMounted(true), 0);
    return () => window.clearTimeout(timer);
  }, []);
  if (!mounted) return null;
  return <IntervalLoadProfileView key={tenantView ? "tenant" : "admin"} />;
}

function IntervalLoadProfileView() {
  const { source: dataSource } = useDataSource();
  const { tenantView, active, tenants } = useTenant();
  const tagState = useTags();
  const tags =
    tagState.errorCode === "TAG_STORAGE_NOT_CONFIGURED"
      ? referenceTags
      : tagState.tags;
  const baseRows = useMemo(
    () => (dataSource === "sample" ? rebaseRowsToToday() : []),
    [dataSource],
  );
  const slots = useMemo(() => chargerSlots(baseRows), [baseRows]);
  const [applied, setApplied] = useState<IntervalFilters>(() =>
    defaultIntervalLoadProfileFilters(),
  );
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [sort, setSort] = useState<{ column: number; asc: boolean }>({
    column: tenantView ? tableColumns.indexOf(START) : tableColumns.indexOf(START) + 1,
    asc: true,
  });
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
  const filteredRows = useMemo(() => {
    const zones = tags.filter(
      (tag) => tag.type === "Zone" && applied.zones.includes(tag.name),
    );
    const agencies = tags.filter(
      (tag) =>
        tag.type === "Funding Agency" &&
        applied.agencies.includes(tag.agency),
    );
    const term = search.trim().toLowerCase();
    return baseRows.filter((row) => {
      const rowTenant = tenantIdForSite(row[SITE]);
      const date = localDateKey(row[START]);
      return (
        (!tenantView || rowTenant === active.id) &&
        (tenantView ||
          !selectedTenantIds.length ||
          selectedTenantIds.includes(rowTenant)) &&
        (!applied.sites.length || applied.sites.includes(row[SITE])) &&
        (!applied.chargers.length ||
          applied.chargers.includes(row[CHARGER])) &&
        (!applied.from || date >= applied.from) &&
        (!applied.to || date <= applied.to) &&
        (!zones.length ||
          zones.some((tag) => rowMatchesTag(row, tag, slots))) &&
        (!agencies.length ||
          agencies.some((tag) => rowMatchesTag(row, tag, slots))) &&
        (!term ||
          [row[INTERVAL_ID], row[SITE], row[SITE_ID], row[CHARGER]]
            .join(" ")
            .toLowerCase()
            .includes(term))
      );
    });
  }, [
    active.id,
    applied,
    baseRows,
    search,
    selectedTenantIds,
    slots,
    tags,
    tenantView,
  ]);
  const rows = useMemo(() => {
    const next = [...filteredRows];
    const baseColumn = baseColumnForDisplay(sort.column, tenantView);
    next.sort((left, right) => {
      const leftValue =
        baseColumn === null
          ? tenantNames.get(tenantIdForSite(left[SITE])) ?? ""
          : left[baseColumn];
      const rightValue =
        baseColumn === null
          ? tenantNames.get(tenantIdForSite(right[SITE])) ?? ""
          : right[baseColumn];
      const result =
        baseColumn !== null &&
        [ENERGY, PEAK, AVERAGE].includes(baseColumn)
          ? num(leftValue) - num(rightValue)
          : leftValue.localeCompare(rightValue, undefined, { numeric: true });
      return result * (sort.asc ? 1 : -1);
    });
    return next;
  }, [filteredRows, sort, tenantNames, tenantView]);
  const headers = tenantView
    ? tableColumns.map((column) => source.headers[column])
    : ["Tenant", ...tableColumns.map((column) => source.headers[column])];
  const [columns, setColumns] = useState(() =>
    headers.map((_, column) => column),
  );
  const dataRows = rows.filter(
    (row) =>
      row[ENERGY] !== "–" && row[PEAK] !== "–" && row[AVERAGE] !== "–",
  );
  const totalEnergy = dataRows.reduce(
    (total, row) => total + num(row[ENERGY]),
    0,
  );
  const averagePower = dataRows.length
    ? totalEnergy / (dataRows.length * 0.25)
    : 0;
  const peakPower = dataRows.length
    ? Math.max(...dataRows.map((row) => num(row[PEAK])))
    : 0;
  const idlePercent = dataRows.length
    ? (dataRows.filter((row) => num(row[ENERGY]) === 0).length /
        dataRows.length) *
      100
    : 0;
  const metrics = [
    {
      label: "Total intervals",
      value: rows.length.toLocaleString(),
      note: "Includes missing meter data",
    },
    {
      label: "Energy",
      value: `${totalEnergy.toLocaleString("en-US", { maximumFractionDigits: 3 })} kWh`,
      note: "Intervals with meter data",
    },
    {
      label: "Average power",
      value: `${averagePower.toLocaleString("en-US", { maximumFractionDigits: 2 })} kW`,
      note: "Energy ÷ metered interval hours",
    },
    {
      label: "Peak power",
      value: `${peakPower.toLocaleString("en-US", { maximumFractionDigits: 2 })} kW`,
      note: "Highest metered peak",
    },
    {
      label: "Idle",
      value: `${idlePercent.toLocaleString("en-US", { maximumFractionDigits: 2 })}%`,
      note: "Idle metered intervals",
    },
  ];
  const current = Math.min(page, Math.max(1, Math.ceil(rows.length / size)));
  const days = rangeDays(applied.from, applied.to);
  const requiresEmail = days > 31;
  const rangeLabel = `${applied.from} – ${applied.to}`;
  const exportName = `Interval-Load-Profile-${applied.from}_${applied.to}`;
  const ownerId = archiveOwnerId(tenantView, active.id);

  function displayRow(row: string[], utc = false) {
    const values = tableColumns.map((column) => {
      if (!utc && (column === START || column === END))
        return displayTimestamp(row[column]);
      return row[column];
    });
    if (!tenantView)
      values.unshift(
        tenantNames.get(tenantIdForSite(row[SITE])) ?? "Unassigned",
      );
    return values;
  }

  function summaryData(): ReportDataset {
    return {
      headers: ["Metric", "Value"],
      rows: [
        ["Reporting Range", rangeLabel],
        ["Total Intervals", String(rows.length)],
        ["Total Energy", `${totalEnergy.toFixed(3)} kWh`],
        ["Average Power", `${averagePower.toFixed(2)} kW`],
        ["Peak Power", `${peakPower.toFixed(2)} kW`],
        ["Idle %", `${idlePercent.toFixed(2)}%`],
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
      reports: ["Interval Load Profile"],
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
        { name: "Summary", data: summaryData() },
        {
          name: "Interval Load Profile",
          data: { headers, rows: rows.map((row) => displayRow(row, true)) },
        },
      ],
      exportName,
    );
    if (saveToArchive) createArchiveRecord(archiveInput("Download", []));
    setConfirmOpen(false);
    toast.success(
      `Interval Load Profile exported${saveToArchive ? " and saved to the Archive" : ""}`,
    );
  }

  const exportButton = (
    <Button
      disabled={!rows.length}
      onClick={requiresEmail ? () => setEmailOpen(true) : undefined}
    >
      <Download className="size-4" />
      Export report
    </Button>
  );

  return (
    <>
      <div className={styles.header}>
        <PageActions>
          <IntervalLoadProfileFilters
            rows={baseRows}
            tags={tags}
            tenants={tenants}
            tenantView={tenantView}
            activeTenantId={active.id}
            applied={applied}
            onApply={(filters) => {
              setApplied(filters);
              setPage(1);
            }}
          />
          <TooltipProvider>
            {!rows.length ? (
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
                <PopoverContent align="end" className="w-72">
                  <p className="text-sm font-medium">
                    Export Interval Load Profile
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Download {exportName}.xlsx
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
                    Download report
                  </Button>
                </PopoverContent>
              </Popover>
            )}
          </TooltipProvider>
        </PageActions>
      </div>

      <div className="metrics report-metrics">
        {metrics.map((metric, metricIndex) => (
          <Metric
            key={metric.label}
            {...metric}
            icon={[Activity, Zap, Gauge, Activity, Percent][metricIndex]}
          />
        ))}
      </div>

      <section className="panel">
        <div className="table-toolbar">
          <div className="toolbar-left">
            <SearchInput
              value={search}
              onChange={(value) => {
                setSearch(value);
                setPage(1);
              }}
              placeholder="Search intervals…"
            />
          </div>
          <div className="toolbar-right">
            <ColumnVisibilityControl
              labels={headers}
              columns={columns}
              onChange={setColumns}
            />
          </div>
        </div>
        {rows.length ? (
          <Table className="eves-table report-table">
            <TableHeader>
              <TableRow>
                {columns.map((column) => (
                  <TableHead
                    key={column}
                    aria-sort={
                      sort.column === column
                        ? sort.asc
                          ? "ascending"
                          : "descending"
                        : "none"
                    }
                  >
                    <button
                      onClick={() =>
                        setSort((previous) => ({
                          column,
                          asc:
                            previous.column === column
                              ? !previous.asc
                              : true,
                        }))
                      }
                    >
                      {headers[column]}
                      <ArrowDownUp size={11} />
                    </button>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows
                .slice((current - 1) * size, current * size)
                .map((row) => {
                  const values = displayRow(row);
                  return (
                    <TableRow key={row[INTERVAL_ID]}>
                      {columns.map((column) => {
                        const baseColumn = baseColumnForDisplay(
                          column,
                          tenantView,
                        );
                        return (
                          <TableCell
                            key={column}
                            className={
                              baseColumn !== null &&
                              [ENERGY, PEAK, AVERAGE].includes(baseColumn)
                                ? "tabular-nums text-right"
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
          <DataEmpty>
            <Button
              variant="outline"
              onClick={() => {
                setApplied(defaultIntervalLoadProfileFilters());
                setSearch("");
              }}
            >
              Clear filters
            </Button>
          </DataEmpty>
        )}
        <TablePagination
          total={rows.length}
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
            if (emailFailed)
              toast.warning(
                "Email failed. The report was saved to the Archive.",
              );
            else if (selection.email && selection.saveToArchive)
              toast.success(
                "Interval Load Profile email queued and saved to the Archive",
              );
            else if (selection.email)
              toast.success("Interval Load Profile email queued");
            else toast.success("Interval Load Profile saved to the Archive");
          }}
          agency="—"
          format="xlsx"
          periodLabel={rangeLabel}
          days={days}
          summaryTitle="Interval Load Profile"
          defaultSubject={exportName}
        />
      )}
    </>
  );
}
