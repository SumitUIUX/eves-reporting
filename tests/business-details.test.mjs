import assert from "node:assert/strict";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const vite = await createServer({
  configFile: false,
  appType: "custom",
  root: fileURLToPath(new URL("..", import.meta.url)),
  cacheDir: "node_modules/.vite-tests-business-details",
  server: { middlewareMode: true, hmr: false },
});
after(() => vite.close());

const {
  sampleBusinessDetails,
  validateBusinessDetails,
  isBusinessDetailsComplete,
} = await vite.ssrLoadModule("/lib/eves/business-details.ts");

test("seeded business details are incomplete only because the customer service phone is empty", () => {
  assert.deepEqual(Object.keys(validateBusinessDetails(sampleBusinessDetails)), [
    "customerServicePhone",
  ]);
  assert.equal(isBusinessDetailsComplete(sampleBusinessDetails), false);
  assert.equal(
    isBusinessDetailsComplete({
      ...sampleBusinessDetails,
      customerServicePhone: "+1 800 555 0199",
    }),
    true,
  );
});

test("business details validate https URLs, emails and phones", () => {
  const errors = validateBusinessDetails({
    providerName: " ",
    websiteUrl: "http://dynachrg.com",
    address: "",
    contactName: "",
    contactEmail: "nope",
    contactPhone: "abc",
    customerServicePhone: "123",
  });
  assert.deepEqual(Object.keys(errors).sort(), [
    "address",
    "contactEmail",
    "contactName",
    "contactPhone",
    "customerServicePhone",
    "providerName",
    "websiteUrl",
  ]);
});
