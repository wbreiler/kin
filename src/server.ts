import { networkInterfaces } from "node:os";
import { getDb } from "./db/database";
import { MAX_UPLOAD_BYTES } from "./storage/uploads";
import { protectedApp } from "./web/app";

// Initialize database and data directories on startup
getDb();

const app = protectedApp(
  process.env.KIN_OWNER_PASSWORD,
  process.env.KIN_FAMILY_PASSWORD,
  process.env.KIN_MCP_TOKEN,
);

const hostname = process.env.KIN_HOST || "127.0.0.1";
const port = Number(process.env.PORT || 3000);
if (import.meta.main) {
  console.log(`Kin web app running at http://localhost:${port}`);
  if (hostname === "0.0.0.0") {
    for (const address of Object.values(networkInterfaces()).flat()) {
      if (address?.family === "IPv4" && !address.internal)
        console.log(`On your network: http://${address.address}:${port}`);
    }
  }
}

export default {
  hostname,
  port,
  // Room for several attachments of the largest size in one submission.
  maxRequestBodySize: 4 * MAX_UPLOAD_BYTES,
  fetch: app.fetch,
};
