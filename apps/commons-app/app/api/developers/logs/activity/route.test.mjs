import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

// Exercise the route and its real permission helpers with isolated upstreams.
function load(path, imports) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const exports = {};
  const resolve = (name) => {
    assert.ok(name in imports, name);
    return imports[name];
  };
  new Function("require", "exports", outputText)(resolve, exports);
  return exports;
}

function consoleRoute({ kind = "team", id = "wsp_one", permissions = ["logs.read"], denied = false } = {}) {
  const calls = [];
  const identityPlatformFetch = async (path) => {
    calls.push(path);
    if (denied) return Response.json({ error: "Denied" }, { status: 403 });
    return Response.json({ data: { id, kind, permissions, project: { workspaceId: id } } });
  };
  const proxyBackend = async (path, options) => {
    calls.push({ path, account: options.account });
    return Response.json({ data: {} });
  };
  const imports = {
    "server-only": {},
    "next/server": { NextResponse: Response },
    "@/lib/identity-platform": { identityPlatformFetch },
    "@/lib/backend-proxy": { proxyBackend },
  };
  imports["@/lib/developer-api"] = load("../../../../../lib/developer-api.ts", imports);
  const get = load("./route.ts", imports).GET;
  const requests = load("../route.ts", imports).GET;
  const request = (params) => ({ nextUrl: new URL("https://example.test/?" + params) });
  return { calls, logs: (params) => get(request(params)), requests: (params) => requests(request(params)) };
}

test("denies missing, invalid, inaccessible and mismatched workspaces before reading logs", async () => {
  for (const query of ["view=agents", "workspaceId=../one&view=agents", "workspaceId=wsp_one&view=unknown"]) {
    const { logs, calls } = consoleRoute();
    assert.equal((await logs(query)).status, 400);
    assert.deepEqual(calls, []);
  }
  for (const config of [{ permissions: ["billing.read"] }, { denied: true }, { id: "wsp_other" }]) {
    const { logs, calls } = consoleRoute(config);
    assert.equal((await logs("workspaceId=wsp_one&view=workflows")).status, 403);
    assert.deepEqual(calls, ["/workspaces/wsp_one"]);
  }
});

test("only the verified workspace decides the account, without forwarding arbitrary parameters", async () => {
  for (const kind of ["personal", "team", "education"]) {
    const { logs, calls } = consoleRoute({ kind });
    const response = await logs("workspaceId=wsp_one&view=agents&source=a&range=24h&owner=usr_other&principalId=wsp_other");
    assert.equal(response.status, 200);
    assert.deepEqual(calls, ["/workspaces/wsp_one", {
      path: "/v1/developer/logs/activity?workspaceId=wsp_one&view=agents&source=a&range=24h",
      account: kind === "personal" ? undefined : "wsp_one",
    }]);
  }
});

test("a stale project or request link cannot load logs from the project's new workspace", async () => {
  const { requests, calls } = consoleRoute({ id: "wsp_after" });
  const response = await requests("workspaceId=wsp_before&projectId=proj_1&requestId=req_1");
  assert.equal(response.status, 403);
  assert.deepEqual(calls, ["/projects/proj_1/access"]);
});
