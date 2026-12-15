/**
 * Pure-TypeScript PDF Validation & Text Extraction
 *
 * Works across React Native, Web, Node.js, and Deno (Supabase Edge Functions)
 * without requiring native binary PDF bindings.
 * Supports:
 * - Magic-byte %PDF- validation & encrypted PDF detection
 * - Uncompressed PDF text objects (BT ... ET, Tj, TJ)
 * - Decompression of FlateDecode streams when DecompressionStream (Web/Deno)
 *   or Node zlib is available
 */

export interface PdfExtractionResult {
  valid: boolean;
  error?: string;
  textLines: string[];
  pageCountEstimate: number;
}

export function validatePdfBytes(bytes: Uint8Array, fileName: string): { valid: boolean; error?: string } {
  if (!fileName.toLowerCase().endsWith('.pdf')) {
    return {
      valid: false,
      error: 'Only PDF bank statements are supported right now. Please select a .pdf file.',
    };
  }
  if (!bytes || bytes.length < 16) {
    return {
      valid: false,
      error: 'The selected file is empty or too small to be a valid PDF statement.',
    };
  }
  const maxBytes = 15 * 1024 * 1024;
  if (bytes.length > maxBytes) {
    return {
      valid: false,
      error: 'This PDF exceeds the 15 MB upload limit. Try exporting a shorter date range.',
    };
  }

  // Allow up to 1024 leading bytes before %PDF- per PDF spec
  const headerSlice = decodeLatin1(bytes.subarray(0, Math.min(bytes.length, 1024)));
  if (!headerSlice.includes('%PDF-')) {
    return {
      valid: false,
      error: 'This file does not appear to be a valid PDF document (%PDF- header missing).',
    };
  }

  return { valid: true };
}

function decodeLatin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

async function tryInflateFlate(compressed: Uint8Array): Promise<Uint8Array | null> {
  // 1. Web / Deno / modern runtime DecompressionStream
  const GlobalDS = (globalThis as unknown as {
    DecompressionStream?: new (format: string) => {
      writable: WritableStream<Uint8Array>;
      readable: ReadableStream<Uint8Array>;
    };
  }).DecompressionStream;

  if (typeof GlobalDS === 'function') {
    for (const format of ['deflate', 'deflate-raw']) {
      try {
        const ds = new GlobalDS(format);
        const writer = ds.writable.getWriter();
        await writer.write(compressed);
        await writer.close();
        const reader = ds.readable.getReader();
        const chunks: Uint8Array[] = [];
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) chunks.push(value);
        }
        const total = chunks.reduce((acc, c) => acc + c.length, 0);
        const merged = new Uint8Array(total);
        let offset = 0;
        for (const chunk of chunks) {
          merged.set(chunk, offset);
          offset += chunk.length;
        }
        return merged;
      } catch {
        // try next format
      }
    }
  }

  // 2. Node.js zlib fallback (tests / Node scripts)
  try {
    // Dynamic require guarded so Metro/RN bundler doesn't choke
    const req = (globalThis as unknown as { require?: (id: string) => unknown }).require;
    if (typeof req === 'function') {
      const zlib = req('zlib') as { inflateSync?: (buf: Uint8Array) => Uint8Array };
      if (zlib?.inflateSync) {
        return new Uint8Array(zlib.inflateSync(compressed));
      }
    }
  } catch {
    // ignore
  }

  return null;
}

function decodePdfLiteralString(raw: string): string {
  return raw
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '')
    .replace(/\\t/g, ' ')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\');
}

function extractTextFromContentStream(content: string): string[] {
  const lines: string[] = [];
  // Match text blocks BT ... ET
  const btBlocks = content.match(/BT[\s\S]*?ET/g) ?? [content];

  for (const block of btBlocks) {
    // Split on PDF vertical line movement operators so multi-row tables stay line-separated
    const subRows = block.split(/(?:T\*|\bTd\b|\bTD\b)/);
    for (const row of subRows) {
      const tokens: string[] = [];
      // Match TJ arrays [(...) -120 (...)] TJ and single (...) Tj
      const tjPattern = /\((?:\\.|[^\\()])*\)\s*Tj|\[(?:[^[\]]*)\]\s*TJ/g;
      let match: RegExpExecArray | null;
      while ((match = tjPattern.exec(row)) !== null) {
        const segment = match[0];
        if (segment.endsWith('TJ')) {
          const innerStrings = segment.match(/\((?:\\.|[^\\()])*\)/g) ?? [];
          const joined = innerStrings
            .map((s) => decodePdfLiteralString(s.slice(1, -1)))
            .join('');
          if (joined.trim()) tokens.push(joined);
        } else {
          const openIdx = segment.indexOf('(');
          const closeIdx = segment.lastIndexOf(')');
          if (openIdx !== -1 && closeIdx > openIdx) {
            const text = decodePdfLiteralString(segment.slice(openIdx + 1, closeIdx));
            if (text.trim()) tokens.push(text);
          }
        }
      }

      if (tokens.length > 0) {
        const combined = tokens.join(' ').replace(/\s+/g, ' ').trim();
        if (combined) lines.push(combined);
      }
    }
  }

  return lines;
}

export async function extractPdfTextLines(
  bytes: Uint8Array,
  fileName: string,
): Promise<PdfExtractionResult> {
  const validation = validatePdfBytes(bytes, fileName);
  if (!validation.valid) {
    return { valid: false, error: validation.error, textLines: [], pageCountEstimate: 0 };
  }

  const rawLatin = decodeLatin1(bytes);
  if (/\/Encrypt\b/.test(rawLatin)) {
    return {
      valid: false,
      error:
        'This PDF appears to be password-protected or encrypted. Please upload an unlocked bank statement PDF.',
      textLines: [],
      pageCountEstimate: 0,
    };
  }

  const pageMatches = rawLatin.match(/\/Type\s*\/Page\b/g);
  const pageCountEstimate = Math.max(1, pageMatches ? pageMatches.length : 1);

  const collectedLines: string[] = [];

  // Extract from stream ... endstream sections
  let searchIdx = 0;
  while (true) {
    const streamKeyword = rawLatin.indexOf('stream', searchIdx);
    if (streamKeyword === -1) break;

    const dictStart = Math.max(0, streamKeyword - 240);
    const dictText = rawLatin.slice(dictStart, streamKeyword);
    let dataStart = streamKeyword + 6;
    if (rawLatin[dataStart] === '\r' && rawLatin[dataStart + 1] === '\n') {
      dataStart += 2;
    } else if (rawLatin[dataStart] === '\n' || rawLatin[dataStart] === '\r') {
      dataStart += 1;
    }

    const endStream = rawLatin.indexOf('endstream', dataStart);
    if (endStream === -1) break;

    let dataEnd = endStream;
    if (rawLatin[dataEnd - 1] === '\n') dataEnd -= 1;
    if (rawLatin[dataEnd - 1] === '\r') dataEnd -= 1;

    const streamBytes = bytes.subarray(dataStart, Math.max(dataStart, dataEnd));
    let decodedContent: string | null = null;

    if (/\/FlateDecode\b/.test(dictText)) {
      const inflated = await tryInflateFlate(streamBytes);
      if (inflated) {
        decodedContent = decodeLatin1(inflated);
      }
    } else {
      decodedContent = decodeLatin1(streamBytes);
    }

    if (decodedContent) {
      const extracted = extractTextFromContentStream(decodedContent);
      collectedLines.push(...extracted);
    }

    searchIdx = endStream + 9;
  }

  // Fallback: direct BT/ET scan if PDF had inline objects outside stream tags
  if (collectedLines.length === 0) {
    collectedLines.push(...extractTextFromContentStream(rawLatin));
  }

  // Split multi-line strings cleanly
  const normalizedLines = collectedLines
    .flatMap((line) => line.split(/\r?\n/))
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length >= 4);

  if (normalizedLines.length === 0) {
    return {
      valid: false,
      error:
        'No readable transaction text was found in this PDF. If it is a scanned image-only statement, please export a digital text PDF from your bank.',
      textLines: [],
      pageCountEstimate,
    };
  }

  return {
    valid: true,
    textLines: normalizedLines,
    pageCountEstimate,
  };
}
