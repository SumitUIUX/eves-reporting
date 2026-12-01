"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowDownUp,
  ArrowUpRight,
  Building2,
  Clock3,
  Download,
  Zap,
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
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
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
import { metricsFor, num, timestampKey } from "@/lib/eves/report-config";
import { referenceSites, referenceTags } from "@/lib/eves/seed";
import { useTags } from "@/lib/eves/use-tags";
import { downloadExcel } from "@/lib/eves/xlsx";
import type { ProjectTag, ReportDataset } from "@/lib/eves/types";
import {
  ChargingSessionsFilters,
  defaultChargingSessionFilters,
  type ChargingSessionFilters,
} from "./charging-sessions-filters";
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
import styles from "./report-page.module.css";

const source = datasets.sessions as ReportDataset;
const headerIndex = Object.fromEntries(
  source.headers.map((header, index) => [header, index]),
) as Record<string, number>;
const SESSION_ID = headerIndex["Session Id"];
const SITE = headerIndex["Site Name"];
const CHARGER = headerIndex["Charger ID"];
const CONNECTOR = headerIndex["Connector Type"];
const START = headerIndex["Session Start Timestamp (dd/mm/yyyy hh:mm:ss)"];
const ACTIVE_EXPORT_END = headerIndex["Active Export End Datetime"];
const ERRORED = headerIndex["Is Errored"];
const SESSION_TYPE = headerIndex["Session Type"];
const PROJECT_TAG = headerIndex["Project Tag"];
const PAYMENT_METHOD = headerIndex["Payment Method"];
const DISCHARGE =
  headerIndex["Energy Discharge Vehicle to Charger (kWh)"];
const TOTAL_AMOUNT = headerIndex["Total Amount ($)"];
const PAYMENT_STATUS = headerIndex["Payment Status"];
const REFUNDED_AMOUNT = headerIndex["Refunded Amount ($)"];
const tableColumns = source.headers
  .map((_, index) => index)
  .filter(
    (index) =>
      index !== PROJECT_TAG &&
      index !== DISCHARGE &&
      index !== REFUNDED_AMOUNT,
  );
tableColumns.splice(tableColumns.indexOf(ACTIVE_EXPORT_END) + 1, 0, DISCHARGE);
tableColumns.splice(tableColumns.indexOf(PAYMENT_STATUS), 1);
tableColumns.splice(tableColumns.indexOf(TOTAL_AMOUNT) + 1, 0, PAYMENT_STATUS);

function paymentStatusClass(status: string) {
  if (status === "Paid")
    return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (status === "Pending")
    return "border-blue-200 bg-blue-50 text-blue-700";
  if (status === "Failed")
    return "border-red-200 bg-red-50 text-red-700";
  if (status === "Refunded" || status === "Partially Refunded")
    return "border-amber-200 bg-amber-50 text-amber-800";
  return "border-slate-200 bg-slate-50 text-slate-700";
}

function todayDmy() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(new Date())
      .map((part) => [part.type, part.value]),
  );
  return `${parts.day}/${parts.month}/${parts.year}`;
}

function sampleRows() {
  const today = todayDmy();
  return source.rows.map((sourceRow) =>
    sourceRow.map((value, index) => {
      if (
        index >= START &&
        index <= ACTIVE_EXPORT_END &&
        /^\d{2}\/\d{2}\/\d{4}/.test(String(value))
      ) {
        return String(value).replace(/^\d{2}\/\d{2}\/\d{4}/, today);
      }
      if (typeof value === "boolean") return value ? "Yes" : "No";
      return String(value ?? "-");
    }),
  );
}

function tenantIdForSite(siteName: string) {
  return referenceSites.find((site) => site.name === siteName)?.tenantId ?? "";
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
  const start = Date.parse(`${from.slice(0, 10)}T00:00:00Z`);
  const end = Date.parse(`${to.slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(start) && Number.isFinite(end)
    ? Math.max(1, Math.round((end - start) / 86_400_000) + 1)
    : 0;
}

function filenameTime(value: string) {
  return value.replaceAll(":", "-");
}

function baseColumnForDisplay(column: number, tenantView: boolean) {
  if (tenantView) return tableColumns[column];
  if (column === 0) return SESSION_ID;
  if (column === 1) return null;
  return tableColumns.filter((index) => index !== SESSION_ID)[column - 2];
}

export function ChargingSessionsReport() {
  const { tenantView } = useTenant();
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setMounted(true), 0);
    return () => window.clearTimeout(timer);
  }, []);
  if (!mounted) return null;
  return (
    <ChargingSessionsView key={tenantView ? "tenant" : "admin"} />
  );
}

function ChargingSessionsView() {
  const { source: dataSource } = useDataSource();
  const { tenantView, active, tenants } = useTenant();
  const tagState = useTags();
  const tags =
    tagState.errorCode === "TAG_STORAGE_NOT_CONFIGURED"
      ? referenceTags
      : tagState.tags;
  const baseRows = useMemo(
    () => (dataSource === "sample" ? sampleRows() : []),
    [dataSource],
  );
  const slots = useMemo(() => chargerSlots(baseRows), [baseRows]);
  const [applied, setApplied] = useState<ChargingSessionFilters>(() =>
    defaultChargingSessionFilters(),
  );
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [sort, setSort] = useState<{ column: number; asc: boolean } | null>(
    null,
  );
  const [detail, setDetail] = useState<string[] | null>(null);
  const [saveToArchive, setSaveToArchive] = useState(true);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);

  const tenantName = useMemo(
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
      const started = timestampKey(row[START], "dmy").slice(0, 16);
      return (
        (!tenantView || rowTenant === active.id) &&
        (tenantView ||
          !selectedTenantIds.length ||
          selectedTenantIds.includes(rowTenant)) &&
        (!applied.sites.length || applied.sites.includes(row[SITE])) &&
        (!applied.chargers.length ||
          applied.chargers.includes(row[CHARGER])) &&
        (applied.connectorType === "all" ||
          row[CONNECTOR] === applied.connectorType) &&
        (applied.sessionType === "all" ||
          row[SESSION_TYPE] === applied.sessionType) &&
        (applied.paymentMethod === "all" ||
          row[PAYMENT_METHOD] === applied.paymentMethod) &&
        (!applied.paymentStatuses.length ||
          applied.paymentStatuses.includes(row[PAYMENT_STATUS])) &&
        (!applied.errors || row[ERRORED] === "Yes") &&
        (!applied.from || started >= applied.from) &&
        (!applied.to || started <= applied.to) &&
        (!zones.length ||
          zones.some((tag) => rowMatchesTag(row, tag, slots))) &&
        (!agencies.length ||
          agencies.some((tag) => rowMatchesTag(row, tag, slots))) &&
        (!term ||
          `${tenantName.get(rowTenant) ?? ""} ${row.join(" ")}`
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
    tenantName,
    tenantView,
  ]);
  const rows = useMemo(() => {
    const next = [...filteredRows];
    if (sort) {
      const baseColumn = baseColumnForDisplay(sort.column, tenantView);
      next.sort((left, right) => {
        const leftValue =
          baseColumn === null
            ? tenantName.get(tenantIdForSite(left[SITE])) ?? ""
            : left[baseColumn];
        const rightValue =
          baseColumn === null
            ? tenantName.get(tenantIdForSite(right[SITE])) ?? ""
            : right[baseColumn];
        const result =
          baseColumn !== null &&
          [10, 11, 21, 23, 27, 30, 31, DISCHARGE].includes(baseColumn)
            ? num(leftValue) - num(rightValue)
            : leftValue.localeCompare(rightValue, undefined, { numeric: true });
        return result * (sort.asc ? 1 : -1);
      });
    }
    return next;
  }, [filteredRows, sort, tenantName, tenantView]);
  const headers = tenantView
    ? tableColumns.map((index) => source.headers[index])
    : [
        source.headers[SESSION_ID],
        "Tenant",
        ...tableColumns
          .filter((index) => index !== SESSION_ID)
          .map((index) => source.headers[index]),
      ];
  const [columns, setColumns] = useState<number[]>(() =>
    headers.map((_, index) => index),
  );
  const totalRevenue = rows.reduce((total, row) => {
    if (row[PAYMENT_STATUS] === "Paid") return total + num(row[TOTAL_AMOUNT]);
    if (row[PAYMENT_STATUS] === "Partially Refunded")
      return total + Math.max(0, num(row[TOTAL_AMOUNT]) - num(row[REFUNDED_AMOUNT]));
    return total;
  }, 0);
  const stats = metricsFor("sessions", rows).map((stat) =>
    stat.label === "Total revenue"
      ? {
          ...stat,
          value: totalRevenue.toLocaleString("en-US", {
            style: "currency",
            currency: "USD",
          }),
          note: "Paid and net partially refunded sessions",
        }
      : stat,
  );
  const current = Math.min(page, Math.max(1, Math.ceil(rows.length / size)));
  const days = rangeDays(applied.from, applied.to);
  const requiresEmail = days > 31;
  const rangeLabel = `${applied.from} – ${applied.to}`;
  const exportName = `Charging-Sessions-${filenameTime(applied.from)}_${filenameTime(applied.to)}`;
  const ownerId = archiveOwnerId(tenantView, active.id);

  function displayRow(row: string[]) {
    const values = tableColumns.map((index) => row[index]);
    if (!tenantView) {
      values.splice(
        1,
        0,
        tenantName.get(tenantIdForSite(row[SITE])) ?? "Unassigned",
      );
    }
    return values;
  }

  function archiveInput(
    delivery: ArchiveDelivery,
    recipients: string[],
  ): NewArchiveRecord {
    return {
      ownerId,
      source: "Master Report",
      agency: "—",
      reports: ["Charging Sessions"],
      fundingIds: [],
      period: {
        label: rangeLabel,
        from: applied.from.slice(0, 10),
        to: applied.to.slice(0, 10),
      },
      exportType: "xlsx",
      delivery,
      recipients,
    };
  }

  function download() {
    const data = {
      headers,
      rows: rows.map(displayRow),
    };
    downloadExcel([{ name: "Charging Sessions", data }], exportName);
    if (saveToArchive) createArchiveRecord(archiveInput("Download", []));
    setConfirmOpen(false);
    toast.success(
      `Charging Sessions exported${saveToArchive ? " and saved to the Archive" : ""}`,
    );
  }

  const exportButton = (
    <Button
      disabled={!rows.length}
      onClick={requiresEmail ? () => setEmailOpen(true) : undefined}
    >
      <Download size={15} />
      Export report
    </Button>
  );

  return (
    <>
      <div className={styles.header}>
        <PageActions>
          <ChargingSessionsFilters
            rows={baseRows}
            tags={tags}
            tenants={tenants}
            tenantView={tenantView}
            activeTenantId={active.id}
            paymentStatusOptions={[
              ...new Set(baseRows.map((row) => row[PAYMENT_STATUS])),
            ].sort()}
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
                  <p className="text-sm font-medium">Export Charging Sessions</p>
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
        {stats.map((stat, index) => (
          <Metric
            key={stat.label}
            {...stat}
            icon={[Activity, Zap, Clock3, Building2][index]}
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
              placeholder="Search sessions…"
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
                            previous?.column === column ? !previous.asc : true,
                        }))
                      }
                    >
                      {headers[column]}
                      <ArrowDownUp size={11} />
                    </button>
                  </TableHead>
                ))}
                <TableHead>
                  <span className="sr-only">Details</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows
                .slice((current - 1) * size, current * size)
                .map((row, rowIndex) => {
                  const values = displayRow(row);
                  return (
                    <TableRow key={`${row[SESSION_ID]}-${rowIndex}`}>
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
                                10,
                                11,
                                21,
                                23,
                                27,
                                30,
                                31,
                                DISCHARGE,
                              ].includes(baseColumn)
                                ? "tabular-nums text-right"
                                : ""
                            }
                          >
                            {baseColumn === PAYMENT_STATUS ? (
                              <Badge
                                variant="outline"
                                className={paymentStatusClass(values[column])}
                              >
                                {values[column]}
                              </Badge>
                            ) : baseColumn === ERRORED ? (
                              <span
                                className={`status ${values[column] === "Yes" ? "error" : ""}`}
                              >
                                {values[column] === "Yes"
                                  ? "Errored"
                                  : "No errors"}
                              </span>
                            ) : (
                              values[column]
                            )}
                          </TableCell>
                        );
                      })}
                      <TableCell>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="w-7"
                          onClick={() => setDetail(values)}
                          aria-label={`View record ${row[SESSION_ID]}`}
                        >
                          <ArrowUpRight size={15} />
                        </Button>
                      </TableCell>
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
                setApplied(defaultChargingSessionFilters());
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

      <Sheet
        open={!!detail}
        onOpenChange={(open) => {
          if (!open) setDetail(null);
        }}
      >
        <SheetContent className="w-full overflow-auto p-7 sm:max-w-[580px]">
          <SheetHeader className="mb-8 p-0">
            <SheetTitle>Record details</SheetTitle>
            <SheetDescription>
              All available fields · reference data
            </SheetDescription>
          </SheetHeader>
          <dl className="detail-grid">
            {detail &&
              headers.map((header, index) => (
                <div key={header}>
                  <dt>{header}</dt>
                  <dd>{detail[index] || "-"}</dd>
                </div>
              ))}
          </dl>
        </SheetContent>
      </Sheet>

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
                "Charging Sessions email queued and saved to the Archive",
              );
            else if (selection.email)
              toast.success("Charging Sessions email queued");
            else toast.success("Charging Sessions saved to the Archive");
          }}
          agency="—"
          format="xlsx"
          periodLabel={rangeLabel}
          days={days}
          summaryTitle="Charging Sessions"
          defaultSubject={`Charging-Sessions-${filenameTime(applied.from)}_${filenameTime(applied.to)}`}
        />
      )}
    </>
  );
}
