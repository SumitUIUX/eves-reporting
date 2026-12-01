import assert from "node:assert/strict";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const vite = await createServer({
  configFile: false,
  appType: "custom",
  root: fileURLToPath(new URL("..", import.meta.url)),
  cacheDir: "node_modules/.vite-tests-archive",
  server: { middlewareMode: true, hmr: false },
});
after(() => vite.close());

const {
  ARCHIVE_STORAGE_KEY,
  createArchiveRecord,
  listArchiveRecords,
} = await vite.ssrLoadModule("/lib/eves/report-archive.ts");

test("archive records are seeded per owner and generated reports complete after the timer", () => {
  const values = new Map();
  let completion;
  const originalStorage = globalThis.localStorage;
  const originalWindow = globalThis.window;
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  globalThis.window = Object.assign(new EventTarget(), {
    setTimeout(callback) {
      completion = callback;
      return 1;
    },
  });

  try {
    assert.equal(listArchiveRecords("super-admin").length, 7);
    assert.equal(listArchiveRecords("tenant:one").length, 7);
    assert.equal(
      listArchiveRecords("super-admin").filter(
        (record) => record.source === "Master Report",
      ).length,
      2,
    );
    assert.ok(
      listArchiveRecords("super-admin").some(
        (record) =>
          record.source === "Master Report" &&
          record.status === "Email Failed – Saved to Archive",
      ),
    );
    assert.ok(
      listArchiveRecords("super-admin").some(
        (record) =>
          record.status === "Failed" &&
          record.failureReason ===
            "Master Report data unavailable for selected period",
      ),
    );

    const { record, saved } = createArchiveRecord({
      ownerId: "super-admin",
      source: "Regulatory",
      agency: "CEC",
      reports: ["Utilization Session"],
      fundingIds: [],
      period: {
        label: "September 2026",
        from: "2026-09-01",
        to: "2026-09-30",
      },
      exportType: "csv",
      delivery: "Download",
      recipients: [],
    });
    assert.equal(saved, true);
    assert.equal(record.status, "In Progress");
    completion();
    assert.equal(
      listArchiveRecords("super-admin").find(
        (item) => item.id === record.id,
      ).status,
      "Completed",
    );
    assert.ok(values.has(ARCHIVE_STORAGE_KEY));
  } finally {
    globalThis.localStorage = originalStorage;
    globalThis.window = originalWindow;
  }
});
