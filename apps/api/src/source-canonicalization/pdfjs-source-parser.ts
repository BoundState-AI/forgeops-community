// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { PdfSourceParser, type NativePdfExtraction } from './pdf-source-parser';
import { SourceCanonicalizationError } from './source-canonicalization.contract';

export const PDFJS_PIN = '6.3.289';
const DOCUMENT_TIMEOUT_MS = 300_000;
const MAX_RESPONSE_BYTES = 100 * 1024 * 1024;

/** Static worker program; document bytes arrive exclusively through stdin. */
const WORKER = String.raw`
const fail = code => { throw Object.assign(new Error(code), {code}); };
let warned = false;
console.log = console.warn = () => { warned = true; };
globalThis.fetch = async () => fail('AMBIGUOUS_SOURCE');
try {
  const pdfjs = await import(process.argv[1]);
  if (pdfjs.version !== '${PDFJS_PIN}') fail('ENGINE_FAILURE');
  const chunks = []; let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 50 * 1024 * 1024) fail('LIMIT_EXCEEDED');
    chunks.push(chunk);
  }
  const bytes = new Uint8Array(Buffer.concat(chunks));
  const task = pdfjs.getDocument({data: bytes, isEvalSupported: false, useSystemFonts: false,
    useWorkerFetch: false, useWasm: false, isImageDecoderSupported: false,
    isOffscreenCanvasSupported: false, disableFontFace: true, stopAtErrors: true,
    maxImageSize: 1_000_000, enableXfa: false, verbosity: 1,
    standardFontDataUrl: process.argv[2], cMapUrl: process.argv[3], cMapPacked: true});
  const doc = await new Promise((resolve, reject) => {
    task.onPassword = () => { void task.destroy().catch(() => {}); reject({code: 'ENCRYPTED_SOURCE'}); };
    task.promise.then(resolve, reject);
  });
  if (await doc.getPermissions() !== null) fail('ENCRYPTED_SOURCE');
  if (doc.numPages < 1 || doc.numPages > 1500) fail('LIMIT_EXCEEDED');
  const pages = []; let outputBytes = 0;
  for (let number = 1; number <= doc.numPages; number++) {
    const page = await doc.getPage(number);
    const viewport = page.getViewport({scale: 1});
    if (page.rotate !== 0 || viewport.width <= 0 || viewport.height <= 0 || viewport.width > 10000 || viewport.height > 10000) fail('AMBIGUOUS_SOURCE');
    const operators = await page.getOperatorList();
    if (operators.fnArray.length > 100000) fail('LIMIT_EXCEEDED');
    const names = new Map(Object.entries(pdfjs.OPS).map(([name, id]) => [id, name]));
    let raster = 0; let vector = 0; let textObjects = 0;
    for (const [index, op] of operators.fnArray.entries()) {
      const name = names.get(op) || '';
      if (name === 'setGState' || name === 'beginMarkedContentProps' || (name === 'setTextRenderingMode' && operators.argsArray[index][0] !== 0)) fail('AMBIGUOUS_SOURCE');
      if (/Image|Jpeg/.test(name)) raster++;
      if (/^(stroke|closeStroke|fill|eoFill|fillStroke|eoFillStroke|closeFillStroke|closeEOFillStroke|shadingFill|constructPath)$/.test(name)) vector++;
      if (/showText|showSpacedText|nextLineShowText|nextLineSetSpacingShowText/.test(name)) textObjects++;
    }
    const annotations = await page.getAnnotations({intent: 'any'});
    if (annotations.length) fail('AMBIGUOUS_SOURCE');
    const content = await page.getTextContent({disableNormalization: true});
    if (content.items.length > 50000 || warned) fail('AMBIGUOUS_SOURCE');
    const fragments = [];
    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue;
      if (item.dir !== 'ltr' || item.transform[1] !== 0 || item.transform[2] !== 0 || item.width <= 0 || item.height <= 0 || item.str.includes('\uFFFD')) fail('AMBIGUOUS_SOURCE');
      const [x, baselineY] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]); const y = baselineY - item.height;
      const box = {x: x / viewport.width, y: y / viewport.height, width: item.width / viewport.width, height: item.height / viewport.height};
      for (const key of ['x', 'y', 'width', 'height']) box[key] = Math.round(box[key] * 1_000_000) / 1_000_000;
      if (box.x < 0 || box.y < 0 || box.x + box.width > 1 || box.y + box.height > 1) fail('AMBIGUOUS_SOURCE');
      const previous = fragments.at(-1);
      if (previous) {
        const old = previous.boundingBox;
        const sameLine = Math.abs(box.y - old.y) < Math.min(box.height, old.height) / 2;
        if (sameLine ? box.x < old.x + old.width - 0.001 || box.x - old.x - old.width > 0.04 : box.y < old.y + old.height / 2) fail('AMBIGUOUS_SOURCE');
      }
      outputBytes += Buffer.byteLength(item.str);
      if (outputBytes > 50 * 1024 * 1024) fail('LIMIT_EXCEEDED');
      fragments.push({text: item.str, readingOrder: fragments.length, boundingBox: box});
    }
    const blank = textObjects === 0 && raster === 0 && vector === 0 && fragments.length === 0;
    pages.push({pageNumber: number, fragments, requiresOcr: raster > 0 || vector > 0 || (!blank && fragments.length === 0),
      readingOrderTrustworthy: true, blankConfirmation: blank ? {detectorId: 'pdfjs-operators', detectorVersion: '${PDFJS_PIN}', textObjectCount: 0, rasterObjectCount: 0, visibleVectorObjectCount: 0} : null});
    page.cleanup();
  }
  await task.destroy();
  const result = JSON.stringify({encrypted: false, pageCount: pages.length, pages});
  if (Buffer.byteLength(result) > ${MAX_RESPONSE_BYTES}) fail('LIMIT_EXCEEDED');
  process.stdout.write(result);
} catch (error) {
  const allowed = ['ENGINE_FAILURE','ENCRYPTED_SOURCE','LIMIT_EXCEEDED','AMBIGUOUS_SOURCE'];
  const malformed = ['InvalidPDFException','FormatError','MissingPDFException','UnexpectedResponseException'];
  process.stdout.write(JSON.stringify({failure: allowed.includes(error?.code) ? error.code : error?.name === 'PasswordException' ? 'ENCRYPTED_SOURCE' : malformed.includes(error?.name) ? 'CORRUPT_SOURCE' : 'ENGINE_FAILURE'}));
}
`;

export class PdfJsNativeSourceParser extends PdfSourceParser {
  constructor() {
    super(
      { extractorId: 'pdfjs-native', extractorVersion: PDFJS_PIN, extract: readNativePdf },
      null,
    );
  }
}

let activeDocuments = 0;

async function readNativePdf(bytes: Uint8Array): Promise<NativePdfExtraction> {
  if (bytes.byteLength > 50 * 1024 * 1024) {
    throw new SourceCanonicalizationError('LIMIT_EXCEEDED', 'PDF exceeds the byte limit.');
  }
  if (activeDocuments >= 1) {
    throw new SourceCanonicalizationError(
      'CANONICALIZATION_UNAVAILABLE',
      'The bounded PDF worker is busy.',
    );
  }
  activeDocuments += 1;
  try {
    const require = createRequire(__filename);
    const moduleUrl = pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')).href;
    const packageRoot = dirname(require.resolve('pdfjs-dist/package.json'));
    return await new Promise<NativePdfExtraction>((resolve, reject) => {
      const child = execFile(
        process.execPath,
        [
          '--max-old-space-size=256',
          '--input-type=module',
          '--eval',
          WORKER,
          moduleUrl,
          join(packageRoot, 'standard_fonts') + '/',
          join(packageRoot, 'cmaps') + '/',
        ],
        {
          timeout: DOCUMENT_TIMEOUT_MS,
          maxBuffer: MAX_RESPONSE_BYTES,
          windowsHide: true,
          env: { PATH: process.env['PATH'], SystemRoot: process.env['SystemRoot'] },
        },
        (error, stdout) => {
          if (error) {
            reject(
              new SourceCanonicalizationError(
                'LIMIT_EXCEEDED',
                'The bounded PDF worker terminated.',
              ),
            );
            return;
          }
          try {
            const result = JSON.parse(stdout) as NativePdfExtraction & { failure?: string };
            if (result.failure) {
              const code =
                result.failure === 'ENGINE_FAILURE' ||
                result.failure === 'ENCRYPTED_SOURCE' ||
                result.failure === 'LIMIT_EXCEEDED' ||
                result.failure === 'AMBIGUOUS_SOURCE'
                  ? result.failure
                  : 'CORRUPT_SOURCE';
              reject(
                new SourceCanonicalizationError(code, 'The native PDF could not be canonicalized.'),
              );
            } else resolve(result);
          } catch {
            reject(
              new SourceCanonicalizationError(
                'CORRUPT_SOURCE',
                'The PDF worker response was invalid.',
              ),
            );
          }
        },
      );
      child.stdin?.on('error', () => {
        /* Process completion reports the sanitized failure. */
      });
      child.stdin?.end(bytes);
    });
  } catch (error) {
    if (error instanceof SourceCanonicalizationError) throw error;
    throw new SourceCanonicalizationError(
      'CANONICALIZATION_UNAVAILABLE',
      'The pinned PDF engine is unavailable.',
    );
  } finally {
    activeDocuments -= 1;
  }
}
