/** Sérialisation et analyse CSV tolérantes (Excel français, Sheets, TSV collé). */

export function detectDelimiter(sample: string): string {
  const firstLine = sample.split(/\r?\n/).find((line) => line.trim().length > 0) ?? '';
  const counts: Record<string, number> = {
    ';': (firstLine.match(/;/g) ?? []).length,
    ',': (firstLine.match(/,/g) ?? []).length,
    '\t': (firstLine.match(/\t/g) ?? []).length,
    '|': (firstLine.match(/\|/g) ?? []).length,
  };
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0] || ',';
}

export function parseDelimited(text: string): { headers: string[]; rows: Record<string, string>[] } {
  let content = text.replace(/^\uFEFF/, '');
  const delimiter = detectDelimiter(content);
  const rows: string[][] = [];
  let field = '';
  let row: string[] = [];
  let inQuotes = false;

  for (let i = 0; i < content.length; i++) {
    const char = content[i];
    if (inQuotes) {
      if (char === '"') {
        if (content[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
    } else if (char === delimiter) {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (char === '\r') {
      // ignoré, géré par \n
    } else {
      field += char;
    }
  }
  row.push(field);
  if (row.some((cell) => cell.trim() !== '')) rows.push(row);

  if (rows.length === 0) return { headers: [], rows: [] };
  const headers = rows[0].map((h) => h.trim());
  const out: Record<string, string>[] = [];
  for (const cells of rows.slice(1)) {
    if (cells.every((cell) => cell.trim() === '')) continue;
    const record: Record<string, string> = {};
    headers.forEach((header, index) => {
      record[header] = (cells[index] ?? '').trim();
    });
    out.push(record);
  }
  return { headers, rows: out };
}

function escapeCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (/[";\n\r\t,]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** CSV séparé par point-virgule avec BOM : ouverture directe dans Excel et Google Sheets. */
export function toCsv(headers: string[], rows: Record<string, unknown>[]): string {
  const lines: string[] = [headers.join(';')];
  for (const row of rows) {
    lines.push(headers.map((header) => escapeCell(row[header])).join(';'));
  }
  return `\uFEFF${lines.join('\r\n')}`;
}
