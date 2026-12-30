/**
 * Small PDF writer without a library: A4 pages with the built-in Helvetica fonts. These fonts have
 * no rupee sign and no Indian scripts, so amounts are written "Rs." and other letters become "?".
 */
const W = 595;
const H = 842;
const MARGIN = 40;

/** Widths of the signs 32 to 126 in thousandths of the font size (Adobe font metrics). */
const REGULAR = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];

const clean = (text: string) => text.replaceAll("₹", "Rs. ").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/\s/g, " ").replace(/[^\x20-\x7E]/gu, "?");
const widthOf = (text: string, size: number, bold: boolean) => [...text].reduce((sum, c) => sum + (bold ? BOLD : REGULAR)[c.charCodeAt(0) - 32], 0) * (size / 1000);

type TextOptions = { size?: number; bold?: boolean; align?: "left" | "right" };

export class PdfPage {
  private pages: string[][] = [[]];
  /** Distance from the top of the page. */
  y = MARGIN;
  readonly left = MARGIN;
  readonly right = W - MARGIN;

  private get ops() {
    return this.pages[this.pages.length - 1];
  }

  text(x: number, raw: string, { size = 9, bold = false, align = "left" }: TextOptions = {}): this {
    const text = clean(raw);
    const start = align === "right" ? x - widthOf(text, size, bold) : x;
    this.ops.push(`BT /${bold ? "F2" : "F1"} ${size} Tf ${start.toFixed(2)} ${(H - this.y - size).toFixed(2)} Td (${text.replace(/[\\()]/g, "\\$&")}) Tj ET`);
    return this;
  }

  line(): this {
    this.ops.push(`0.6 w ${this.left} ${(H - this.y).toFixed(2)} m ${this.right} ${(H - this.y).toFixed(2)} l S`);
    return this;
  }

  down(points: number): this {
    this.y += points;
    return this;
  }

  /** Starts a new page when the space is not there. True: a new page was started. */
  need(points: number): boolean {
    if (this.y + points <= H - MARGIN) return false;
    this.pages.push([]);
    this.y = MARGIN;
    return true;
  }

  /** Breaks a text between words, and inside a word that is too long. */
  wrap(raw: string, width: number, size = 9, bold = false): string[] {
    const lines: string[] = [];
    let line = "";
    for (const word of clean(raw).split(" ")) {
      let rest = word;
      if (line && widthOf(`${line} ${rest}`, size, bold) <= width) {
        line = `${line} ${rest}`;
        continue;
      }
      if (line) lines.push(line);
      while (widthOf(rest, size, bold) > width) {
        let cut = rest.length - 1;
        while (cut > 1 && widthOf(rest.slice(0, cut), size, bold) > width) cut -= 1;
        lines.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      line = rest;
    }
    return [...lines, line].filter((l, i) => l !== "" || i === 0);
  }

  paragraph(x: number, raw: string, width: number, options: TextOptions = {}): this {
    for (const line of this.wrap(raw, width, options.size, options.bold)) this.text(x, line, options).down((options.size ?? 9) + 3);
    return this;
  }

  toBuffer(): Buffer {
    const total = this.pages.length;
    const kids = this.pages.map((_, i) => `${5 + i * 2} 0 R`).join(" ");
    const objects = [
      "<< /Type /Catalog /Pages 2 0 R >>",
      `<< /Type /Pages /Kids [${kids}] /Count ${total} >>`,
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
      ...this.pages.flatMap((ops, i) => {
        const stream = [...ops, ...(total > 1 ? [`BT /F1 8 Tf ${W - MARGIN - 50} 24 Td (Page ${i + 1} of ${total}) Tj ET`] : [])].join("\n");
        return [
          `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents ${6 + i * 2} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> >>`,
          `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
        ];
      }),
    ];
    let body = "%PDF-1.4\n";
    const offsets = objects.map((object, i) => {
      const at = body.length;
      body += `${i + 1} 0 obj\n${object}\nendobj\n`;
      return at;
    });
    const xref = offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
    return Buffer.from(`${body}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${body.length}\n%%EOF\n`, "latin1");
  }
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function words(n: number): string {
  if (n < 20) return ONES[n];
  if (n < 100) return `${TENS[Math.floor(n / 10)]} ${ONES[n % 10]}`.trim();
  for (const [size, name] of [[10_000_000, "Crore"], [100_000, "Lakh"], [1000, "Thousand"], [100, "Hundred"]] as const) {
    if (n >= size) return `${words(Math.floor(n / size))} ${name} ${words(n % size)}`.trim();
  }
  return "";
}

/** 12345050 paise: "Rupees One Lakh Twenty Three Thousand Four Hundred Fifty and Fifty Paise Only". */
export function amountInWords(paise: number): string {
  const rest = paise % 100;
  return `Rupees ${words(Math.floor(paise / 100)) || "Zero"}${rest > 0 ? ` and ${words(rest)} Paise` : ""} Only`;
}
