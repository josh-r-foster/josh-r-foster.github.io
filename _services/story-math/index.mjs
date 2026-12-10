import { createHash } from "node:crypto";

const siteOrigin = "https://josh-r-foster.github.io";
const maxSaveLength = 1_500_000;
const headers = {
  "Access-Control-Allow-Origin": siteOrigin,
  "Access-Control-Allow-Methods": "GET, PUT, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff"
};

async function query(sql, params) {
  const connection = process.env.DATABASE_URL;
  const endpoint = new URL(`https://${new URL(connection).hostname}/sql`);
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Neon-Connection-String": connection
    },
    body: JSON.stringify({ query: sql, params: params.map(String) })
  });
  if (!response.ok) throw new Error(`Database request failed (${response.status})`);
  return (await response.json()).rows[0];
}

function json(body, status = 200) {
  return Response.json(body, { status, headers });
}

async function readSave(request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let body = "";
  let bytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maxSaveLength + 64) {
      await reader.cancel();
      return null;
    }
    body += decoder.decode(value, { stream: true });
  }
  try {
    return JSON.parse(body + decoder.decode());
  } catch {
    return null;
  }
}

export default {
  async fetch(request) {
    const origin = request.headers.get("origin");
    if (origin && origin !== siteOrigin) return json({ error: "Origin not allowed" }, 403);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (!["GET", "PUT"].includes(request.method)) return json({ error: "Method not allowed" }, 405);

    const token = request.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    if (!token) return json({ error: "A save key is required" }, 401);
    const id = createHash("sha256").update(token).digest("hex");

    try {
      if (request.method === "GET") {
        const saved = await query(
          "SELECT version, encrypted_save AS save FROM story_math.saves WHERE id = $1", [id]
        );
        return saved ? json({ version: Number(saved.version), save: saved.save }) : json({ error: "Save not found" }, 404);
      }

      const body = await readSave(request);
      if (!body || !Number.isInteger(body.version) || body.version < 0 || body.version >= 2147483647 ||
          typeof body.save !== "string" || body.save.length < 32 || body.save.length > maxSaveLength ||
          !/^[A-Za-z0-9_-]+$/.test(body.save)) {
        return json({ error: "Invalid save" }, 400);
      }
      const saved = body.version === 0
        ? await query(
            "INSERT INTO story_math.saves (id, encrypted_save) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING version",
            [id, body.save]
          )
        : await query(
            "UPDATE story_math.saves SET encrypted_save = $2, version = version + 1, updated_at = now() WHERE id = $1 AND version = $3 RETURNING version",
            [id, body.save, body.version]
          );
      return saved ? json({ version: Number(saved.version) }) : json({ error: "Save has changed" }, 409);
    } catch {
      return json({ error: "Progress service unavailable" }, 503);
    }
  }
};
