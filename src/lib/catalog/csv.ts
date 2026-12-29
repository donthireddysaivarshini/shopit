/** Reads a CSV file as spreadsheets write it: quotes, commas and line breaks inside cells, and a BOM. */
export function parseCsv(text: string): { line: number; cells: string[] }[] {
  const input = text.replace(/^\uFEFF/, "");
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let rowLine = 1;

  const endRow = () => {
    cells.push(cell);
    if (cells.some((c) => c.trim() !== "")) rows.push({ line: rowLine, cells });
    cells = [];
    cell = "";
  };
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "\n") line++;
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (input[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (ch === ",") {
      cells.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && input[i + 1] === "\n") {
        i++;
        line++;
      }
      endRow();
      rowLine = line;
    } else cell += ch;
  }
  endRow();
  return rows;
}

/** Undoes the apostrophe that escapeCsvCell puts before a text that looks like a formula. */
export const unescapeCsvCell = (cell: string) => cell.trim().replace(/^'(?=[=+\-@])/, "");
