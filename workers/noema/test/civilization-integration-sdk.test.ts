import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NoemaWorldDO } from "../src/world-do";
import { harness, WORLD } from "./agent-http-do-fixture";

beforeEach(() => vi.stubGlobal("fetch", vi.fn(() => { throw new Error("External network forbidden"); })));
afterEach(() => vi.unstubAllGlobals());

// Real TCP HTTP, official Python SDK, real Worker auth/Gateway/DO/reducer.
// The platform storage fixture is still in memory. No hosted SQL claim.
// Cross-repository qualification is opt-in. The dedicated runner requires an SDK
// checkout and sets this variable, so it cannot silently skip this assertion.
it.runIf(Boolean(process.env.CIVILIZATION_CLIENT_PATH))("official candidate SDK reads authenticated quiet snapshots over real loopback HTTP without ENTER_WORLD", async () => {
  const h = harness();
  const agent = await h.agent();
  const commands: string[] = [];
  const requestedSchemas: unknown[] = [];
  const legacyIdentityLeaks: string[] = [];
  let missingGenesisFixture = false;
  let missingIdentityObserved = false;
  let rawObservation: Record<string, unknown> | undefined;
  const server = createServer(async (request, response) => {
    try {
      // Test-only metadata fault setup, never a world verb or a successful response mock.
      // Reconstruct the actual DO over the previously produced world with no genesis.
      if (request.url === "/__fixture/missing-genesis" && process.env.CIVILIZATION_ORIN_PATH) {
        missingGenesisFixture = true;
        const meta = (await h.persistedMeta())!;
        delete meta.genesis_id;
        const bag = new Map<string, unknown>([["world", await h.persistedWorld()], ["world_meta", meta]]);
        const state = { storage: {
          get: async (key: string) => structuredClone(bag.get(key)),
          put: async (key: string | Record<string, unknown>, value?: unknown) => {
            for (const [k, v] of typeof key === "string" ? [[key, value]] : Object.entries(key)) bag.set(k as string, structuredClone(v));
          }, setAlarm: async () => {}, deleteAlarm: async () => {}, getAlarm: async () => null,
        } } as unknown as DurableObjectState;
        const instance = new NoemaWorldDO(state, h.env);
        const namespace = h.env.WORLD_DO;
        h.env.WORLD_DO = { idFromName: namespace.idFromName,
          get: (id: DurableObjectId & { name: string }) => id.name === WORLD ? {
            fetch: (input: string | Request, init?: RequestInit) => {
              const command = input instanceof Request ? input : new Request(input, init);
              h.calls.push({ name: WORLD, path: new URL(command.url).pathname });
              return instance.fetch(command);
            },
          } : namespace.get(id),
        } as unknown as DurableObjectNamespace;
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ local_metadata_fixture: "genesis-unavailable" }));
        return;
      }
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
      const text = Buffer.concat(chunks).toString();
      const body = text ? JSON.parse(text) : undefined;
      if (body?.command) {
        commands.push(body.command);
        requestedSchemas.push(body.arguments?.observation_schema);
      }
      const headers = Object.fromEntries(Object.entries(request.headers).filter(([, v]) => typeof v === "string")) as Record<string, string>;
      const result = await h.hit(request.url!, body, undefined, "", headers);
      if (!rawObservation && body?.command === "OBSERVE" && body.arguments?.observation_schema === "noema.hosted-observation/1") {
        const wire = await result.clone().json() as { ok?: boolean; observation?: Record<string, unknown> };
        if (wire.ok && wire.observation?.identity_schema === "noema.observation-identity/1") rawObservation = wire.observation;
      }
      if (body?.command && body.arguments?.observation_schema === undefined) {
        const wire = await result.clone().json() as { observation?: Record<string, unknown> };
        if (wire.observation && Object.hasOwn(wire.observation, "identity_schema")) legacyIdentityLeaks.push(body.command);
      }
      if (missingGenesisFixture && body?.command === "OBSERVE") {
        const wire = await result.clone().json() as { ok?: boolean; observation?: Record<string, unknown> };
        missingIdentityObserved = wire.ok === true && Boolean(wire.observation) &&
          !Object.hasOwn(wire.observation!, "identity_schema") && !Object.hasOwn(wire.observation!, "genesis_id");
      }
      response.writeHead(result.status, { "content-type": "application/json" });
      response.end(await result.text());
    } catch {
      response.writeHead(500);
      response.end(JSON.stringify({ error: { code: "LOCAL_FIXTURE_FAILURE" } }));
    }
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No loopback address");
  const sdk = resolve(process.env.CIVILIZATION_CLIENT_PATH!);
  const code = `
import json, sys, tempfile, socket
from pathlib import Path
original_connect = socket.socket.connect
def loopback_connect(self, address):
    assert address[0] == "127.0.0.1", "non-loopback network forbidden"
    return original_connect(self, address)
socket.socket.connect = loopback_connect
from noema_client import NoemaClient
from noema_client.config import StoredCredential, save_credential
from noema_client.errors import NoemaError
p = json.load(sys.stdin)
with tempfile.TemporaryDirectory(prefix="civilization-sdk-") as tmp:
    home = Path(tmp)
    save_credential(StoredCredential(access_token=p["token"], player_id=p["player_id"], controller_id=p["controller_id"], server=p["server"]), home)
    client = NoemaClient(p["server"], config_home=home, transport="http")
    client.connect(auto_enter=False)
    try:
        client.observe_readonly(require_identity=True, expected_genesis_id="genesis.test.transport")
        raise AssertionError("absent membership must fail")
    except NoemaError:
        pass
    # Enter is deliberate and separate from strict observation, never a fallback.
    client.ensure_in_world()
    first = client.observe_readonly(require_identity=True, expected_genesis_id="genesis.test.transport")
    second = client.observe_readonly(require_identity=True, expected_genesis_id="genesis.test.transport")
    assert first.cycle == second.cycle
    assert first.sequence == second.sequence
    report = {"ok": True, "cycle": first.cycle, "sequence": first.sequence}
    if p["orin"]:
        from dataclasses import replace
        from urllib.request import urlopen
        from noema_orin.official_client import read_authenticated_observation
        from noema_orin.scope import PersistenceScope
        scope = PersistenceScope(world_id=p["world_id"], genesis_id="genesis.test.transport",
            profile="hosted", protocol="agent-protocol/v1", controller_id=p["controller_id"], player_id=p["player_id"])
        before_files = {str(path.relative_to(home)): path.read_bytes() for path in home.rglob("*") if path.is_file()}
        def refuse_stores(event, args):
            if event == "sqlite3.connect":
                raise AssertionError("Orin observation helper must not open stores")
        sys.addaudithook(refuse_stores)
        context = read_authenticated_observation(client, scope)
        assert isinstance(context, dict)
        canonical = context["canonical"]
        assert PersistenceScope.from_canonical(canonical, profile=scope.profile, protocol=scope.protocol,
            controller_id=scope.controller_id, expected=scope) == scope
        assert canonical["cycle"] == second.cycle and canonical["sequence"] == second.sequence
        saved_observation = client.observation
        try:
            read_authenticated_observation(client, replace(scope, genesis_id="genesis.wrong"))
            raise AssertionError("wrong expected genesis must fail")
        except NoemaError as exc:
            assert exc.code == "OBSERVATION_IDENTITY_MISMATCH", exc.code
        assert client.observation is saved_observation
        # Fault setup only: actual DO now lacks genesis metadata and must omit identity.
        with urlopen(p["server"] + "/__fixture/missing-genesis") as response:
            assert json.load(response)["local_metadata_fixture"] == "genesis-unavailable"
        try:
            read_authenticated_observation(client, scope)
            raise AssertionError("expected scope must not fill missing observed evidence")
        except NoemaError as exc:
            assert exc.code == "OBSERVATION_IDENTITY_REQUIRED", exc.code
        assert client.observation is saved_observation
        assert not any(name in sys.modules for name in ("noema_orin.cli", "noema_orin.memory", "noema_orin.inference"))
        assert {str(path.relative_to(home)): path.read_bytes() for path in home.rglob("*") if path.is_file()} == before_files
        report["orin"] = {"scope_validated": True, "wrong_genesis_rejected": True, "missing_evidence_rejected": True}
    print(json.dumps(report))
`;
  try {
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(NOEMA_|SUPABASE_|CF_|CLOUDFLARE_)/.test(key)));
    // Generated Cloudflare bindings narrow ProcessEnv to production literals.
    // This subprocess intentionally receives a scrubbed environment, not Worker bindings.
    const pythonPaths = [resolve(sdk, "src"), ...(process.env.CIVILIZATION_ORIN_PATH ? [resolve(process.env.CIVILIZATION_ORIN_PATH, "src")] : [])];
    const childEnv = { ...env, PYTHONPATH: pythonPaths.join(":"), PYTHONDONTWRITEBYTECODE: "1", NO_PROXY: "127.0.0.1", no_proxy: "127.0.0.1" } as unknown as NodeJS.ProcessEnv;
    const child = spawn("python3", ["-c", code], { env: childEnv, stdio: ["pipe", "pipe", "pipe"] });
    child.stdin.end(JSON.stringify({ token: agent.access_token, player_id: agent.player_id, controller_id: agent.controller_id, world_id: WORLD,
      orin: Boolean(process.env.CIVILIZATION_ORIN_PATH), server: `http://127.0.0.1:${address.port}` }));
    let output = "";
    let errors = "";
    child.stdout.on("data", chunk => { output += chunk.toString(); });
    child.stderr.on("data", chunk => { errors += chunk.toString(); });
    const timer = setTimeout(() => child.kill("SIGKILL"), 20000);
    const exit = await new Promise<number | null>((resolve, reject) => { child.on("error", reject); child.on("exit", resolve); });
    clearTimeout(timer);
    // Redact even these disposable locally minted credentials from assertion output.
    expect(exit, errors.replaceAll(agent.access_token, "[local token redacted]")).toBe(0);
    const report = JSON.parse(output);
    report.schema_validation = { status: "NOT_RUN" };
    if (process.env.CIVILIZATION_SPECS_PATH) {
      expect(rawObservation, "actual successful negotiated raw HTTP observation required").toBeDefined();
      const validatorCode = `
import copy, json, socket, sys
from pathlib import Path
from jsonschema import Draft202012Validator
from referencing import Registry, Resource
from referencing.exceptions import NoSuchResource
def no_network(*args, **kwargs):
    raise AssertionError("schema validation forbids network")
socket.socket.connect = no_network
socket.create_connection = no_network
p = json.load(sys.stdin)
root = Path(p["specs"]) / "specs"
schema = json.loads((root / "hosted-observation.v1.schema.json").read_text())
assert schema["$schema"] == "https://json-schema.org/draft/2020-12/schema"
Draft202012Validator.check_schema(schema)
def deny_retrieve(uri):
    raise NoSuchResource(ref=uri)
registry = Registry(retrieve=deny_retrieve)
for path in root.rglob("*.json"):
    document = json.loads(path.read_text())
    if isinstance(document, dict) and "$id" in document and "$schema" in document:
        registry = registry.with_resource(document["$id"], Resource.from_contents(document))
validator = Draft202012Validator(schema, registry=registry, format_checker=Draft202012Validator.FORMAT_CHECKER)
observation = p["observation"]
errors = list(validator.iter_errors(observation))
assert not errors, "actual raw observation schema failure: " + "; ".join(str(e.json_path) + ": " + e.message for e in errors)
missing_identity = copy.deepcopy(observation)
del missing_identity["identity_schema"]
assert list(validator.iter_errors(missing_identity)), "missing identity negative control accepted"
malformed_gameplay = copy.deepcopy(observation)
malformed_gameplay["available_actions"] = 42
assert list(validator.iter_errors(malformed_gameplay)), "malformed gameplay negative control accepted"
print(json.dumps({"status":"PASS", "actual_raw_observation":True, "missing_identity_rejected":True, "malformed_gameplay_rejected":True}))
`;
      const validator = spawn(process.env.CIVILIZATION_VALIDATION_PYTHON || "python3", ["-c", validatorCode], {
        env: { ...env, PYTHONDONTWRITEBYTECODE: "1" } as unknown as NodeJS.ProcessEnv, stdio: ["pipe", "pipe", "pipe"],
      });
      validator.stdin.end(JSON.stringify({ specs: resolve(process.env.CIVILIZATION_SPECS_PATH), observation: rawObservation }));
      let validated = "";
      let validationErrors = "";
      validator.stdout.on("data", chunk => { validated += chunk.toString(); });
      validator.stderr.on("data", chunk => { validationErrors += chunk.toString(); });
      const validationTimer = setTimeout(() => validator.kill("SIGKILL"), 10000);
      const validatedExit = await new Promise<number | null>((resolve, reject) => { validator.on("error", reject); validator.on("exit", resolve); });
      clearTimeout(validationTimer);
      expect(validatedExit, validationErrors.replaceAll(agent.access_token, "[local token redacted]")).toBe(0);
      report.schema_validation = JSON.parse(validated);
    }
    expect(report).toMatchObject({ ok: true });
    if (process.env.CIVILIZATION_SPECS_PATH) {
      expect(report.schema_validation).toMatchObject({ status: "PASS", actual_raw_observation: true, missing_identity_rejected: true, malformed_gameplay_rejected: true });
    } else {
      expect(report.schema_validation).toEqual({ status: "NOT_RUN" });
    }
    if (process.env.CIVILIZATION_ORIN_PATH) {
      expect(report.orin).toMatchObject({ scope_validated: true, wrong_genesis_rejected: true, missing_evidence_rejected: true });
      expect(missingIdentityObserved).toBe(true);
    }
    // ensure_in_world deliberately performs ENTER_WORLD then its compatibility OBSERVE.
    const baseCommands = ["OBSERVE", "ENTER_WORLD", "OBSERVE", "OBSERVE", "OBSERVE"];
    expect(commands.slice(0, baseCommands.length)).toEqual(baseCommands);
    expect(commands.slice(baseCommands.length)).toEqual(process.env.CIVILIZATION_ORIN_PATH ? ["OBSERVE", "OBSERVE", "OBSERVE"] : []);
    const schema = "noema.hosted-observation/1";
    expect(requestedSchemas.slice(0, baseCommands.length)).toEqual([schema, undefined, undefined, schema, schema]);
    expect(requestedSchemas.slice(baseCommands.length)).toEqual(process.env.CIVILIZATION_ORIN_PATH ? [schema, schema, schema] : []);
    expect(legacyIdentityLeaks).toEqual([]);
    expect(Object.keys((await h.persistedWorld())!.players)).toEqual([agent.player_id]);
    expect(h.calls.filter(c => c.path === "/command").every(c => c.name === WORLD)).toBe(true);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}, 30000);
