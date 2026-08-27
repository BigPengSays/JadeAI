import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { extname, basename } from 'node:path';

/** Extract plain text from common resume file formats. */
export async function extractTextFromFile(filePath: string): Promise<string> {
  if (!existsSync(filePath)) {
    throw new Error(`File not found: ${filePath}`);
  }

  const ext = extname(filePath).toLowerCase();

  switch (ext) {
    case '.txt':
    case '.md':
    case '.markdown':
      return readFileSync(filePath, 'utf8');

    case '.json': {
      // JadeAI export JSON or parsed resume JSON — caller may prefer structured load.
      return readFileSync(filePath, 'utf8');
    }

    case '.docx':
      return extractDocx(filePath);

    case '.doc':
      return extractDocViaTextutil(filePath);

    case '.pdf':
      return extractPdf(filePath);

    case '.html':
    case '.htm':
      return stripHtml(readFileSync(filePath, 'utf8'));

    default:
      throw new Error(
        `Unsupported extension "${ext}". Supported: .txt .md .docx .doc .pdf .html .json`
      );
  }
}

function extractDocx(filePath: string): string {
  let xml: string;
  try {
    xml = execFileSync('unzip', ['-p', filePath, 'word/document.xml'], {
      encoding: 'utf8',
      maxBuffer: 20 * 1024 * 1024,
    });
  } catch {
    throw new Error(`Invalid .docx or unzip failed: ${filePath}`);
  }

  const withBreaks = xml
    .replace(/<\/w:p>/g, '\n')
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:br\/>/g, '\n');

  const text = withBreaks
    .replace(/<w:instrText[^>]*>[\s\S]*?<\/w:instrText>/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!text) {
    const matches = [...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]);
    return matches.join('').trim();
  }
  return text;
}

function extractDocViaTextutil(filePath: string): string {
  try {
    return execFileSync('textutil', ['-convert', 'txt', '-stdout', filePath], {
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
    }).trim();
  } catch {
    throw new Error(
      `Failed to read .doc file "${basename(filePath)}". On macOS install nothing extra (uses textutil); ` +
        `or convert to .docx/.txt first.`
    );
  }
}

async function extractPdf(filePath: string): Promise<string> {
  const buffer = readFileSync(filePath);
  try {
    const mupdf = await import('mupdf');
    const doc = mupdf.Document.openDocument(buffer, 'application/pdf');
    const parts: string[] = [];
    const pageCount = doc.countPages();
    for (let i = 0; i < pageCount; i++) {
      const page = doc.loadPage(i);
      parts.push(page.toStructuredText('preserve-whitespace').asText());
    }
    const text = parts.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    if (text.length < 20) {
      throw new Error('PDF has little extractable text (possibly scanned). Convert to .txt or use --ai.');
    }
    return text;
  } catch (e) {
    try {
      return execFileSync('pdftotext', ['-layout', filePath, '-'], {
        encoding: 'utf8',
        maxBuffer: 10 * 1024 * 1024,
      }).trim();
    } catch {
      throw e instanceof Error ? e : new Error(String(e));
    }
  }
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
