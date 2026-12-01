"use client";

import { useId, useState } from "react";
import { RotateCcw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { referenceSites } from "@/lib/eves/seed";
import type { ProjectTag } from "@/lib/eves/types";
import { FilterPanel } from "./filter-panel";
import { ReportEntitySelector } from "./report-entity-selector";
import styles from "./report-filter-control.module.css";
import type { Tenant } from "./tenant-context";

export interface IntervalLoadProfileFilters {
  tenants: string[];
  sites: string[];
  chargers: string[];
  zones: string[];
  agencies: string[];
  from: string;
  to: string;
}

function localDate(value: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(value)
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function defaultIntervalLoadProfileFilters(): IntervalLoadProfileFilters {
  const today = localDate(new Date());
  return {
    tenants: [],
    sites: [],
    chargers: [],
    zones: [],
    agencies: [],
    from: today,
    to: today,
  };
}

function unique(rows: string[][], column: number) {
  return [...new Set(rows.map((row) => row[column]))]
    .filter((value) => value && value !== "–" && value !== "-")
    .sort();
}

export function IntervalLoadProfileFilters({
  rows,
  tags,
  tenants,
  tenantView,
  activeTenantId,
  applied,
  onApply,
}: {
  rows: string[][];
  tags: ProjectTag[];
  tenants: Tenant[];
  tenantView: boolean;
  activeTenantId: string;
  applied: IntervalLoadProfileFilters;
  onApply: (filters: IntervalLoadProfileFilters) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(applied);
  const [error, setError] = useState("");
  const id = useId();
  const selectedTenantIds = tenantView
    ? [activeTenantId]
    : draft.tenants.length
      ? tenants
          .filter((tenant) => draft.tenants.includes(tenant.name))
          .map((tenant) => tenant.id)
      : tenants.map((tenant) => tenant.id);
  const allowedSites = new Set(
    referenceSites
      .filter(
        (site) => !site.tenantId || selectedTenantIds.includes(site.tenantId),
      )
      .map((site) => site.name),
  );
  const siteOptions = unique(
    rows.filter((row) => allowedSites.has(row[0])),
    0,
  );
  const selectedSites = draft.sites.length ? draft.sites : siteOptions;
  const chargerOptions = unique(
    rows.filter((row) => selectedSites.includes(row[0])),
    4,
  );
  const zoneOptions = tags
    .filter((tag) => tag.type === "Zone")
    .map((tag) => tag.name)
    .sort();
  const agencyOptions = [
    ...new Set(
      tags
        .filter(
          (tag) =>
            tag.type === "Funding Agency" &&
            ["CEC", "CIC", "Cal-EvIP"].includes(tag.agency),
        )
        .map((tag) => tag.agency),
    ),
  ].sort();
  const activeCount =
    [
      draft.tenants,
      draft.sites,
      draft.chargers,
      draft.zones,
      draft.agencies,
    ].filter((value) => value.length).length +
    Number(!!draft.from) +
    Number(!!draft.to);

  function reset() {
    const defaults = defaultIntervalLoadProfileFilters();
    setDraft(defaults);
    setError("");
    onApply(defaults);
  }

  return (
    <FilterPanel
      title="Report filters"
      presentation="responsive"
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setDraft(applied);
          setError("");
        }
        setOpen(next);
      }}
      activeCount={activeCount}
    >
      <form
        className={styles.form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (draft.from > draft.to) {
            setError("The end date must be on or after the start date.");
            return;
          }
          onApply(draft);
          setError("");
          setOpen(false);
        }}
      >
        <div className={styles.fields}>
          {!tenantView && (
            <div className={styles.field}>
              <label htmlFor={`${id}-tenant`}>Tenant</label>
              <ReportEntitySelector
                id={`${id}-tenant`}
                label="Tenant"
                options={tenants.map((tenant) => tenant.name).sort()}
                selected={draft.tenants}
                onChange={(selected) => {
                  const tenantIds = tenants
                    .filter((tenant) => selected.includes(tenant.name))
                    .map((tenant) => tenant.id);
                  const sites = new Set(
                    referenceSites
                      .filter(
                        (site) =>
                          !selected.length ||
                          !site.tenantId ||
                          tenantIds.includes(site.tenantId),
                      )
                      .map((site) => site.name),
                  );
                  setDraft((previous) => ({
                    ...previous,
                    tenants: selected,
                    sites: previous.sites.filter((site) => sites.has(site)),
                    chargers: [],
                  }));
                }}
              />
            </div>
          )}
          <div className={styles.field}>
            <label htmlFor={`${id}-site`}>Site</label>
            <ReportEntitySelector
              id={`${id}-site`}
              label="Site"
              options={siteOptions}
              selected={draft.sites}
              onChange={(sites) =>
                setDraft((previous) => ({
                  ...previous,
                  sites,
                  chargers: [],
                }))
              }
            />
          </div>
          <div className={styles.field}>
            <label htmlFor={`${id}-charger`}>Charger</label>
            <ReportEntitySelector
              id={`${id}-charger`}
              label="Charger"
              options={chargerOptions}
              selected={draft.chargers}
              onChange={(chargers) =>
                setDraft((previous) => ({ ...previous, chargers }))
              }
            />
          </div>
          <div className={styles.field}>
            <label htmlFor={`${id}-zone`}>Zone</label>
            <ReportEntitySelector
              id={`${id}-zone`}
              label="Zone"
              options={zoneOptions}
              selected={draft.zones}
              onChange={(zones) =>
                setDraft((previous) => ({ ...previous, zones }))
              }
            />
          </div>
          <div className={styles.field}>
            <label htmlFor={`${id}-agency`}>Agency</label>
            <ReportEntitySelector
              id={`${id}-agency`}
              label="Agencies"
              options={agencyOptions}
              selected={draft.agencies}
              onChange={(agencies) =>
                setDraft((previous) => ({ ...previous, agencies }))
              }
            />
          </div>
          <div className={styles.field}>
            <label htmlFor={`${id}-from`}>From date</label>
            <Input
              id={`${id}-from`}
              type="date"
              value={draft.from}
              onChange={(event) => {
                setDraft((previous) => ({
                  ...previous,
                  from: event.target.value,
                }));
                setError("");
              }}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor={`${id}-to`}>To date</label>
            <Input
              id={`${id}-to`}
              type="date"
              value={draft.to}
              min={draft.from}
              aria-invalid={!!error}
              aria-describedby={error ? `${id}-error` : undefined}
              onChange={(event) => {
                setDraft((previous) => ({
                  ...previous,
                  to: event.target.value,
                }));
                setError("");
              }}
            />
          </div>
        </div>
        {error && (
          <p className={styles.error} id={`${id}-error`} role="alert">
            {error}
          </p>
        )}
        <div className={styles.footer}>
          <Button variant="ghost" type="button" onClick={reset}>
            <RotateCcw size={14} />
            Reset filters
          </Button>
          <Button type="submit">Apply filters</Button>
        </div>
      </form>
    </FilterPanel>
  );
}
