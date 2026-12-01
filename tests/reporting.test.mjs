import assert from "node:assert/strict";
import test, { after } from "node:test";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const vite = await createServer({
  configFile: false,
  appType: "custom",
  root,
  cacheDir: "node_modules/.vite-tests-reporting",
  server: { middlewareMode: true, hmr: false },
});
after(() => vite.close());
const {
  filterRows,
  emptyFilters,
  reportConfig,
  metricsFor,
  isoDate,
  timestampKey,
  displayDuration,
  num,
} = await vite.ssrLoadModule("/lib/eves/report-config.ts");
const { csvCell, csvText } = await vite.ssrLoadModule("/lib/eves/export.ts");
const data = JSON.parse(
  await readFile(
    new URL("../data/reference-reports.json", import.meta.url),
    "utf8",
  ),
);

test("all reference records preserve their complete report schema", () => {
  const counts = {
    sessions: 25,
    intervals: 96,
    throughput: 56,
    uptime: 84,
    events: 20,
  };
  for (const [kind, count] of Object.entries(counts)) {
    assert.equal(data[kind].rows.length, count);
    assert.ok(
      data[kind].rows.every((row) => row.length === data[kind].headers.length),
    );
  }
});

test("uptime samples link daily summaries to valid CEC downtime events", () => {
  const summaryIndexes = Object.fromEntries(
    data.uptime.headers.map((header, index) => [header, index]),
  );
  const eventIndexes = Object.fromEntries(
    data.events.headers.map((header, index) => [header, index]),
  );
  const exclusions = new Set([
    "before_installation",
    "grid_power_loss",
    "vandalism_or_theft",
    "communication_network_outage",
    "outage_for_preventative_maintenance_or_upgrade",
    "natural_disaster",
    "operating_hours",
  ]);
  const faults = [
    "connector_lock_failure",
    "ground_failure",
    "high_temperature",
    "over_current_failure",
    "over_voltage",
    "under_voltage",
    "weak_signal",
    "emergency_stop",
    "authorization_timeout",
    "invalid_vehicle_mode",
    "cable_check_failure",
    "pre_charge_failure",
    "no_internet",
    "pilot_fault",
    "power_loss",
    "ev_contactor_fault",
    "evse_contactor_fault",
    "cable_over_temp_derate",
    "cable_over_temp_stop",
    "partial_insertion",
    "capacitance_fault",
    "resistance_fault",
    "proximity_fault",
    "connector_voltage_high",
    "broken_latch",
    "cut_cable",
  ];
  const seconds = (value) => {
    const [hours, minutes, remainder] = value.split(":").map(Number);
    return hours * 3600 + minutes * 60 + remainder;
  };
  assert.equal(
    data.events.rows.filter(
      (row) => row[eventIndexes["Issue Status"]] === "Ongoing",
    ).length,
    2,
  );
  assert.ok(
    data.events.rows.some(
      (row) =>
        row[eventIndexes["Resolved Datetime"]] !== "–" &&
        row[eventIndexes["Issue Occurred Datetime"]].slice(0, 10) !==
          row[eventIndexes["Resolved Datetime"]].slice(0, 10),
    ),
  );
  for (const row of data.events.rows) {
    const reason = row[eventIndexes["Downtime Reason"]];
    if (row[eventIndexes.Type] === "Excluded")
      assert.ok(exclusions.has(reason));
    else assert.ok(faults.includes(reason));
  }
  for (const row of data.uptime.rows) {
    const total = seconds(row[summaryIndexes["Total Time"]]);
    const downtime = seconds(row[summaryIndexes["Total Downtime Duration"]]);
    const excluded = seconds(
      row[summaryIndexes["Excluded Downtime Duration"]],
    );
    const uptime = seconds(row[summaryIndexes["Uptime Duration"]]);
    assert.equal(total, 86_400);
    assert.equal(uptime, total - downtime + excluded);
    assert.equal(
      num(row[summaryIndexes["Uptime %"]]),
      Number((((total - downtime + excluded) / total) * 100).toFixed(2)),
    );
    assert.equal(
      faults.reduce(
        (sum, fault) => sum + seconds(row[summaryIndexes[fault]]),
        0,
      ),
      downtime - excluded,
    );
  }
});

test("throughput sample data stores realistic daily connector records", () => {
  const indexes = Object.fromEntries(
    data.throughput.headers.map((header, index) => [header, index]),
  );
  const keys = new Set();
  const allowedPayments = new Set([
    "rfid_member_card",
    "phone_app",
    "text_message",
    "credit_card_tap",
    "credit_card_chip",
  ]);
  const allowedVehicles = new Set([
    "Light Duty",
    "Medium Duty",
    "Heavy Duty",
  ]);
  for (const row of data.throughput.rows) {
    const key = `${row[indexes["Charger ID"]]}|${row[indexes["Connector ID"]]}|${row[indexes["Record Date"]]}`;
    assert.ok(!keys.has(key));
    keys.add(key);
    assert.ok(
      ["Level 1", "Level 2", "DCFC"].includes(
        row[indexes["Charger Power Level"]],
      ),
    );
    assert.equal(row[indexes["Energy Delivered Back to Grid"]], "0");
    for (const method of row[indexes["Payment Method"]].split(", ")) {
      if (method !== "–") assert.ok(allowedPayments.has(method));
    }
    for (const vehicle of row[indexes["Types of Vehicles Charged"]].split(
      ", ",
    )) {
      if (vehicle !== "–") assert.ok(allowedVehicles.has(vehicle));
    }
  }
  assert.ok(
    data.throughput.rows.some(
      (row) => num(row[indexes["Energy Delivered (kWh)"]]) > 0,
    ),
  );
  assert.equal(
    new Set(
      data.throughput.rows
        .map((row) => row[indexes["Connection End Datetime"]])
        .filter((value) => value !== "–"),
    ).size,
    1,
  );
});

test("interval load profile follows the FRD 5 UTC grid", () => {
  const indexes = Object.fromEntries(
    data.intervals.headers.map((header, index) => [header, index]),
  );
  assert.equal(
    data.intervals.rows.filter(
      (row) => row[indexes["Energy delivered (kWh)"]] === "–",
    ).length,
    2,
  );
  for (const row of data.intervals.rows) {
    const start = row[indexes["Interval Start"]];
    const end = row[indexes["Interval End"]];
    assert.match(start, /^\d{4}-\d{2}-\d{2}T\d{2}:(?:00|15|30|45):00Z$/);
    assert.equal(Date.parse(end) - Date.parse(start), 15 * 60_000);
    assert.equal(
      row[indexes["Interval ID"]],
      `${row[indexes["Charger ID"]]}_${row[indexes["Connector ID"]]}_${start}`,
    );
    assert.equal(row[indexes["Interval Duration"]], "15 min");
    if (row[indexes["Energy delivered (kWh)"]] === "–") {
      assert.equal(row[indexes["Meter Peak Power (kW)"]], "–");
      assert.equal(row[indexes["Meter Average Power (kW)"]], "–");
    } else {
      assert.equal(
        num(row[indexes["Meter Average Power (kW)"]]),
        num(row[indexes["Energy delivered (kWh)"]]) / 0.25,
      );
    }
  }
});

test("charging session classifications match FRD 4", () => {
  assert.deepEqual(
    [...new Set(data.sessions.rows.map((row) => row[32]))].sort(),
    ["App", "External", "IVR", "RFID"],
  );
  assert.deepEqual(
    [...new Set(data.sessions.rows.map((row) => row[34]))].sort(),
    [
      "-",
      "credit_card_terminal",
      "membership",
      "none",
      "other",
      "phone_online",
      "plug_charge",
      "roaming",
    ],
  );
  assert.ok(
    data.sessions.headers.includes(
      "Energy Discharge Vehicle to Charger (kWh)",
    ),
  );
});

test("charging session payment statuses cover billing outcomes", () => {
  const indexes = Object.fromEntries(
    data.sessions.headers.map((header, index) => [header, index]),
  );
  assert.deepEqual(
    [...new Set(data.sessions.rows.map((row) => row[indexes["Payment Status"]]))],
    [
      "Paid",
      "Pending",
      "Failed",
      "Refunded",
      "Partially Refunded",
      "Free",
      "Waived",
    ],
  );
  for (const row of data.sessions.rows) {
    const status = row[indexes["Payment Status"]];
    if (status === "Free" || status === "Waived") {
      assert.equal(row[indexes["Payment Method"]], "-");
      assert.equal(row[indexes["Total Amount ($)"]], "$0.00");
    }
    if (status === "Partially Refunded") {
      assert.ok(num(row[indexes["Refunded Amount ($)"]]) > 0);
      assert.ok(
        num(row[indexes["Refunded Amount ($)"]]) <
          num(row[indexes["Total Amount ($)"]]),
      );
    }
  }
});

test("date, site and error filters compose without modifying the reference rows", () => {
  const before = JSON.stringify(data.sessions);
  const result = filterRows(data.sessions, reportConfig.sessions, {
    ...emptyFilters,
    values: { 1: "Downtown Transit Hub" },
    from: "2026-09-07",
    to: "2026-09-07",
    errors: true,
  });
  assert.deepEqual(
    result.map((row) => row[0]),
    ["SES-10000"],
  );
  assert.equal(JSON.stringify(data.sessions), before);
  assert.equal(
    filterRows(
      data.sessions,
      reportConfig.sessions,
      emptyFilters,
      "no-such-session",
    ).length,
    0,
  );
  assert.equal(
    filterRows(data.sessions, reportConfig.sessions, {
      ...emptyFilters,
      values: {
        1: ["Central Mall Parking", "Downtown Transit Hub"],
      },
    }).length,
    10,
  );
});

test("timestamp sorting retains time and the reference year", () => {
  assert.equal(isoDate("07/09/2026 02:08:30", "dmy"), "2026-09-07");
  assert.equal(timestampKey("Sep 07, 14:30", "month"), "2026-09-07T14:30:00");
  assert.ok(
    timestampKey("06/09/2026 20:08:30", "dmy") >
      timestampKey("06/09/2026 08:08:30", "dmy"),
  );
  assert.equal(isoDate("unavailable", "month"), "");
  assert.equal(displayDuration(59.8), "1h 0m");
});

test("metrics reflect actual filtered session totals and handle empty selections", () => {
  assert.equal(
    metricsFor("sessions", data.sessions.rows)[1].value,
    "561.41 kWh",
  );
  const errors = filterRows(data.sessions, reportConfig.sessions, {
    ...emptyFilters,
    errors: true,
  });
  assert.equal(errors.length, 4);
  assert.equal(metricsFor("sessions", errors)[1].value, "75.21 kWh");
  for (const kind of Object.keys(reportConfig)) {
    assert.doesNotMatch(JSON.stringify(metricsFor(kind, [])), /NaN|Infinity/);
  }
});

test("CSV preserves delimiters and line breaks while neutralizing formulas", () => {
  assert.equal(csvCell('North, "A"'), '"North, ""A"""');
  assert.equal(csvCell("line one\nline two"), '"line one\nline two"');
  for (const value of ["=1+1", " +SUM(A1)", "-1+1", "@SUM(A1)", "\t=1"]) {
    assert.ok(csvCell(value).startsWith("\"'"));
  }
  assert.equal(csvCell("-2.5"), '"-2.5"');
  assert.ok(csvText({ headers: ["Name"], rows: [["A"]] }).startsWith("\uFEFF"));
});
