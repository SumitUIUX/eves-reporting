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

export interface ThroughputFilters {
  tenants: string[];
  sites: string[];
  chargers: string[];
  manufacturers: string[];
  models: string[];
  powerLevels: string[];
  connectorTypes: string[];
  zones: string[];
  agencies: string[];
  from: string;
  to: string;
}

function today() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(new Date())
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function defaultThroughputFilters(): ThroughputFilters {
  const date = today();
  return {
    tenants: [],
    sites: [],
    chargers: [],
    manufacturers: [],
    models: [],
    powerLevels: [],
    connectorTypes: [],
    zones: [],
    agencies: [],
    from: date,
    to: date,
  };
}

function unique(rows: string[][], column: number) {
  return [...new Set(rows.map((row) => row[column]))]
    .filter((value) => value && value !== "–" && value !== "-")
    .sort();
}

export function ThroughputFilterPanel({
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
  applied: ThroughputFilters;
  onApply: (filters: ThroughputFilters) => void;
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
    11,
  );
  const modelOptions = unique(
    rows.filter(
      (row) =>
        !draft.manufacturers.length ||
        draft.manufacturers.includes(row[12]),
    ),
    14,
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
      draft.manufacturers,
      draft.models,
      draft.powerLevels,
      draft.connectorTypes,
      draft.zones,
      draft.agencies,
    ].filter((value) => value.length).length +
    Number(!!draft.from) +
    Number(!!draft.to);

  function selector(
    field: keyof Pick<
      ThroughputFilters,
      | "sites"
      | "chargers"
      | "models"
      | "powerLevels"
      | "connectorTypes"
      | "zones"
      | "agencies"
    >,
    label: string,
    options: string[],
  ) {
    return (
      <div className={styles.field}>
        <label htmlFor={`${id}-${field}`}>{label}</label>
        <ReportEntitySelector
          id={`${id}-${field}`}
          label={label}
          options={options}
          selected={draft[field]}
          onChange={(selected) =>
            setDraft((previous) => ({ ...previous, [field]: selected }))
          }
        />
      </div>
    );
  }

  function reset() {
    const defaults = defaultThroughputFilters();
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
              <label htmlFor={`${id}-tenants`}>Tenant</label>
              <ReportEntitySelector
                id={`${id}-tenants`}
                label="Tenant"
                options={tenants.map((tenant) => tenant.name).sort()}
                selected={draft.tenants}
                onChange={(selected) => {
                  const tenantIds = tenants
                    .filter((tenant) => selected.includes(tenant.name))
                    .map((tenant) => tenant.id);
                  const validSites = new Set(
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
                    sites: previous.sites.filter((site) =>
                      validSites.has(site),
                    ),
                    chargers: [],
                  }));
                }}
              />
            </div>
          )}
          <div className={styles.field}>
            <label htmlFor={`${id}-sites`}>Site</label>
            <ReportEntitySelector
              id={`${id}-sites`}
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
          {selector("chargers", "Charger", chargerOptions)}
          <div className={styles.field}>
            <label htmlFor={`${id}-manufacturers`}>Manufacturer</label>
            <ReportEntitySelector
              id={`${id}-manufacturers`}
              label="Manufacturer"
              options={unique(rows, 12)}
              selected={draft.manufacturers}
              onChange={(manufacturers) => {
                const validModels = new Set(
                  rows
                    .filter(
                      (row) =>
                        !manufacturers.length ||
                        manufacturers.includes(row[12]),
                    )
                    .map((row) => row[14]),
                );
                setDraft((previous) => ({
                  ...previous,
                  manufacturers,
                  models: previous.models.filter((model) =>
                    validModels.has(model),
                  ),
                }));
              }}
            />
          </div>
          {selector("models", "Model", modelOptions)}
          {selector(
            "powerLevels",
            "Power level",
            ["Level 1", "Level 2", "DCFC"],
          )}
          {selector("connectorTypes", "Connector type", unique(rows, 19))}
          {selector("zones", "Zone", zoneOptions)}
          {selector("agencies", "Agencies", agencyOptions)}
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
