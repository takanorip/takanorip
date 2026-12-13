import {
  AnnotationMode,
  getDocument,
  GlobalWorkerOptions,
  InvalidPDFException,
  PasswordException,
  PasswordResponses,
  ResponseException,
  type PDFDocumentLoadingTask,
  type PDFDocumentProxy,
} from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  EventBus,
  FindState,
  LinkTarget,
  PDFFindController,
  PDFLinkService,
  PDFViewer,
} from "pdfjs-dist/web/pdf_viewer.mjs";
import "pdfjs-dist/web/pdf_viewer.css";
import { basename, pdfUrl } from "../pdf-key.ts";
import "./viewer.css";

GlobalWorkerOptions.workerSrc = workerUrl;

const STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4];
const narrow = window.matchMedia("(max-width: 760px)");
const uploadedFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "short",
  day: "numeric",
});

type PdfRecord = { key: string; size: number; uploaded: string };
type FitMode = "page-width" | "page-fit" | "custom";
type FindCount = { current: number; total: number };

const app = must<HTMLDivElement>("#app");
const docTitle = must<HTMLParagraphElement>("#docTitle");
const download = must<HTMLAnchorElement>("#download");
const fullscreenBtn = must<HTMLButtonElement>("#fullscreen");
const railToggle = must<HTMLButtonElement>("#railToggle");
const prevBtn = must<HTMLButtonElement>("#prev");
const nextBtn = must<HTMLButtonElement>("#next");
const pageInput = must<HTMLInputElement>("#pageNumber");
const pageCount = must<HTMLSpanElement>("#pageCount");
const zoomOut = must<HTMLButtonElement>("#zoomOut");
const zoomIn = must<HTMLButtonElement>("#zoomIn");
const zoomLabel = must<HTMLSpanElement>("#zoomLabel");
const fitWidth = must<HTMLButtonElement>("#fitWidth");
const fitPage = must<HTMLButtonElement>("#fitPage");
const rotateBtn = must<HTMLButtonElement>("#rotate");
const findForm = must<HTMLFormElement>("#findForm");
const findQuery = must<HTMLInputElement>("#findQuery");
const findNext = must<HTMLButtonElement>("#findNext");
const findPrev = must<HTMLButtonElement>("#findPrev");
const findStatus = must<HTMLSpanElement>("#findStatus");
const status = must<HTMLParagraphElement>("#status");
const backdrop = must<HTMLButtonElement>("#backdrop");
const fileList = must<HTMLUListElement>("#fileList");
const pagePane = must<HTMLElement>("#pagePane");
const thumbs = must<HTMLOListElement>("#thumbs");
const viewerContainer = must<HTMLDivElement>("#viewerContainer");
const viewerElement = must<HTMLDivElement>("#viewer");
const stageMessage = must<HTMLDivElement>("#stageMessage");
const passwordForm = must<HTMLFormElement>("#passwordForm");
const passwordText = must<HTMLParagraphElement>("#passwordText");
const passwordInput = must<HTMLInputElement>("#passwordInput");
const passwordCancel = must<HTMLButtonElement>("#passwordCancel");

const eventBus = new EventBus();
const linkService = new PDFLinkService({
  eventBus,
  externalLinkTarget: LinkTarget.BLANK,
  externalLinkRel: "noopener noreferrer",
});
const findController = new PDFFindController({ eventBus, linkService });
const viewer = new PDFViewer({
  container: viewerContainer,
  viewer: viewerElement,
  eventBus,
  linkService,
  findController,
  imageResourcesPath: "/pdfjs/images/",
});
linkService.setViewer(viewer);

let records: PdfRecord[] = [];
let currentKey: string | null = null;
let loadId = 0;
let currentTask: PDFDocumentLoadingTask | null = null;
let thumbAbort: AbortController | null = null;
let fitMode: FitMode = "page-width";
let customScale = 1;
let lastQuery = "";
let pendingPassword: ((password: string) => void) | null = null;
let passwordCancelled = false;

if (!document.fullscreenEnabled) fullscreenBtn.hidden = true;

eventBus.on("pagesinit", () => {
  const pdf = viewer.pdfDocument;
  if (!pdf) return;
  pageCount.textContent = String(viewer.pagesCount);
  pageInput.max = String(viewer.pagesCount);
  if (fitMode === "custom") viewer.currentScale = customScale;
  else viewer.currentScaleValue = fitMode;
  status.textContent = "";
  stageMessage.hidden = true;
  passwordForm.hidden = true;
  mountThumbs(pdf);
  syncNav();
});

eventBus.on("pagechanging", (evt: { pageNumber: number }) => {
  if (document.activeElement !== pageInput) pageInput.value = String(evt.pageNumber);
  markPage(evt.pageNumber);
  syncNav();
});

eventBus.on("scalechanging", (evt: { scale: number; presetValue?: string }) => {
  customScale = evt.scale;
  zoomLabel.textContent = `${Math.round(evt.scale * 100)}%`;
  if (evt.presetValue === "page-width" || evt.presetValue === "page-fit") fitMode = evt.presetValue;
  else fitMode = "custom";
  fitWidth.setAttribute("aria-pressed", String(fitMode === "page-width"));
  fitPage.setAttribute("aria-pressed", String(fitMode === "page-fit"));
  syncNav();
});

eventBus.on("updatefindcontrolstate", renderFindStatus);
eventBus.on("updatefindmatchescount", (evt: { matchesCount?: FindCount }) => {
  renderFindStatus({ state: FindState.FOUND, matchesCount: evt.matchesCount });
});

prevBtn.addEventListener("click", () => stepPage(-1));
nextBtn.addEventListener("click", () => stepPage(1));
zoomOut.addEventListener("click", () => zoomBy(-1));
zoomIn.addEventListener("click", () => zoomBy(1));
fitWidth.addEventListener("click", () => applyFit("page-width"));
fitPage.addEventListener("click", () => applyFit("page-fit"));
rotateBtn.addEventListener("click", () => {
  if (!viewer.pdfDocument) return;
  viewer.pagesRotation = (viewer.pagesRotation + 90) % 360;
  if (fitMode === "page-width" || fitMode === "page-fit") viewer.currentScaleValue = fitMode;
});
pageInput.addEventListener("change", () => {
  if (!viewer.pdfDocument) return;
  const value = Number(pageInput.value);
  if (!Number.isInteger(value)) return;
  viewer.currentPageNumber = Math.min(viewer.pagesCount, Math.max(1, value));
});
findForm.addEventListener("submit", (event) => {
  event.preventDefault();
  runFind(false);
});
findPrev.addEventListener("click", () => runFind(true));
railToggle.addEventListener("click", () => setRailClosed(!app.classList.contains("rail-closed")));
backdrop.addEventListener("click", () => setRailClosed(true));
fullscreenBtn.addEventListener("click", () => {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void app.requestFullscreen();
});
passwordForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const update = pendingPassword;
  pendingPassword = null;
  passwordForm.hidden = true;
  update?.(passwordInput.value);
});
passwordCancel.addEventListener("click", () => {
  passwordCancelled = true;
  pendingPassword = null;
  passwordForm.hidden = true;
  void currentTask?.destroy();
});
window.addEventListener("popstate", () => {
  void openKey(keyFromLocation());
});
window.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f") {
    if (findQuery.disabled) return;
    event.preventDefault();
    findQuery.focus();
    findQuery.select();
    return;
  }
  const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement;
  if (typing) return;
  if (event.key === "Escape") {
    setRailClosed(true);
    return;
  }
  if (!viewer.pdfDocument) return;
  if (event.key === "ArrowLeft") {
    event.preventDefault();
    stepPage(-1);
  } else if (event.key === "ArrowRight") {
    event.preventDefault();
    stepPage(1);
  } else if (event.key === "+" || event.key === "=") {
    event.preventDefault();
    zoomBy(1);
  } else if (event.key === "-") {
    event.preventDefault();
    zoomBy(-1);
  } else if (event.key === "0") {
    event.preventDefault();
    applyFit("page-width");
  }
});
narrow.addEventListener("change", () => {
  if (narrow.matches && currentKey) setRailClosed(true);
});

let resizeTimer = 0;
new ResizeObserver(() => {
  window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => {
    if (!viewer.pdfDocument) return;
    if (fitMode === "page-width" || fitMode === "page-fit") viewer.currentScaleValue = fitMode;
  }, 60);
}).observe(viewerContainer);

void loadList();
void openKey(keyFromLocation());

async function loadList(): Promise<void> {
  try {
    const response = await fetch("/api/pdfs");
    if (!response.ok) throw new Error(String(response.status));
    const body = (await response.json()) as { objects: PdfRecord[] };
    records = body.objects;
    renderFiles();
    if (!currentKey) showCatalogMessage(records.length === 0);
  } catch {
    fileList.replaceChildren(noteItem("一覧を取得できませんでした"));
  }
}

async function openKey(key: string | null): Promise<void> {
  const id = ++loadId;
  passwordCancelled = false;
  pendingPassword = null;
  passwordForm.hidden = true;
  lastQuery = "";
  findStatus.textContent = "";
  currentKey = key;
  thumbAbort?.abort();
  const previous = currentTask;
  currentTask = null;
  if (previous) void previous.destroy().catch(() => undefined);
  viewer.setDocument(null);
  linkService.setDocument(null);
  findController.setDocument(null as unknown as PDFDocumentProxy);
  thumbs.replaceChildren();
  pagePane.hidden = true;
  renderFiles();
  setDocumentTitle(key);
  app.classList.toggle("reading", key !== null);
  app.classList.toggle("catalog", key === null);
  if (key && narrow.matches) setRailClosed(true);
  if (!key) setRailClosed(false);
  syncNav();
  if (!key) {
    status.textContent = "";
    showCatalogMessage(records.length === 0);
    return;
  }

  status.textContent = "読み込み中";
  stageMessage.hidden = true;
  const loadingTask = getDocument({
    url: pdfUrl(key),
    cMapUrl: "/pdfjs/cmaps/",
    cMapPacked: true,
    standardFontDataUrl: "/pdfjs/standard_fonts/",
    wasmUrl: "/pdfjs/wasm/",
    iccUrl: "/pdfjs/iccs/",
    disableRange: false,
    disableStream: false,
  });
  currentTask = loadingTask;
  loadingTask.onPassword = (update: (password: string) => void, reason: number) => {
    if (id !== loadId) return;
    passwordText.textContent =
      reason === PasswordResponses.INCORRECT_PASSWORD
        ? "パスワードが違います"
        : "このPDFにはパスワードが必要です";
    passwordInput.value = "";
    passwordForm.hidden = false;
    pendingPassword = update;
    passwordInput.focus();
  };
  loadingTask.onProgress = ({ loaded, total }: { loaded: number; total: number }) => {
    if (id !== loadId) return;
    status.textContent = total > 0 ? `読み込み中 ${Math.round((loaded / total) * 100)}%` : "読み込み中";
  };

  try {
    const pdf = await loadingTask.promise;
    if (id !== loadId) {
      await loadingTask.destroy();
      return;
    }
    linkService.setDocument(pdf, null);
    findController.setDocument(pdf);
    viewer.setDocument(pdf);
  } catch (error) {
    if (id !== loadId) return;
    status.textContent = "";
    syncNav();
    showFailure(passwordCancelled ? "パスワード入力を取り消しました。" : describeError(error));
  }
}

function showKey(key: string): void {
  const url = new URL(location.href);
  url.searchParams.set("key", key);
  const next = `${url.pathname}${url.search}`;
  const current = `${location.pathname}${location.search}`;
  if (next !== current) history.pushState(null, "", next);
  void openKey(key);
}

function renderFiles(): void {
  fileList.replaceChildren();
  if (records.length === 0) {
    fileList.append(noteItem("PDFがありません"));
    return;
  }
  for (const record of records) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "file";
    button.dataset.key = record.key;
    if (record.key === currentKey) button.classList.add("is-current");
    const name = document.createElement("span");
    name.className = "file-name";
    name.textContent = basename(record.key);
    const key = document.createElement("span");
    key.className = "file-key";
    key.textContent = record.key;
    const meta = document.createElement("span");
    meta.className = "file-meta";
    meta.textContent = `${formatBytes(record.size)} · ${uploadedFormat.format(new Date(record.uploaded))}`;
    button.append(name, key, meta);
    button.addEventListener("click", () => showKey(record.key));
    item.append(button);
    fileList.append(item);
  }
}

function mountThumbs(pdf: PDFDocumentProxy): void {
  thumbAbort?.abort();
  const controller = new AbortController();
  thumbAbort = controller;
  thumbs.replaceChildren();
  pagePane.hidden = false;
  let active = 0;
  const queue: Array<() => Promise<void>> = [];
  const pump = () => {
    while (active < 2 && queue.length > 0) {
      const job = queue.shift();
      if (!job) return;
      active += 1;
      void job().finally(() => {
        active -= 1;
        if (!controller.signal.aborted) pump();
      });
    }
  };
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "thumb";
    button.dataset.page = String(pageNumber);
    button.setAttribute("aria-label", `ページ ${pageNumber}`);
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.textContent = String(pageNumber);
    button.append(canvas, label);
    button.addEventListener("click", () => {
      viewer.currentPageNumber = pageNumber;
      if (narrow.matches) setRailClosed(true);
    });
    item.append(button);
    thumbs.append(item);
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        queue.push(() => drawThumb(pdf, pageNumber, canvas, controller.signal));
        pump();
      },
      { root: thumbs },
    );
    observer.observe(button);
    controller.signal.addEventListener("abort", () => observer.disconnect());
  }
  markPage(viewer.currentPageNumber);
}

async function drawThumb(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  signal: AbortSignal,
): Promise<void> {
  if (signal.aborted) return;
  const page = await pdf.getPage(pageNumber);
  if (signal.aborted) return;
  const unscaled = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: 148 / unscaled.width });
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(viewport.width * ratio);
  canvas.height = Math.floor(viewport.height * ratio);
  await page.render({
    canvas,
    viewport,
    transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
    annotationMode: AnnotationMode.DISABLE,
  }).promise;
}

function markPage(pageNumber: number): void {
  for (const button of thumbs.querySelectorAll<HTMLButtonElement>(".thumb")) {
    const current = Number(button.dataset.page) === pageNumber;
    button.classList.toggle("is-current", current);
    if (current) button.setAttribute("aria-current", "true");
    else button.removeAttribute("aria-current");
  }
  const current = thumbs.querySelector<HTMLButtonElement>(".thumb.is-current");
  if (!current) return;
  const top = current.offsetTop;
  const bottom = top + current.offsetHeight;
  if (top < thumbs.scrollTop || bottom > thumbs.scrollTop + thumbs.clientHeight) {
    thumbs.scrollTop = Math.max(0, top - 8);
  }
}

function renderFindStatus(evt: { state?: number; matchesCount?: FindCount }): void {
  const total = evt.matchesCount?.total ?? 0;
  if (evt.state === FindState.NOT_FOUND) {
    findStatus.textContent = "該当なし";
    return;
  }
  if (total > 0) {
    findStatus.textContent = `${evt.matchesCount?.current ?? 0} / ${total}`;
    return;
  }
  findStatus.textContent = "検索中";
}

function runFind(previous: boolean): void {
  const query = findQuery.value.trim();
  if (!query) {
    eventBus.dispatch("findbarclose", { source: findForm });
    findStatus.textContent = "";
    lastQuery = "";
    return;
  }
  const again = query === lastQuery;
  lastQuery = query;
  eventBus.dispatch("find", {
    source: findForm,
    type: again ? "again" : "",
    query,
    phraseSearch: true,
    caseSensitive: false,
    entireWord: false,
    highlightAll: true,
    findPrevious: previous,
    matchDiacritics: false,
  });
}

function applyFit(mode: "page-width" | "page-fit"): void {
  fitMode = mode;
  if (viewer.pdfDocument) viewer.currentScaleValue = mode;
}

function zoomBy(direction: 1 | -1): void {
  if (!viewer.pdfDocument) return;
  const current = viewer.currentScale;
  const next =
    direction > 0
      ? (STEPS.find((step) => step > current + 0.01) ?? STEPS[STEPS.length - 1])
      : ([...STEPS].reverse().find((step) => step < current - 0.01) ?? STEPS[0]);
  if (next === undefined || Math.abs(next - current) < 0.01) return;
  fitMode = "custom";
  customScale = next;
  viewer.currentScale = next;
}

function stepPage(delta: number): void {
  if (!viewer.pdfDocument) return;
  viewer.currentPageNumber = Math.min(
    viewer.pagesCount,
    Math.max(1, viewer.currentPageNumber + delta),
  );
}

function syncNav(): void {
  const ready = Boolean(viewer.pdfDocument && currentKey);
  const page = ready ? viewer.currentPageNumber : 1;
  const total = ready ? viewer.pagesCount : 0;
  prevBtn.disabled = !ready || page <= 1;
  nextBtn.disabled = !ready || page >= total;
  pageInput.disabled = !ready;
  const scale = ready ? viewer.currentScale : 1;
  zoomOut.disabled = !ready || scale <= STEPS[0] + 0.01;
  zoomIn.disabled = !ready || scale >= STEPS[STEPS.length - 1] - 0.01;
  fitWidth.disabled = !ready;
  fitPage.disabled = !ready;
  rotateBtn.disabled = !ready;
  findQuery.disabled = !ready;
  findNext.disabled = !ready;
  findPrev.disabled = !ready;
  fullscreenBtn.disabled = !ready;
  if (!ready) {
    pageCount.textContent = "0";
    pageInput.value = "1";
    zoomLabel.textContent = "100%";
    download.removeAttribute("href");
    download.setAttribute("aria-disabled", "true");
    return;
  }
  download.href = pdfUrl(currentKey as string);
  download.download = basename(currentKey as string);
  download.setAttribute("aria-disabled", "false");
}

function setRailClosed(closed: boolean): void {
  app.classList.toggle("rail-closed", closed);
  railToggle.setAttribute("aria-expanded", String(!closed));
}

function setDocumentTitle(key: string | null): void {
  if (!key) {
    docTitle.textContent = "R2のPDF";
    docTitle.removeAttribute("title");
    document.title = "書類 — takanorip";
    return;
  }
  const name = basename(key);
  docTitle.textContent = name;
  docTitle.title = key;
  document.title = `${name} — 書類`;
}

function showCatalogMessage(empty: boolean): void {
  stageMessage.replaceChildren();
  const lead = document.createElement("p");
  lead.className = "stage-lead";
  if (empty) {
    lead.textContent = "バケットにPDFがありません。";
    const command = document.createElement("pre");
    command.textContent =
      "npx wrangler r2 object put takanorip-pdfs/slides/talk.pdf \\\n  --file talk.pdf --content-type application/pdf --remote";
    stageMessage.append(lead, command);
  } else {
    lead.textContent = "一覧からPDFを選ぶ。";
    const hint = document.createElement("p");
    hint.textContent = "共有するときは ?key= にオブジェクトキーを付けます。";
    stageMessage.append(lead, hint);
  }
  stageMessage.hidden = false;
}

function showFailure(message: string): void {
  stageMessage.replaceChildren();
  const lead = document.createElement("p");
  lead.className = "stage-lead";
  lead.textContent = message;
  stageMessage.append(lead);
  stageMessage.hidden = false;
}

function describeError(error: unknown): string {
  if (error instanceof ResponseException && error.status === 404) return "このキーはバケットにありません。";
  if (error instanceof InvalidPDFException) return "このファイルはPDFとして読めません。";
  if (error instanceof PasswordException) return "パスワードが必要です。";
  return "PDFを読み込めませんでした。";
}

function noteItem(text: string): HTMLLIElement {
  const item = document.createElement("li");
  item.className = "empty-note";
  item.textContent = text;
  return item;
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function keyFromLocation(): string | null {
  const key = new URLSearchParams(location.search).get("key");
  return key && key.length > 0 ? key : null;
}

function must<T extends Element>(selector: string): T {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error(`Missing ${selector}`);
  return node;
}
