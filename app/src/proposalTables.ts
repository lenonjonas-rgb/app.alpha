import { proposalSearchKey } from "./assemblyImport";
import type { ProposalRow } from "./assemblyImport";

type Column = keyof ProposalRow;
const columns: Column[] = ["code", "description", "quantity"];
const aliases: Record<Column, RegExp> = {
  code: /^(codigo(?: (?:do )?(?:produto|equipamento))?|cod|sku|referencia|ref)$/,
  description: /^(descricao(?: (?:do )?(?:produto|equipamento))?|nome(?: (?:do )?(?:produto|equipamento))?|produto|equipamento|modelo)$/,
  quantity: /^(quantidade|quant|qtd|qtde|qty)$/,
};
export type Mapping = Record<Column, number>;
export type ProposalTable = { label: string; cells: string[][] };

export function detectColumns(row: string[]): Mapping {
  const keys = row.map(proposalSearchKey);
  return {
    code: keys.findIndex((key) => aliases.code.test(key)),
    description: keys.findIndex((key) => aliases.description.test(key)),
    quantity: keys.findIndex((key) => aliases.quantity.test(key)),
  };
}

export function tableDefaults(cells: string[][]) {
  for (const [index, row] of cells.entries()) {
    const mapping = detectColumns(row);
    if (mapping.code >= 0 && mapping.description >= 0) return { start: index + 2, mapping };
  }
  return { start: 1, mapping: { code: -1, description: -1, quantity: -1 } };
}

export function mappedRows(table: ProposalTable, mapping: Mapping, start: number): ProposalRow[] {
  if (!Number.isInteger(start) || start < 1 || start > table.cells.length)
    throw new Error("Informe a primeira linha de dados da tabela.");
  const selected = columns.map((column) => mapping[column]).filter((index) => index >= 0);
  if (mapping.code < 0 || mapping.description < 0 || new Set(selected).size !== selected.length)
    throw new Error("Mapeie código e descrição em colunas distintas.");
  return table.cells.slice(start - 1).flatMap((cells) => {
    const code = cells[mapping.code]?.trim() ?? "", description = cells[mapping.description]?.trim() ?? "";
    if ((!code && !description) || /^(sub)?total\b/.test(proposalSearchKey(code || description))) return [];
    return [{ code, description, quantity: mapping.quantity < 0 ? "1" : cells[mapping.quantity]?.trim() ?? "" }];
  });
}

function parseDelimited(text: string, separator: string) {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const endCell = () => { row.push(cell); cell = ""; };
  const endRow = () => { endCell(); if (row.some((value) => value.trim())) rows.push(row); row = []; };
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') { cell += '"'; index++; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && !cell) quoted = true;
    else if (char === separator) endCell();
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index++;
      endRow();
    } else cell += char;
  }
  if (quoted) throw new Error("CSV com aspas abertas. Confira o arquivo.");
  endRow();
  return rows;
}

export function parseProposalCsv(text: string) {
  text = text.replace(/^\uFEFF/, "");
  const declaration = /^sep=([;,\t])\r?\n/i.exec(text);
  if (declaration) return parseDelimited(text.slice(declaration[0].length), declaration[1]);
  const candidates = [";", "\t", ","].map((separator) => parseDelimited(text, separator));
  return candidates.find((candidate) => tableDefaults(candidate).mapping.code >= 0)
    ?? candidates.toSorted((a, b) => b.filter((row) => row.length >= 2).length - a.filter((row) => row.length >= 2).length)[0];
}

export type PositionedText = { x: number; y: number; text: string };
type Layout = { headers: PositionedText[]; fields: Mapping };

export function proposalTextLines<T extends PositionedText>(words: T[], tolerance: number) {
  const groups: T[][] = [];
  for (const word of words.toSorted((a, b) => a.y - b.y || a.x - b.x)) {
    const last = groups.at(-1);
    if (last && word.y - last[0].y <= tolerance) {
      if (!last.some((item) => item.text === word.text && Math.abs(item.x - word.x) <= tolerance)) last.push(word);
    } else groups.push([word]);
  }
  return groups.map((group) => group.sort((a, b) => a.x - b.x));
}

export function readPositionedProposal(words: PositionedText[], tolerance = 3, previous?: Layout, ocr = false) {
  const lines = proposalTextLines(words, tolerance);
  const anchors: { y: number; code: string; quantity: string; description: string[] }[] = [];
  let layout = previous, current: typeof anchors = [];
  let descriptions: { y: number; value: string }[] = [];
  function flush() {
    for (const description of descriptions) {
      const nearest = current.reduce<(typeof anchors)[number] | undefined>((best, row) =>
        !best || Math.abs(row.y - description.y) < Math.abs(best.y - description.y) ? row : best, undefined);
      if (nearest && Math.abs(nearest.y - description.y) <= tolerance * 10) nearest.description.push(description.value);
    }
    anchors.push(...current);
    current = [];
    descriptions = [];
  }
  for (const line of lines) {
    const fields = detectColumns(line.map((word) => word.text));
    if (fields.code >= 0 && fields.description >= 0 && fields.quantity >= 0) {
      flush();
      layout = { headers: line, fields };
      continue;
    }
    if (!layout) continue;
    const { headers, fields: mapped } = layout;
    const cells = headers.map(() => "");
    for (const word of line) {
      let index = 0;
      while (index < headers.length - 1 && word.x >= (headers[index].x + headers[index + 1].x) / 2) index++;
      cells[index] += (cells[index] ? " " : "") + word.text;
    }
    const code = cells[mapped.code], quantity = cells[mapped.quantity], description = cells[mapped.description];
    if (line.some((word) => /^(?:sub)?total\b/.test(proposalSearchKey(word.text)) || /^(?:produtos|vencimento)\s*:/i.test(word.text))) {
      flush();
      continue;
    }
    const validQuantity = /^\d+$/.test(quantity);
    const anchor = /^[\p{L}\d][\p{L}\d._/-]{0,99}$/u.test(code) &&
      (validQuantity || (ocr && /\d/.test(code) && !!description));
    if (anchor) current.push({ y: line[0].y, code, quantity: validQuantity ? quantity : "", description: [] });
    if (description && (!code || anchor))
      descriptions.push({ y: line[0].y, value: description });
  }
  flush();
  return {
    layout,
    rows: anchors.map((row): ProposalRow => ({ code: row.code, description: row.description.join(" "), quantity: row.quantity })),
    text: lines.map((line) => line.map((word) => word.text).join(" ")).join("\n"),
  };
}
