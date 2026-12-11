// Reads an uploaded lab report with Claude (Anthropic's API) into a form draft. Needs a Claude API key (ANTHROPIC_API_KEY, or saved in Settings); without it
// the Lab tests form still takes typed-in numbers. The report is sent to the API to be read and kept nowhere else.

import Anthropic from '@anthropic-ai/sdk';
import { draftFromReading, READING_PROMPT, READING_SCHEMA, REPORT_MAX_BYTES, REPORT_MEDIA_TYPES, type ReportDraft, type ReportMediaType } from '../src/shared/report.ts';
import { anthropicKey } from './profile.ts';

/** Opus reads tables and photos of them reliably; a report costs a few cents. */
export const REPORT_MODEL = 'claude-opus-5-5';

/** A problem the user can act on; `status` is the HTTP code to answer with. */
export class ReportError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export const reportReadingEnabled = async () => Boolean(await anthropicKey());

export interface ReportUpload {
  type: string;
  /** Base64, no data: prefix. */
  data: string;
}

/** Checks the upload and asks Claude to read it. Throws ReportError with what to tell the user. */
export async function readHealthReport(upload: ReportUpload, today: string): Promise<ReportDraft> {
  if (!(await reportReadingEnabled())) throw new ReportError('Reading reports needs a Claude API key (Settings → Connections). You can still type the results in.', 503);
  const mediaType = REPORT_MEDIA_TYPES.find((t) => t === upload.type);
  if (!mediaType) throw new ReportError('Upload a PDF, a CSV or a photo (JPEG, PNG or WebP).');
  if (typeof upload.data !== 'string' || !upload.data) throw new ReportError('The file came through empty.');
  if (upload.data.length > Math.ceil(REPORT_MAX_BYTES / 3) * 4) throw new ReportError(`That file is too big: reports up to ${Math.round(REPORT_MAX_BYTES / 1e6)} MB.`);

  const reading = await askClaude(mediaType, upload.data);
  const draft = draftFromReading(reading, today);
  if (typeof draft === 'string') throw new ReportError(draft);
  return draft;
}

async function askClaude(mediaType: ReportMediaType, data: string): Promise<unknown> {
  const client = new Anthropic({ apiKey: (await anthropicKey())! });
  const file =
    mediaType === 'application/pdf'
      ? ({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } } as const)
      : mediaType === 'text/csv'
        ? ({ type: 'document', source: { type: 'text', media_type: 'text/plain', data: Buffer.from(data, 'base64').toString('utf8') }, title: 'CSV export' } as const)
        : ({ type: 'image', source: { type: 'base64', media_type: mediaType, data } } as const);
  try {
    // Streamed so a long panel doesn't hit a request timeout; refusals fall back server-side to another model.
    const message = await client.beta.messages
      .stream({
        model: REPORT_MODEL,
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'medium', format: { type: 'json_schema', schema: READING_SCHEMA as unknown as Record<string, unknown> } },
        messages: [{ role: 'user', content: [file, { type: 'text', text: READING_PROMPT }] }],
      })
      .finalMessage();
    if (message.stop_reason === 'refusal') throw new ReportError("The reader declined this file. Type the results in, or try a clearer photo.");
    if (message.stop_reason === 'max_tokens') throw new ReportError('The report is too long to read in one go. Try a page at a time.');
    const text = message.content.find((b) => b.type === 'text')?.text;
    if (!text) throw new ReportError('The reader sent nothing back. Try again.', 502);
    try {
      return JSON.parse(text);
    } catch {
      throw new ReportError("The reader's answer couldn't be understood. Try again.", 502);
    }
  } catch (err) {
    if (err instanceof ReportError) throw err;
    if (err instanceof Anthropic.AuthenticationError) throw new ReportError('Claude didn’t accept the API key: check it in Settings → Connections.', 503);
    if (err instanceof Anthropic.RateLimitError) throw new ReportError('The reader is busy. Try again in a minute.', 503);
    if (err instanceof Anthropic.APIError) throw new ReportError(`Couldn't read the report (${err.status ?? 'network'}): ${err.message}`, 502);
    throw err;
  }
}
