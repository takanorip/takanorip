import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const objects = [];

function add(body) {
  objects.push(body);
  return objects.length;
}

function stream(body) {
  const data = body.endsWith("\n") ? body : `${body}\n`;
  return `<< /Length ${Buffer.byteLength(data)} >>\nstream\n${data}endstream`;
}

const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
const page1 = add("");
const page2 = add("");
const page3 = add("");
const page4 = add("");
const pages = add(
  `<< /Type /Pages /Kids [${page1} 0 R ${page2} 0 R ${page3} 0 R ${page4} 0 R] /Count 4 >>`,
);
const catalog = add(`<< /Type /Catalog /Pages ${pages} 0 R >>`);

const content1 = add(
  stream(`q
0.769 0.361 0.149 rg
64 470 96 8 re
f
Q
BT
/F1 48 Tf
64 400 Td
(takanorip) Tj
/F1 20 Tf
0 -48 Td
(PDF preview sample) Tj
0 -64 Td
(Go to page 3) Tj
0 -36 Td
(https://takanorip.com) Tj
ET
`),
);
const content2 = add(
  stream(`BT
/F1 28 Tf
64 440 Td
(Alpha) Tj
/F1 16 Tf
0 -48 Td
(Alpha is the word to find in this sample.) Tj
0 -28 Td
(Page geometry stays 16:9, the same shape as a slide.) Tj
ET
`),
);
const content3 = add(
  stream(`BT
/F1 120 Tf
64 280 Td
(3) Tj
/F1 20 Tf
0 -80 Td
(Charlie) Tj
ET
`),
);
const content4 = add(
  stream(`BT
/F1 36 Tf
64 360 Td
(End of sample) Tj
/F1 16 Tf
0 -40 Td
(Use the next and previous controls to move between pages.) Tj
ET
`),
);
const goto = add(
  `<< /Type /Annot /Subtype /Link /Rect [64 284 230 310] /Border [0 0 0] /A << /Type /Action /S /GoTo /D [${page3} 0 R /Fit] >> >>`,
);
const uri = add(
  "<< /Type /Annot /Subtype /Link /Rect [64 248 360 274] /Border [0 0 0] /A << /Type /Action /S /URI /URI (https://takanorip.com) >> >>",
);

const pageBody = (contents, annots = "") =>
  `<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 960 540] /Contents ${contents} 0 R /Resources << /Font << /F1 ${font} 0 R >> >>${annots} >>`;

objects[page1 - 1] = pageBody(content1, ` /Annots [${goto} 0 R ${uri} 0 R]`);
objects[page2 - 1] = pageBody(content2);
objects[page3 - 1] = pageBody(content3);
objects[page4 - 1] = pageBody(content4);

const header = "%PDF-1.4\n";
const chunks = [header];
const offsets = [0];
let size = Buffer.byteLength(header);
for (let index = 0; index < objects.length; index++) {
  offsets.push(size);
  const piece = `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
  chunks.push(piece);
  size += Buffer.byteLength(piece);
}
const xrefAt = size;
let xref = `xref\n0 ${objects.length + 1}\n`;
xref += "0000000000 65535 f \n";
for (let index = 1; index <= objects.length; index++) {
  xref += `${String(offsets[index]).padStart(10, "0")} 00000 n \n`;
}
xref += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
chunks.push(xref);

const dest = join(dirname(fileURLToPath(import.meta.url)), "../fixtures/sample.pdf");
mkdirSync(dirname(dest), { recursive: true });
writeFileSync(dest, Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))));
console.log(dest);
