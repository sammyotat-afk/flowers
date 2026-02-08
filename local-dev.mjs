import http from "node:http";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { handleFlowers, handleGenerate } from "./shared/api.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = __dirname;
const port = Number(process.env.PORT || 5000);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

function loadDotEnv() {
  const envPath = path.join(rootDir, ".env");
  return fs.readFile(envPath, "utf8")
    .then((content) => {
      const out = {};
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#")) continue;
        const idx = line.indexOf("=");
        if (idx === -1) continue;
        const key = line.slice(0, idx).trim();
        let value = line.slice(idx + 1).trim();
        if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
          value = value.slice(1, -1);
        }
        out[key] = value;
      }
      return out;
    })
    .catch(() => ({}));
}

function safePathFromUrl(urlPath) {
  const decoded = decodeURIComponent(urlPath.split("?")[0]);
  if (decoded === "/") return path.join(rootDir, "index.html");
  const fullPath = path.join(rootDir, decoded.replace(/^\//, ""));
  if (!fullPath.startsWith(rootDir)) return null;
  return fullPath;
}

async function sendResponse(nodeRes, webRes) {
  const headersObj = Object.fromEntries(webRes.headers.entries());
  nodeRes.writeHead(webRes.status, headersObj);
  const bodyBuffer = Buffer.from(await webRes.arrayBuffer());
  nodeRes.end(bodyBuffer);
}

async function serveStatic(nodeReq, nodeRes) {
  const filePath = safePathFromUrl(nodeReq.url || "/");
  if (!filePath) {
    nodeRes.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
    nodeRes.end("Bad request");
    return;
  }

  try {
    const stat = await fs.stat(filePath);
    if (stat.isDirectory()) {
      nodeRes.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
      nodeRes.end("Forbidden");
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";
    const data = await fs.readFile(filePath);
    nodeRes.writeHead(200, { "content-type": contentType });
    nodeRes.end(data);
  } catch {
    nodeRes.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    nodeRes.end("Not found");
  }
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function createWebRequest(req) {
  const host = req.headers.host || `localhost:${port}`;
  const fullUrl = `http://${host}${req.url || "/"}`;
  const method = req.method || "GET";
  const headers = new Headers();

  for (const [k, v] of Object.entries(req.headers)) {
    if (Array.isArray(v)) {
      for (const item of v) headers.append(k, item);
    } else if (typeof v === "string") {
      headers.set(k, v);
    }
  }

  if (method === "GET" || method === "HEAD") {
    return new Request(fullUrl, { method, headers });
  }

  const body = await readBody(req);
  return new Request(fullUrl, { method, headers, body });
}

async function start() {
  const envFromFile = await loadDotEnv();
  const runtimeEnv = { ...envFromFile, ...process.env };

  const server = http.createServer(async (req, res) => {
    try {
      const url = req.url || "/";

      if (url.startsWith("/api/flowers")) {
        const webReq = await createWebRequest(req);
        const webRes = await handleFlowers(webReq, runtimeEnv);
        await sendResponse(res, webRes);
        return;
      }

      if (url.startsWith("/api/generate")) {
        const webReq = await createWebRequest(req);
        const webRes = await handleGenerate(webReq, runtimeEnv);
        await sendResponse(res, webRes);
        return;
      }

      await serveStatic(req, res);
    } catch (error) {
      res.writeHead(500, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: error instanceof Error ? error.message : "Unexpected server error" }));
    }
  });

  server.listen(port, () => {
    console.log(`Local server running at http://localhost:${port}`);
  });
}

start();
