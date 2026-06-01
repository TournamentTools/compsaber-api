#!/usr/bin/env node
/**
 * Generates openapi.json from CompSaber Next.js route files + TypeScript types.
 *
 * Usage:
 *   npx tsx src/generate.ts [--compSaberPath <path>] [--out <path>]
 *
 * Defaults:
 *   --compSaberPath  ../CompSaber  (relative to this file's dir)
 *   --out            ./src/openapi.json
 */

import { readdirSync, readFileSync, writeFileSync, statSync } from "fs";
import { join, relative, dirname, resolve } from "path";
import { fileURLToPath } from "url";
import { createGenerator } from "ts-json-schema-generator";

const __dirname = dirname(fileURLToPath(import.meta.url));

// ── CLI args ─────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
function getArg(flag: string, fallback: string): string {
  const i = args.indexOf(flag);
  return i !== -1 && args[i + 1] ? args[i + 1]! : fallback;
}

const compSaberPath = resolve(
  __dirname,
  getArg("--compSaberPath", "../../CompSaber")
);
const outPath = resolve(__dirname, getArg("--out", "../src/openapi.json"));

console.log(`CompSaber path: ${compSaberPath}`);
console.log(`Output: ${outPath}`);

// ── Collect route files ───────────────────────────────────────────────────────
const apiRoot = join(compSaberPath, "app", "api");

function walkDir(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      results.push(...walkDir(full));
    } else if (entry === "route.ts") {
      results.push(full);
    }
  }
  return results;
}

const routeFiles = walkDir(apiRoot);
console.log(`Found ${routeFiles.length} route files`);

// ── Next.js path → OpenAPI path ───────────────────────────────────────────────
function toOpenApiPath(filePath: string): string {
  const rel = relative(apiRoot, dirname(filePath));
  const segments = rel.split(/[\\/]/);
  return (
    "/api/" +
    segments
      .map((seg) => seg.replace(/^\[(.+)\]$/, "{$1}"))
      .join("/")
  );
}

// ── Extract exported HTTP methods from source ─────────────────────────────────
const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"] as const;
type HttpMethod = (typeof HTTP_METHODS)[number];

function extractMethods(src: string): HttpMethod[] {
  return HTTP_METHODS.filter((m) => {
    // matches: export async function GET / export function GET / export { GET }
    return (
      new RegExp(`export\\s+(?:async\\s+)?function\\s+${m}\\b`).test(src) ||
      new RegExp(`export\\s+\\{[^}]*\\b${m}\\b[^}]*\\}`).test(src)
    );
  });
}

// ── Extract query params from searchParams usage ─────────────────────────────
function extractQueryParams(src: string): string[] {
  const params = new Set<string>();
  // searchParams.get("foo") or searchParams.get('foo')
  for (const m of src.matchAll(/searchParams\.get\(["'](\w+)["']\)/g)) {
    params.add(m[1]!);
  }
  // const { foo, bar } = Object.fromEntries(searchParams)  - skip, too loose
  return [...params];
}

// ── Detect auth requirement ───────────────────────────────────────────────────
function requiresAuth(src: string): boolean {
  return (
    src.includes("getSession") ||
    src.includes("session_token") ||
    src.includes("validateSession") ||
    src.includes("requireAuth")
  );
}

// ── Tag from path ─────────────────────────────────────────────────────────────
function deriveTag(openApiPath: string): string {
  const segments = openApiPath.split("/").filter(Boolean);
  // skip "api"
  const parts = segments.slice(1);

  if (parts[0] === "admin") return "Admin";
  if (parts[0] === "auth") return "Auth";
  if (parts[0] === "blog") return "Blog";
  if (parts[0] === "beatsaver") return "BeatSaver";
  if (parts[0] === "overlay") return "Overlay";
  if (parts[0] === "upload") return "Upload";
  if (parts[0] === "users") return "Users";
  if (parts[0] === "streamkey") return "Stream Keys";
  if (parts[0] === "staff" || parts[0] === "stats" || parts[0] === "site")
    return "Health";
  if (parts[0] === "tournaments") {
    if (parts.includes("map-pools")) return "Map Pools";
    if (parts.includes("hud") || parts.includes("hud-config") || parts.includes("overlay"))
      return "Overlay";
    if (parts.includes("matches")) {
      if (parts.includes("ta")) return "TournamentAssistant";
      return "Matches";
    }
    if (parts.includes("bracket")) return "Bracket";
    if (parts.includes("players")) return "Tournaments - Participation";
    if (parts.includes("invite")) return "Tournaments";
    if (parts.includes("sync-ta-roles")) return "TournamentAssistant";
    return "Tournaments";
  }
  return "Other";
}

// ── Summary for operation ─────────────────────────────────────────────────────
function deriveSummary(method: HttpMethod, openApiPath: string): string {
  const last = openApiPath.split("/").at(-1) ?? "";
  const isParam = last.startsWith("{");
  const resource = isParam
    ? openApiPath.split("/").at(-2) ?? ""
    : last;

  const verb: Record<HttpMethod, string> = {
    GET: isParam ? `Get ${resource}` : `List ${resource}`,
    POST: `Create ${resource}`,
    PUT: `Replace ${resource}`,
    PATCH: `Update ${resource}`,
    DELETE: `Delete ${resource}`,
    HEAD: `Head ${resource}`,
  };
  return verb[method];
}

// ── Build OpenAPI paths object ────────────────────────────────────────────────
type OAParam = {
  name: string;
  in: "path" | "query";
  required?: boolean;
  schema: { type: string };
  description?: string;
};

type OAOperation = {
  tags: string[];
  summary: string;
  security?: Array<Record<string, unknown[]>>;
  parameters?: OAParam[];
  requestBody?: unknown;
  responses: Record<string, unknown>;
};

const paths: Record<string, Record<string, OAOperation>> = {};

for (const file of routeFiles) {
  const openApiPath = toOpenApiPath(file);
  const src = readFileSync(file, "utf-8");
  const methods = extractMethods(src);
  if (methods.length === 0) continue;

  // path params from the path itself
  const pathParams: OAParam[] = [];
  for (const m of openApiPath.matchAll(/\{(\w+)\}/g)) {
    pathParams.push({
      name: m[1]!,
      in: "path",
      required: true,
      schema: { type: "string" },
    });
  }

  // query params from source
  const queryParamNames = extractQueryParams(src);

  const auth = requiresAuth(src);
  const tag = deriveTag(openApiPath);

  if (!paths[openApiPath]) paths[openApiPath] = {};

  for (const method of methods) {
    const params: OAParam[] = [...pathParams];

    if (method === "GET") {
      for (const qp of queryParamNames) {
        params.push({
          name: qp,
          in: "query",
          schema: { type: "string" },
        });
      }
    }

    const op: OAOperation = {
      tags: [tag],
      summary: deriveSummary(method, openApiPath),
      responses: {
        "200": { description: "OK" },
        "400": { description: "Bad request" },
        "401": { description: "Unauthorized" },
        "403": { description: "Forbidden" },
        "404": { description: "Not found" },
        "500": { description: "Internal server error" },
      },
    };

    if (params.length > 0) op.parameters = params;
    if (auth) op.security = [{ sessionCookie: [] }];
    if (method === "POST" || method === "PUT" || method === "PATCH") {
      op.requestBody = {
        content: {
          "application/json": {
            schema: { type: "object" },
          },
        },
      };
    }

    paths[openApiPath][method.toLowerCase()] = op;
  }
}

// ── Generate schemas from TypeScript types ────────────────────────────────────
const typesPath = join(compSaberPath, "types");
const TYPE_NAMES = [
  "User",
  "ProfileData",
  "Tournament",
  "TournamentPlayer",
  "TournamentPlayerExpanded",
  "MapPool",
  "MapPoolSong",
  "Match",
  "MatchPlayerData",
  "MatchScoreData",
  "MatchMapData",
  "BlogPost",
] as const;

const schemas: Record<string, unknown> = {
  Success: {
    type: "object",
    properties: { success: { type: "boolean" } },
  },
  Error: {
    type: "object",
    properties: { error: { type: "string" } },
  },
  Pagination: {
    type: "object",
    properties: {
      page: { type: "integer" },
      limit: { type: "integer" },
      total: { type: "integer" },
      totalPages: { type: "integer" },
    },
  },
};

// Type file -> type names exported from it (for generator entrypoint)
const typeFileMap: Record<string, string[]> = {
  "user.ts": ["User", "ProfileData"],
  "tournaments.ts": [
    "Tournament",
    "TournamentPlayer",
    "TournamentPlayerExpanded",
    "MapPool",
    "MapPoolSong",
  ],
  "matches.ts": ["Match", "MatchPlayerData", "MatchScoreData", "MatchMapData"],
  "blog.ts": ["BlogPost"],
};

for (const [file, typeNames] of Object.entries(typeFileMap)) {
  const tsFile = join(typesPath, file);
  for (const typeName of typeNames) {
    try {
      const generator = createGenerator({
        path: tsFile,
        tsconfig: join(compSaberPath, "tsconfig.json"),
        type: typeName,
        skipTypeCheck: true,
        expose: "export",
        jsDoc: "none",
        additionalProperties: false,
      });
      const schema = generator.createSchema(typeName);
      // Strip $schema, definitions - inline into our spec
      const def = schema.definitions?.[typeName] ?? schema;
      schemas[typeName] = def;
    } catch (e) {
      console.warn(`  warn: could not generate schema for ${typeName}: ${e}`);
      schemas[typeName] = { type: "object", description: `${typeName} (schema unavailable)` };
    }
  }
}

// ── Assemble final spec ────────────────────────────────────────────────────────
const spec = {
  openapi: "3.1.0",
  info: {
    title: "CompSaber API",
    version: "1.0.0",
    description:
      "REST API for CompSaber - Beat Saber tournament management platform.\n\n" +
      "## Authentication\n" +
      "Most endpoints require a session cookie (`session_token`) from Discord OAuth.\n" +
      "Some endpoints accept an `X-API-Key` header (overlay/external integrations).",
  },
  servers: [
    { url: "http://localhost:3000", description: "Local dev" },
    { url: "https://compsaber.com", description: "Production" },
  ],
  components: {
    securitySchemes: {
      sessionCookie: {
        type: "apiKey",
        in: "cookie",
        name: "session_token",
      },
      apiKey: {
        type: "apiKey",
        in: "header",
        name: "X-API-Key",
      },
    },
    schemas,
  },
  paths,
};

writeFileSync(outPath, JSON.stringify(spec, null, 2), "utf-8");
console.log(`\nWrote ${Object.keys(paths).length} paths to ${outPath}`);
