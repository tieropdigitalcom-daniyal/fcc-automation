export type Table = {
  headers: string[];
  rows: Record<string, string>[];
  lines: number[];
};
export const MAX_ROWS = 10000;
export function parseCsv(input: string, delimiter = ","): Table {
  if (Buffer.byteLength(input, "utf8") > 2 * 1024 * 1024)
    throw new Error("Each file is limited to 2 MB");
  const text = input.replace(/^\uFEFF/, "");
  if (!text.length || text.includes("\0"))
    throw new Error("Empty file or unsupported binary content");
  const records: string[][] = [],
    lines: number[] = [];
  let row: string[] = [],
    cell = "",
    quoted = false,
    closed = false,
    line = 1,
    start = 1;
  function pushCell() {
    row.push(cell);
    cell = "";
    closed = false;
  }
  function pushRow() {
    pushCell();
    if (row.some((x) => x !== "")) {
      records.push(row);
      lines.push(start);
    }
    row = [];
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else {
        cell += c;
        if (c === "\n") line++;
      }
    } else if (c === '"') {
      if (cell || closed) throw new Error("Unexpected quote at line " + line);
      quoted = true;
    } else if (c === delimiter) pushCell();
    else if (c === "\r" || c === "\n") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      pushRow();
      line++;
      start = line;
    } else {
      if (closed)
        throw new Error("Unexpected content after quote at line " + line);
      cell += c;
    }
  }
  if (quoted) throw new Error("Unclosed CSV quote");
  if (cell || row.length || closed) pushRow();
  const headers = records.shift();
  lines.shift();
  if (
    !headers?.length ||
    headers.some((h) => !h || h !== h.trim() || /[\r\n]/.test(h))
  )
    throw new Error("Headers must be nonempty and trimmed");
  if (new Set(headers).size !== headers.length)
    throw new Error("Duplicate CSV headers");
  if (records.length > MAX_ROWS)
    throw new Error("Maximum 10,000 rows per file");
  const rows = records.map((r, i) => {
    if (r.length !== headers.length)
      throw new Error("Column count differs at line " + lines[i]);
    return Object.fromEntries(headers.map((h, j) => [h, r[j]]));
  });
  return { headers, rows, lines };
}
export function csv(
  headers: string[],
  rows: Record<string, string>[],
  delimiter = ",",
): string {
  const quote = (v: string) =>
    /["\r\n]/.test(v) || v.includes(delimiter)
      ? '"' + v.replaceAll('"', '""') + '"'
      : v;
  return (
    [headers, ...rows.map((row) => headers.map((h) => row[h] ?? ""))]
      .map((r) => r.map(quote).join(delimiter))
      .join("\r\n") + "\r\n"
  );
}
/** Spreadsheet-facing reports only. Never change Oracle import values. */
export function safeReportCell(value: string): string {
  return /^[=+@\t\r]/.test(value) || /^-\D/.test(value) ? "'" + value : value;
}
