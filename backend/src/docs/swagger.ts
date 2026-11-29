import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";

const openapiPath = path.join(__dirname, "..", "..", "openapi", "openapi.yaml");

export const openapiDocument = yaml.load(fs.readFileSync(openapiPath, "utf8")) as Record<string, unknown>;
