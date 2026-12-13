import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { contentDisposition, parsePdfKey, pdfUrl, rangeStartsPastEnd } from "./pdf-key.ts";

describe("parsePdfKey", () => {
  it("accepts a nested pdf key", () => {
    assert.equal(parsePdfKey("/pdfs/presentations/sample.pdf"), "presentations/sample.pdf");
  });

  it("decodes a Japanese key", () => {
    assert.equal(
      parsePdfKey("/pdfs/presentations/%E3%82%B5%E3%83%B3%E3%83%97%E3%83%AB.pdf"),
      "presentations/サンプル.pdf",
    );
  });

  it("rejects traversal after percent-decoding", () => {
    assert.equal(parsePdfKey("/pdfs/%2e%2e%2fsecret.pdf"), null);
    assert.equal(parsePdfKey("/pdfs/presentations%2f..%2fsecret.pdf"), null);
    assert.equal(parsePdfKey("/pdfs/..%2Fsecret.pdf"), null);
  });

  it("rejects non-pdf keys and empty segments", () => {
    assert.equal(parsePdfKey("/pdfs/notes.txt"), null);
    assert.equal(parsePdfKey("/pdfs/a//b.pdf"), null);
    assert.equal(parsePdfKey("/pdfs/"), null);
    assert.equal(parsePdfKey("/other/file.pdf"), null);
  });

  it("accepts an uppercase extension", () => {
    assert.equal(parsePdfKey("/pdfs/Talk.PDF"), "Talk.PDF");
  });
});

describe("pdfUrl", () => {
  it("encodes each segment and keeps slashes", () => {
    assert.equal(
      pdfUrl("presentations/サンプル.pdf"),
      "/pdfs/presentations/%E3%82%B5%E3%83%B3%E3%83%97%E3%83%AB.pdf",
    );
  });
});

describe("rangeStartsPastEnd", () => {
  it("flags an offset at or beyond the object", () => {
    assert.equal(rangeStartsPastEnd("bytes=5000-5010", 2118), true);
    assert.equal(rangeStartsPastEnd("bytes=2118-", 2118), true);
  });

  it("allows a range inside the object and ignores other forms", () => {
    assert.equal(rangeStartsPastEnd("bytes=0-15", 2118), false);
    assert.equal(rangeStartsPastEnd("bytes=2100-2117", 2118), false);
    assert.equal(rangeStartsPastEnd("bytes=-500", 2118), false);
    assert.equal(rangeStartsPastEnd("bytes=0-1,2-3", 2118), false);
    assert.equal(rangeStartsPastEnd(null, 2118), false);
  });
});

describe("contentDisposition", () => {
  it("keeps the file inline and carries a UTF-8 filename", () => {
    const value = contentDisposition("presentations/サンプル.pdf");
    assert.match(value, /^inline;/);
    assert.match(value, /filename="____\.pdf"/);
    assert.match(value, /filename\*=UTF-8''%E3%82%B5%E3%83%B3%E3%83%97%E3%83%AB\.pdf/);
  });
});
