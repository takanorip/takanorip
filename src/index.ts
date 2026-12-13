import { contentDisposition, parsePdfKey, rangeStartsPastEnd } from "./pdf-key.ts";

const RANGE_ERROR = "(10039)";

type PdfRecord = {
  key: string;
  size: number;
  uploaded: string;
};

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    try {
      if (url.pathname === "/api/pdfs") return listPdfs(request, env.PDFS);
      if (url.pathname.startsWith("/pdfs/")) return servePdf(request, env.PDFS, url.pathname);
      return new Response("Not Found", { status: 404 });
    } catch (error) {
      console.error(
        JSON.stringify({
          event: "pdf_request_failed",
          method: request.method,
          path: url.pathname,
          message: error instanceof Error ? error.message : "unknown",
        }),
      );
      return new Response("Internal Error", { status: 500 });
    }
  },
} satisfies ExportedHandler<Env>;

// バケットは公開ドキュメント置き場。読み取りは .pdf だけ。書き込みは wrangler 経由。
async function listPdfs(request: Request, bucket: R2Bucket): Promise<Response> {
  if (request.method !== "GET") {
    return new Response("Method Not Allowed", { status: 405, headers: { allow: "GET" } });
  }
  const objects: PdfRecord[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page++) {
    const listed = await bucket.list({ cursor, limit: 1000 });
    for (const object of listed.objects) {
      if (!object.key.toLowerCase().endsWith(".pdf")) continue;
      if (object.key.split("/").some((part) => part === "" || part === "." || part === "..")) continue;
      objects.push({
        key: object.key,
        size: object.size,
        uploaded: object.uploaded.toISOString(),
      });
    }
    if (!listed.truncated) break;
    cursor = listed.cursor;
  }
  return Response.json(
    { objects },
    { headers: { "cache-control": "no-store" } },
  );
}

async function servePdf(request: Request, bucket: R2Bucket, pathname: string): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { allow: "GET, HEAD" },
    });
  }
  const key = parsePdfKey(pathname);
  if (key === null) return new Response("PDFが見つかりません", { status: 404 });

  if (request.method === "HEAD") {
    const head = await bucket.head(key);
    if (head === null) return new Response(null, { status: 404 });
    const headers = objectHeaders(head);
    headers.set("content-length", String(head.size));
    return new Response(null, { headers });
  }

  // If-Range があるときは Range を無視する。R2 の ranged read の推奨に合わせる。
  const range = request.headers.has("if-range") ? undefined : request.headers;
  let object: R2Object | R2ObjectBody | null;
  try {
    object = await bucket.get(key, { onlyIf: request.headers, range });
  } catch (error) {
    if (error instanceof Error && error.message.endsWith(RANGE_ERROR)) {
      const head = await bucket.head(key);
      if (head === null) return new Response("PDFが見つかりません", { status: 404 });
      return new Response("Range Not Satisfiable", {
        status: 416,
        headers: { "content-range": `bytes */${head.size}` },
      });
    }
    throw error;
  }

  if (object === null) return new Response("PDFが見つかりません", { status: 404 });
  const headers = objectHeaders(object);
  if (!("body" in object)) return new Response(null, { status: 304, headers });

  // ローカルの R2 は範囲外でも例外にせず全文を返す。本番の (10039) と揃えて 416 にする。
  if (rangeStartsPastEnd(request.headers.get("range"), object.size)) {
    await object.body.cancel();
    return new Response("Range Not Satisfiable", {
      status: 416,
      headers: { "content-range": `bytes */${object.size}` },
    });
  }

  const spanned = object.range;
  if (
    spanned &&
    "offset" in spanned &&
    typeof spanned.offset === "number" &&
    typeof spanned.length === "number" &&
    spanned.length > 0 &&
    spanned.length < object.size
  ) {
    const end = spanned.offset + spanned.length - 1;
    headers.set("content-range", `bytes ${spanned.offset}-${end}/${object.size}`);
    headers.set("content-length", String(spanned.length));
    return new Response(object.body, { status: 206, headers });
  }

  headers.set("content-length", String(object.size));
  return new Response(object.body, { headers });
}

function objectHeaders(object: R2Object): Headers {
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag);
  headers.set("accept-ranges", "bytes");
  headers.set("content-type", "application/pdf");
  headers.set("content-disposition", contentDisposition(object.key));
  headers.set("x-content-type-options", "nosniff");
  headers.set("cache-control", "public, max-age=300");
  return headers;
}
