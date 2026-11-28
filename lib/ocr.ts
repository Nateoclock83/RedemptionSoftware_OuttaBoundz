// Reads a scanned invoice (PDF or photo) in the browser. pdf.js and Tesseract are
// loaded from a CDN the first time they're needed, so nothing extra is bundled.

const PDFJS_VERSION = "4.10.38"
const PDFJS_URL = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build/pdf.min.mjs`
const PDFJS_WORKER_URL = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build/pdf.worker.min.mjs`
const TESSERACT_URL = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js"

declare global {
  interface Window {
    Tesseract?: any
  }
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve()
    const s = document.createElement("script")
    s.src = src
    s.async = true
    s.onload = () => resolve()
    s.onerror = () => reject(new Error(`Could not load ${src}`))
    document.head.appendChild(s)
  })
}

async function pdfToCanvases(file: File, onStatus: (s: string) => void): Promise<HTMLCanvasElement[]> {
  const pdfjs: any = await import(/* webpackIgnore: true */ PDFJS_URL)
  pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise
  const canvases: HTMLCanvasElement[] = []
  for (let p = 1; p <= pdf.numPages; p++) {
    onStatus(`Opening page ${p} of ${pdf.numPages}…`)
    const page = await pdf.getPage(p)
    const viewport = page.getViewport({ scale: 4 }) // about 300 dpi, what OCR likes
    const canvas = document.createElement("canvas")
    canvas.width = viewport.width
    canvas.height = viewport.height
    await page.render({ canvasContext: canvas.getContext("2d")!, viewport }).promise
    canvases.push(canvas)
  }
  return canvases
}

/** Returns the invoice text, one printed line per line. */
export async function readInvoiceText(file: File, onStatus: (s: string) => void): Promise<string> {
  onStatus("Loading the reader…")
  await loadScript(TESSERACT_URL)
  const Tesseract = window.Tesseract
  if (!Tesseract) throw new Error("The text reader did not load. Check the internet connection.")

  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")
  const images: (HTMLCanvasElement | File)[] = isPdf ? await pdfToCanvases(file, onStatus) : [file]

  const worker = await Tesseract.createWorker("eng")
  try {
    // "One uniform block of text" keeps each invoice row on one line.
    await worker.setParameters({ tessedit_pageseg_mode: "6" })
    const pages: string[] = []
    for (let i = 0; i < images.length; i++) {
      onStatus(`Reading page ${i + 1} of ${images.length}…`)
      const { data } = await worker.recognize(images[i])
      pages.push(data.text)
    }
    return pages.join("\n")
  } finally {
    await worker.terminate()
  }
}
