const PDF_PREFIX = "/pdfs/";

export function parsePdfKey(pathname: string): string | null {
  if (!pathname.startsWith(PDF_PREFIX)) return null;
  const raw = pathname.slice(PDF_PREFIX.length);
  if (raw.length === 0 || raw.length > 1024) return null;
  let key: string;
  try {
    key = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (key.length === 0 || key.length > 1024) return null;
  if (key.startsWith("/") || key.includes("\0") || key.includes("\\")) return null;
  const parts = key.split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) return null;
  if (!key.toLowerCase().endsWith(".pdf")) return null;
  return key;
}

export function pdfUrl(key: string): string {
  return `${PDF_PREFIX}${key.split("/").map((part) => encodeURIComponent(part)).join("/")}`;
}

export function contentDisposition(key: string): string {
  const filename = key.split("/").pop() ?? "document.pdf";
  const ascii = filename.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_");
  const fallback = ascii.toLowerCase().endsWith(".pdf") ? ascii : `${ascii}.pdf`;
  return `inline; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

// bytes=START- または bytes=START-END。複数範囲や suffix は対象外。
export function rangeStartsPastEnd(header: string | null, size: number): boolean {
  if (!header) return false;
  const match = /^bytes=(\d+)-(\d*)$/i.exec(header.trim());
  if (!match) return false;
  return Number(match[1]) >= size;
}

export function basename(key: string): string {
  const slash = key.lastIndexOf("/");
  return slash === -1 ? key : key.slice(slash + 1);
}
