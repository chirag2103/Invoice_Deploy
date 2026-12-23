import { getDocument, PDFWorker } from 'pdfjs-dist';

export function openPdf(data) {
  const port = new Worker(new URL('./assistantPdfWorker.js', import.meta.url));
  const worker = new PDFWorker({ port });
  const loading = getDocument({
    data,
    worker,
    isEvalSupported: false,
    useSystemFonts: true,
    stopAtErrors: true,
  });
  return {
    promise: loading.promise,
    async destroy() {
      try {
        await loading.destroy();
      } finally {
        worker.destroy();
        port.terminate();
      }
    },
  };
}
