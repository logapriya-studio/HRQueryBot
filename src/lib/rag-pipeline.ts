import mammoth from 'mammoth';
import { extractText } from 'unpdf';

export interface TextChunk {
  chunkIndex: number;
  content: string;
  charStart: number;
  charEnd: number;
}

export async function extractDocumentText(
  buffer: Buffer,
  fileType: 'pdf' | 'docx' | 'txt',
): Promise<string> {
  if (fileType === 'txt') {
    return buffer.toString('utf8').replace(/\r\n/g, '\n').trim();
  }

  if (fileType === 'docx') {
    const result = await mammoth.extractRawText({ buffer });
    return (result.value ?? '').replace(/\r\n/g, '\n').trim();
  }

  if (fileType === 'pdf') {
    const uint8 = new Uint8Array(buffer);
    const result = await extractText(uint8, { mergePages: true });
    const text = Array.isArray(result.text)
      ? result.text.join('\n\n')
      : String(result.text ?? '');
    return text.replace(/\r\n/g, '\n').trim();
  }

  throw new Error(`Unsupported document format: ${fileType}`);
}

export function splitTextIntoChunks(
  rawText: string,
  chunkSize = 900,
  chunkOverlap = 150,
): TextChunk[] {
  const normalized = rawText.replace(/\n{3,}/g, '\n\n').trim();
  if (!normalized) return [];

  const chunks: TextChunk[] = [];
  let start = 0;
  let chunkIndex = 0;

  while (start < normalized.length) {
    let end = Math.min(start + chunkSize, normalized.length);

    if (end < normalized.length) {
      // Try to split cleanly at paragraph, then sentence, then space boundary
      const windowText = normalized.slice(start, end);
      const minBreak = Math.floor(chunkSize * 0.5);

      const paragraphBreak = windowText.lastIndexOf('\n\n');
      const lineBreak = windowText.lastIndexOf('\n');
      const sentenceBreak = Math.max(
        windowText.lastIndexOf('. '),
        windowText.lastIndexOf('? '),
        windowText.lastIndexOf('! '),
      );
      const spaceBreak = windowText.lastIndexOf(' ');

      if (paragraphBreak >= minBreak) {
        end = start + paragraphBreak + 2;
      } else if (sentenceBreak >= minBreak) {
        end = start + sentenceBreak + 2;
      } else if (lineBreak >= minBreak) {
        end = start + lineBreak + 1;
      } else if (spaceBreak >= minBreak) {
        end = start + spaceBreak + 1;
      }
    }

    const content = normalized.slice(start, end).trim();
    if (content.length > 0) {
      chunks.push({
        chunkIndex,
        content,
        charStart: start,
        charEnd: end,
      });
      chunkIndex += 1;
    }

    if (end >= normalized.length) break;
    const nextStart = end - chunkOverlap;
    start = nextStart > start ? nextStart : end;
  }

  return chunks;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;
  return dot / denom;
}

export function computeKeywordBoost(query: string, chunkContent: string): number {
  const stopWords = new Set([
    'what',
    'when',
    'where',
    'which',
    'with',
    'that',
    'this',
    'from',
    'have',
    'will',
    'your',
    'about',
    'does',
    'company',
    'policy',
    'many',
    'much',
    'there',
    'their',
    'they',
    'can',
    'how',
    'are',
    'for',
    'the',
    'and',
  ]);
  const tokens = query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !stopWords.has(t));

  if (tokens.length === 0) return 0;
  const lowerContent = chunkContent.toLowerCase();
  let matched = 0;
  for (const token of tokens) {
    if (lowerContent.includes(token)) {
      matched += 1;
    }
  }
  return (matched / tokens.length) * 0.06;
}
