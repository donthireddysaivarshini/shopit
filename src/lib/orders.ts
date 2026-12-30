/**
 * Formula-safe CSV cell escaping (prevents Excel/Sheets formula injection via =, +, -, @, \t, \r).
 */
export function escapeCsvCell(raw: unknown): string {
  let str = raw === null || raw === undefined ? "" : String(raw);
  // A plain negative number is a value, not a formula.
  if (/^[=+\-@\t\r]/.test(str) && !/^-\d+(\.\d+)?$/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/** Yields a CSV file in pieces, so that every row fits into memory however many there are. */
export function csvStream(header: string[], pages: AsyncIterable<unknown[][]>): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const lines = (rows: unknown[][]) => encoder.encode(rows.map((r) => `${r.map(escapeCsvCell).join(",")}\n`).join(""));
  const source = pages[Symbol.asyncIterator]();
  return new ReadableStream({
    start: (controller) => controller.enqueue(lines([header])),
    async pull(controller) {
      const { done, value } = await source.next();
      if (done) controller.close();
      else if (value.length > 0) controller.enqueue(lines(value));
      else controller.enqueue(new Uint8Array());
    },
  });
}

export const csvResponse = (body: BodyInit, filename: string) =>
  new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "no-store" } });

export const rupees = (paise: number): string => (paise / 100).toFixed(2);
