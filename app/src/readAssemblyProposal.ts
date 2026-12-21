import { parseProposalCsv, proposalTextLines, readPositionedProposal } from "./proposalTables";
import type { PositionedText, ProposalTable } from "./proposalTables";

type ReadResult = { tables: ProposalTable[]; text: string; documentText?: boolean };
const maxBytes = 25 * 1024 * 1024;
const allowed = /\.(csv|xlsx|pdf|png|jpe?g|webp)$/i;

async function createLocalOcr() {
  const [{ createWorker, OEM, PSM }, { default: workerPath }, { default: corePath }, { default: languagePath }] = await Promise.all([
    import("tesseract.js"),
    import("tesseract.js/dist/worker.min.js?url"),
    import("tesseract.js-core/tesseract-core-lstm.wasm.js?url"),
    import("@tesseract.js-data/por/4.0.0_best_int/por.traineddata.gz?url"),
  ]);
  const langPath = new URL(".", new URL(languagePath, location.href)).href;
  const worker = await new Promise<Awaited<ReturnType<typeof createWorker>>>((resolve, reject) => {
    void createWorker("por", OEM.LSTM_ONLY, {
      workerPath, corePath, langPath, workerBlobURL: false, cacheMethod: "none",
      errorHandler: (error: unknown) => reject(new Error(`Falha no reconhecimento de texto: ${String(error)}`)),
    }).then(resolve, reject);
  });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
  } catch (cause) {
    await worker.terminate();
    throw cause;
  }
  return {
    async read(image: File | HTMLCanvasElement) {
      const { data } = await worker.recognize(image, {}, { text: true, tsv: true });
      const words = (data.tsv ?? "").split("\n").slice(1).flatMap((line): (PositionedText & { end: number; height: number })[] => {
        const [level, , , , , , left, top, width, height, , text] = line.split("\t");
        return level === "5" && text?.trim()
          ? [{ x: Number(left), y: Number(top) + Number(height) / 2, end: Number(left) + Number(width), height: Number(height), text: text.trim() }]
          : [];
      });
      const tolerance = Math.max(4, Math.round(words.map((word) => word.height).sort((a, b) => a - b)[Math.floor(words.length / 2)] / 2) || 4);
      const grouped = proposalTextLines(words, tolerance);
      const cells = grouped.flatMap((line) => {
        const result: PositionedText[] = [];
        let lastEnd = -Infinity;
        for (const word of line) {
          const previous = result.at(-1);
          if (previous && word.x - lastEnd < tolerance * 1.5) previous.text += ` ${word.text}`;
          else result.push({ ...word, y: line[0].y });
          lastEnd = word.end;
        }
        return result;
      });
      return { cells, tolerance, text: data.text };
    },
    close: () => worker.terminate(),
  };
}

function positionedTable(label: string, rows: { code: string; description: string; quantity: string }[]): ProposalTable[] {
  return rows.length ? [{ label, cells: [["Código", "Descrição", "Quantidade"], ...rows.map((row) => [row.code, row.description, row.quantity])] }] : [];
}

export async function readAssemblyProposal(file: File, forceOcr: boolean, progress: (label: string) => void): Promise<ReadResult> {
  if (!allowed.test(file.name)) throw new Error("Use PDF, XLSX, CSV ou imagem PNG, JPG ou WebP.");
  if (file.size === 0 || file.size > maxBytes) throw new Error("O arquivo deve ter entre 1 byte e 25 MB.");
  if (/\.csv$/i.test(file.name)) {
    const bytes = await file.arrayBuffer();
    const utf8 = new TextDecoder().decode(bytes);
    const text = utf8.includes("\uFFFD") ? new TextDecoder("windows-1252").decode(bytes) : utf8;
    return { text, tables: [{ label: file.name, cells: parseProposalCsv(text) }] };
  }
  if (/\.xlsx$/i.test(file.name)) {
    const { default: readXlsx } = await import("read-excel-file/browser");
    const sheets = await readXlsx(file);
    const tables = sheets.map(({ sheet, data }) => ({ label: `${file.name} · ${sheet}`,
      cells: data.map((row) => row.map((cell) => cell === null ? "" : String(cell))) }));
    return { tables, text: tables.flatMap(({ cells }) => cells.slice(0, 20).map((row) => row.join(" "))).join("\n") };
  }

  let ocr: Awaited<ReturnType<typeof createLocalOcr>> | undefined;
  const recognize = async (input: File | HTMLCanvasElement) => {
    ocr ??= await createLocalOcr();
    return ocr.read(input);
  };
  try {
    if (!/\.pdf$/i.test(file.name)) {
      const recognized = await recognize(file);
      const { rows } = readPositionedProposal(recognized.cells, recognized.tolerance, undefined, true);
      return { text: recognized.text, tables: positionedTable(file.name, rows), documentText: true };
    }

    const [pdfjs, { default: workerUrl }] = await Promise.all([
      import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
    ]);
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
    const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
    try {
      const pdf = await task.promise;
      if (pdf.numPages > 40) throw new Error("Divida o PDF em arquivos com até 40 páginas.");
      const rows = [], text = [];
      let layout: ReturnType<typeof readPositionedProposal>["layout"];
      let ocrLayout: typeof layout;
      for (let index = 1; index <= pdf.numPages; index++) {
        progress(`Lendo ${file.name} — página ${index} de ${pdf.numPages}`);
        const page = await pdf.getPage(index);
        const content = await page.getTextContent();
        const words = content.items.flatMap((item) => "str" in item && item.str.trim()
          ? [{ x: item.transform[4], y: -item.transform[5], text: item.str.trim() }] : []);
        if (forceOcr || words.length < 5) {
          const base = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: Math.min(3, 2400 / Math.max(base.width, base.height)) });
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          try {
            await page.render({ canvas, viewport }).promise;
            const result = await recognize(canvas);
            const parsed = readPositionedProposal(result.cells, result.tolerance, ocrLayout, true);
            ocrLayout = parsed.layout;
            rows.push(...parsed.rows);
            text.push(result.text);
          } finally {
            canvas.width = canvas.height = 0;
          }
        } else {
          const parsed = readPositionedProposal(words, 3, layout);
          layout = parsed.layout;
          rows.push(...parsed.rows);
          text.push(parsed.text);
        }
        page.cleanup();
      }
      return { text: text.join("\n"), tables: positionedTable(file.name, rows), documentText: true };
    } finally {
      await task.destroy();
    }
  } finally {
    await ocr?.close();
  }
}
