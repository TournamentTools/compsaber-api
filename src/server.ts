import express from "express";
import { apiReference } from "@scalar/express-api-reference";
import { readFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import yaml from "js-yaml";

const __dirname = dirname(fileURLToPath(import.meta.url));

function loadSpec(): { raw: string; parsed: Record<string, unknown> } {
  const jsonPath = join(__dirname, "openapi.json");
  const yamlPath = join(__dirname, "openapi.yaml");

  if (existsSync(jsonPath)) {
    const raw = readFileSync(jsonPath, "utf-8");
    return { raw, parsed: JSON.parse(raw) as Record<string, unknown> };
  }
  if (existsSync(yamlPath)) {
    const raw = readFileSync(yamlPath, "utf-8");
    return { raw, parsed: yaml.load(raw) as Record<string, unknown> };
  }
  throw new Error(
    "No spec found. Run `pnpm generate` to generate openapi.json first."
  );
}

const spec = loadSpec();
const app = express();
const PORT = process.env.PORT ?? 4000;

app.get("/openapi.json", (_req, res) => {
  res.json(spec.parsed);
});

app.use(
  "/",
  apiReference({
    title: "CompSaber API Reference",
    pageTitle: "CompSaber API Reference",
    favicon: "http://compsaber.com/favicon.ico",
    spec: { content: spec.raw },
    theme: "kepler",
    layout: "modern",
    hideDarkModeToggle: true,
    showOperationId: true,
    hideClientButton: false,
    showSidebar: true,
    showDeveloperTools: "localhost",
    operationTitleSource: "summary",
    persistAuth: false,
    telemetry: false,
    hideModels: false,
    documentDownloadType: "both",
    hideTestRequestButton: false,
    hideSearch: false,
    withDefaultFonts: true,
    defaultOpenFirstTag: true,
    defaultOpenAllTags: false,
    expandAllModelSections: false,
    expandAllResponses: false,
    orderSchemaPropertiesBy: "alpha",
    orderRequiredPropertiesFirst: true,
    agent: { disabled: true },
    customCss: `
      .scalar-powered-by,
      .generate-mcp-button,
      [data-testid="generate-mcp"],
      a[href*="scalar.com/mcp"],
      .scalar-mcp-layer,
      a[href="https://www.scalar.com"] { display: none !important; }

      :root {
        --scalar-color-1: #f0f4ff;
        --scalar-color-2: #a8b8d0;
        --scalar-color-3: #6b7c99;
        --scalar-color-accent: #4d90fe;

        --scalar-background-1: #0f0f0f;
        --scalar-background-2: #1a1a1a;
        --scalar-background-3: #252525;
        --scalar-background-accent: rgba(77, 144, 254, 0.12);

        --scalar-border-color: rgba(255, 255, 255, 0.08);

        --scalar-sidebar-background-1: #0f0f0f;
        --scalar-sidebar-color-1: #f0f4ff;
        --scalar-sidebar-color-2: #6b7c99;
        --scalar-sidebar-color-active: #4d90fe;
        --scalar-sidebar-background-active: rgba(77, 144, 254, 0.12);
        --scalar-sidebar-border-color: rgba(255, 255, 255, 0.06);

        --scalar-button-1: #4d90fe;
        --scalar-button-1-color: #ffffff;
        --scalar-button-1-hover: #6aa3ff;

        --scalar-color-green: #34d399;
        --scalar-color-red: #f87171;
        --scalar-color-yellow: #fbbf24;
        --scalar-color-blue: #4d90fe;
        --scalar-color-orange: #fb923c;
        --scalar-color-purple: #a78bfa;

        --scalar-font: Arial, Helvetica, sans-serif;
        --scalar-font-code: 'JetBrains Mono', 'Fira Code', monospace;

        --scalar-radius: 6px;
        --scalar-radius-lg: 10px;
      }

      .light-mode {
        --scalar-color-1: #f0f4ff;
        --scalar-color-2: #a8b8d0;
        --scalar-color-3: #6b7c99;
        --scalar-color-accent: #4d90fe;
        --scalar-background-1: #0f0f0f;
        --scalar-background-2: #1a1a1a;
        --scalar-background-3: #252525;
        --scalar-sidebar-background-1: #0f0f0f;
        --scalar-sidebar-color-1: #f0f4ff;
        --scalar-sidebar-color-2: #6b7c99;
        --scalar-sidebar-color-active: #4d90fe;
        --scalar-sidebar-background-active: rgba(77, 144, 254, 0.12);
      }

      .dark-mode {
        --scalar-color-1: #f0f4ff;
        --scalar-color-2: #a8b8d0;
        --scalar-background-1: #0f0f0f;
        --scalar-background-2: #1a1a1a;
        --scalar-background-3: #252525;
      }
    `,
  })
);

app.listen(PORT, () => {
  console.log(`CompSaber API docs running at http://localhost:${PORT}`);
});
