"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowDownUp,
  Building2,
  Cable,
  Download,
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
  defaultThroughputFilters,
  ThroughputFilterPanel,
  type ThroughputFilters,
} from "./throughput-filters";
import styles from "./report-page.module.css";

const source = datasets.throughput as ReportDataset;
const index = Object.fromEntries(
  source.headers.map((header, headerIndex) => [header, headerIndex]),
) as Record<string, number>;
const SITE = index["Site Name"];
const SITE_ID = index["Site ID"];
const FUNDING_ID = index["Funding ID"];
const CHARGER = index["Charger ID"];
const MANUFACTURER = index["Charger Manufacturer"];
const SERIAL = index["Charger Serial Number"];
const MODEL = index["Charger Model"];
const POWER_LEVEL = index["Charger Power Level"];
const CONNECTOR = index["Connector ID"];
const CONNECTOR_TYPE = index["Connector Type"];
const CONNECTION_START = index["Connection Start Datetime"];
const CONNECTION_END = index["Connection End Datetime"];
const ENERGY = index["Energy Delivered (kWh)"];
const DURATION = index["Session Duration"];
const SESSION_COUNT = index["Session Count"];
const AVG_ENERGY = index["Average Energy per Session"];
const AVG_DURATION = index["Average Session Duration"];
const PEAK = index["Peak Power Delivered"];
const PAYMENT = index["Payment Method"];
const BACK_TO_GRID = index["Energy Delivered Back to Grid"];
const PROJECT_TAG = index["Project Tag"];
const VEHICLES = index["Types of Vehicles Charged"];
const RECORD_DATE = index["Record Date"];
const tableColumns = source.headers
  .map((_, column) => column)
  .filter(
    (column) =>
      column !== FUNDING_ID &&
      column !== PROJECT_TAG &&
      column !== RECORD_DATE,
  );

function tenantIdForSite(siteName: string) {
  return referenceSites.find((site) => site.name === siteName)?.tenantId ?? "";
}

function dateParts(value: Date) {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}

function rebaseRowsToToday() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const sourceEnd = Date.parse("2026-09-07T00:00:00Z");
  return source.rows.map((sourceRow) => {
    const row = sourceRow.map((value) => String(value ?? "–"));
    const offset = Math.round(
      (Date.parse(`${row[RECORD_DATE]}T00:00:00Z`) - sourceEnd) / 86_400_000,
    );
    const recordDate = new Date(today);
    recordDate.setDate(recordDate.getDate() + offset);
    row[RECORD_DATE] = dateParts(recordDate);
    if (row[CONNECTION_END] !== "–") {
      const endOffset = Math.round(
        (Date.parse(row[CONNECTION_END]) - sourceEnd) / 86_400_000,
      );
      const end = new Date(today);
      end.setDate(end.getDate() + endOffset);
      end.setHours(23, 59, 59, 0);
      row[CONNECTION_END] = end.toISOString().replace(".000Z", "Z");
    }
    return row;
  });
}

function connectorKey(row: string[]) {
  return `${row[CHARGER]}|${row[CONNECTOR]}`;
}

function distinctValues(rows: string[][], column: number) {
  return [
    ...new Set(
      rows.flatMap((row) =>
        row[column]
          .split(",")
          .map((value) => value.trim())
          .filter((value) => value && value !== "–" && value !== "-"),
      ),
    ),
  ];
}

function aggregateConnectors(
  sourceRows: string[][],
  from: string,
  to: string,
) {
  const groups = new Map<string, string[][]>();
  for (const row of sourceRows) {
    const records = groups.get(connectorKey(row)) ?? [];
    records.push(row);
    groups.set(connectorKey(row), records);
  }
  const result: string[][] = [];
  for (const records of groups.values()) {
    records.sort((left, right) =>
      left[RECORD_DATE].localeCompare(right[RECORD_DATE]),
    );
    const latest = [...records.at(-1)!];
    const active =
      latest[CONNECTION_START].slice(0, 10) <= to &&
      (latest[CONNECTION_END] === "–" ||
        latest[CONNECTION_END].slice(0, 10) >= from);
    if (!active) continue;
    const periodRows = records.filter(
      (row) => row[RECORD_DATE] >= from && row[RECORD_DATE] <= to,
    );
    const energy = periodRows.reduce(
      (total, row) => total + num(row[ENERGY]),
      0,
    );
    const sessions = periodRows.reduce(
      (total, row) => total + num(row[SESSION_COUNT]),
      0,
    );
    const duration = periodRows.reduce(
      (total, row) => total + num(row[DURATION]),
      0,
    );
    const peak = periodRows.length
      ? Math.max(...periodRows.map((row) => num(row[PEAK])))
      : 0;
    latest[ENERGY] = energy.toFixed(2);
    latest[DURATION] = String(duration);
    latest[SESSION_COUNT] = String(sessions);
    latest[AVG_ENERGY] = sessions ? (energy / sessions).toFixed(2) : "–";
    latest[AVG_DURATION] = sessions
      ? String(Math.round(duration / sessions))
      : "–";
    latest[PEAK] = peak.toFixed(2);
    latest[PAYMENT] = distinctValues(periodRows, PAYMENT).join(", ") || "–";
    latest[BACK_TO_GRID] = "0";
    latest[VEHICLES] = distinctValues(periodRows, VEHICLES).join(", ") || "–";
    result.push(latest);
  }
  return result;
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

function formatDuration(value: string) {
  if (value === "–" || value === "-") return "–";
  const minutes = Math.round(num(value));
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function formatConnection(value: string) {
  if (value === "–" || value === "-") return "–";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function rangeDays(from: string, to: string) {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  return Number.isFinite(start) && Number.isFinite(end)
    ? Math.max(1, Math.round((end - start) / 86_400_000) + 1)
    : 0;
}

function rangeCaption(from: string, to: string) {
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  if (from === to)
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(start);
  const first = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
  }).format(start);
  const last = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(end);
  return `${first} – ${last}`;
}

function baseColumnForDisplay(column: number, tenantView: boolean) {
  return tenantView
    ? tableColumns[column]
    : column === 0
      ? null
      : tableColumns[column - 1];
}

export function ThroughputReport() {
  const { tenantView } = useTenant();
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setMounted(true), 0);
    return () => window.clearTimeout(timer);
  }, []);
  if (!mounted) return null;
  return <ThroughputView key={tenantView ? "tenant" : "admin"} />;
}

function ThroughputView() {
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
  const [applied, setApplied] = useState<ThroughputFilters>(() =>
    defaultThroughputFilters(),
  );
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [sort, setSort] = useState<{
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
  const aggregatedRows = useMemo(
    () => aggregateConnectors(baseRows, applied.from, applied.to),
    [applied.from, applied.to, baseRows],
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
    return aggregatedRows.filter((row) => {
      const rowTenant = tenantIdForSite(row[SITE]);
      return (
        (!tenantView || rowTenant === active.id) &&
        (tenantView ||
          !selectedTenantIds.length ||
          selectedTenantIds.includes(rowTenant)) &&
        (!applied.sites.length || applied.sites.includes(row[SITE])) &&
        (!applied.chargers.length ||
          applied.chargers.includes(row[CHARGER])) &&
        (!applied.manufacturers.length ||
          applied.manufacturers.includes(row[MANUFACTURER])) &&
        (!applied.models.length || applied.models.includes(row[MODEL])) &&
        (!applied.powerLevels.length ||
          applied.powerLevels.includes(row[POWER_LEVEL])) &&
        (!applied.connectorTypes.length ||
          applied.connectorTypes.includes(row[CONNECTOR_TYPE])) &&
        (!zones.length ||
          zones.some((tag) => rowMatchesTag(row, tag, slots))) &&
        (!agencies.length ||
          agencies.some((tag) => rowMatchesTag(row, tag, slots))) &&
        (!term ||
          [row[SITE], row[SITE_ID], row[CHARGER], row[SERIAL]]
            .join(" ")
            .toLowerCase()
            .includes(term))
      );
    });
  }, [
    active.id,
    aggregatedRows,
    applied,
    search,
    selectedTenantIds,
    slots,
    tags,
    tenantView,
  ]);
  const rows = useMemo(() => {
    const next = [...filteredRows];
    if (!sort) {
      next.sort(
        (left, right) =>
          left[SITE].localeCompare(right[SITE]) ||
          left[CHARGER].localeCompare(right[CHARGER], undefined, {
            numeric: true,
          }) ||
          left[CONNECTOR].localeCompare(right[CONNECTOR], undefined, {
            numeric: true,
          }),
      );
      return next;
    }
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
        [
          ENERGY,
          DURATION,
          SESSION_COUNT,
          AVG_ENERGY,
          AVG_DURATION,
          PEAK,
        ].includes(baseColumn)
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
  const chargerCount = new Set(rows.map((row) => row[CHARGER])).size;
  const connectorCount = new Set(rows.map(connectorKey)).size;
  const sessionCount = rows.reduce(
    (total, row) => total + num(row[SESSION_COUNT]),
    0,
  );
  const totalEnergy = rows.reduce(
    (total, row) => total + num(row[ENERGY]),
    0,
  );
  const caption = rangeCaption(applied.from, applied.to);
  const metrics = [
    {
      label: "Chargers",
      value: chargerCount.toLocaleString(),
      note: "Unique charging assets",
    },
    {
      label: "Connectors",
      value: connectorCount.toLocaleString(),
      note: "Across selected chargers",
    },
    {
      label: "Total sessions",
      value: sessionCount.toLocaleString(),
      note: caption,
    },
    {
      label: "Energy delivered",
      value: `${totalEnergy.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kWh`,
      note: caption,
    },
  ];
  const current = Math.min(page, Math.max(1, Math.ceil(rows.length / size)));
  const days = rangeDays(applied.from, applied.to);
  const requiresEmail = days > 31;
  const rangeLabel = `${applied.from} – ${applied.to}`;
  const exportName = `Charging-Infrastructure-Throughput-${applied.from}_${applied.to}`;
  const ownerId = archiveOwnerId(tenantView, active.id);

  function displayRow(row: string[]) {
    const values = tableColumns.map((column) => {
      if (column === DURATION || column === AVG_DURATION)
        return formatDuration(row[column]);
      if (column === CONNECTION_START || column === CONNECTION_END)
        return formatConnection(row[column]);
      if (
        [ENERGY, AVG_ENERGY, PEAK, BACK_TO_GRID].includes(column) &&
        row[column] !== "–"
      )
        return num(row[column]).toFixed(2);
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
        ["Charger Count", String(chargerCount)],
        ["Connector Count", String(connectorCount)],
        ["Session Count", String(sessionCount)],
        ["Energy Delivered", `${totalEnergy.toFixed(2)} kWh`],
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
      reports: ["Charging Infrastructure & Throughput"],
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
          name: "Infrastructure",
          data: { headers, rows: rows.map(displayRow) },
        },
      ],
      exportName,
    );
    if (saveToArchive) createArchiveRecord(archiveInput("Download", []));
    setConfirmOpen(false);
    toast.success(
      `Charging Infrastructure & Throughput exported${saveToArchive ? " and saved to the Archive" : ""}`,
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
          <ThroughputFilterPanel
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
                <PopoverContent align="end" className="w-80">
                  <p className="text-sm font-medium">
                    Export Charging Infrastructure & Throughput
                  </p>
                  <p className="mt-1 break-all text-xs text-muted-foreground">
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
            icon={[Building2, Cable, Building2, Zap][metricIndex]}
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
              placeholder="Search connectors…"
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
                      sort?.column === column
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
                            previous?.column === column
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
                    <TableRow key={connectorKey(row)}>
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
                              [
                                ENERGY,
                                SESSION_COUNT,
                                AVG_ENERGY,
                                PEAK,
                                BACK_TO_GRID,
                              ].includes(baseColumn)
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
                setApplied(defaultThroughputFilters());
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
            toast.success(
              "Export queued. You can leave this page. The file will be emailed or saved to the Report Archive when ready.",
            );
          }}
          agency="—"
          format="xlsx"
          periodLabel={rangeLabel}
          days={days}
          summaryTitle="Charging Infrastructure & Throughput"
          defaultSubject={exportName}
        />
      )}
    </>
  );
}
