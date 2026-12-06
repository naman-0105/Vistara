import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const config = {
  root,
  port: Number(process.env.PORT || 4000),
  dataset: process.env.DATASET_PATH || path.join(root, "service-usage.json"),
  database: process.env.DB_PATH || path.join(root, "data", "vistara.sqlite"),
  production: process.env.NODE_ENV === "production",
};
