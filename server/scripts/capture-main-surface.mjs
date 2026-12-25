// Rewrites test/fixtures/mcp-main-surface.json from the code. Run it only in a
// release that means to change what /mcp serves, and read the diff it prints.
//   node --import tsx scripts/capture-main-surface.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { handleRequest } from "../src/index.ts";

const file = new URL("../test/fixtures/mcp-main-surface.json", import.meta.url);
const old = JSON.parse(readFileSync(file, "utf8"));
const env = { ASSETS: { fetch: async () => new Response("") }, BASE_URL: "https://statcite.test" };
const rpc = async (body) => {
  const res = await handleRequest(
    new Request("https://statcite.test/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify(body),
    }),
    env,
  );
  return res.text();
};
const get = await handleRequest(new Request("https://statcite.test/mcp", { method: "GET" }), env);
const next = {
  captured_from: `server/src/mcp.ts at ${JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version}`,
  tools_list_response: await rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  initialize_response: await rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25" } }),
  get_status: get.status,
  get_body: await get.text(),
};

/** Every leaf that differs, by path. */
const diff = (a, b, at = "") => {
  if (a && b && typeof a === "object" && typeof b === "object") {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diff(a[k], b[k], `${at}.${k}`);
  } else if (a !== b) console.log(`${at}\n  - ${JSON.stringify(a)}\n  + ${JSON.stringify(b)}`);
};
for (const k of ["tools_list_response", "initialize_response", "get_body"]) diff(JSON.parse(old[k]), JSON.parse(next[k]), k);
writeFileSync(file, JSON.stringify(next, null, 2) + "\n");
