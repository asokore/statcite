// Every economy appears once. Turks and Caicos Islands was listed twice until
// December 2026, which any count or list over the table repeated.
import { test } from "node:test";
import assert from "node:assert/strict";
import { COUNTRIES } from "../src/core/countries.ts";

test("no ISO3 code, ISO2 code or name appears twice in the country table", () => {
  for (const field of ["iso3", "iso2", "name"] as const) {
    const values = COUNTRIES.map((c) => c[field]).filter(Boolean);
    const repeated = values.filter((v, i) => values.indexOf(v) !== i);
    assert.deepEqual(repeated, [], `repeated ${field}`);
  }
});
