import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { GoogleGenAI } from '@google/genai';
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';

const PORT = Number(process.env.PORT || 3000);
const MODEL_ID = 'gemini-4-hydrogen';

interface FirebaseConfigFile {
  projectId: string;
}

const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
const firebaseConfig: FirebaseConfigFile = fs.existsSync(configPath)
  ? (JSON.parse(fs.readFileSync(configPath, 'utf8')) as FirebaseConfigFile)
  : { projectId: '' };

if (firebaseConfig.projectId && getApps().length === 0) {
  initializeApp({ projectId: firebaseConfig.projectId });
}

interface AuthedUser {
  uid: string;
  email: string;
  name?: string;
}

interface AuthedRequest extends Request {
  user?: AuthedUser;
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Authentication token required.' });
    return;
  }
  try {
    const decoded = await getAuth().verifyIdToken(token);
    req.user = {
      uid: decoded.uid,
      email: decoded.email || '',
      name: typeof decoded.name === 'string' ? decoded.name : undefined,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication session.' });
  }
}

const GROQ_PREFERRED_MODELS = [
  'llama-3.3-70b-versatile',
  'openai/gpt-oss-120b',
  'meta-llama/llama-4-maverick-17b-128e-instruct',
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'qwen/qwen3-32b',
  'openai/gpt-oss-20b',
  'llama-3.1-8b-instant',
];

const GROQ_NON_CHAT_RE = /(whisper|tts|orpheus|guard|safeguard|embed|playai|audio|speech|distil-whisper)/i;

let groqModelsCache: { keyPrefix: string; models: string[]; fetchedAt: number } | null = null;

function getGenAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const OPENROUTER_PREFERRED_MODELS = [
  'openrouter/free',
  'meta-llama/llama-3.3-70b-instruct:free',
  'qwen/qwen3-next-80b-a3b-instruct:free',
  'google/gemma-3-27b-it:free',
  'mistralai/mistral-small-3.1-24b-instruct:free',
  'meta-llama/llama-3.2-3b-instruct:free',
];

let openRouterModelsCache: { models: string[]; fetchedAt: number } | null = null;

function hasAnyAiKey(): boolean {
  return Boolean(
    process.env.GROQ_API_KEY?.trim() ||
      process.env.OPENROUTER_API_KEY?.trim() ||
      process.env.GEMINI_API_KEY?.trim(),
  );
}

async function getGroqCandidateModels(apiKey: string, forceRefresh = false): Promise<string[]> {
  const keyPrefix = apiKey.slice(0, 12);
  if (
    !forceRefresh &&
    groqModelsCache &&
    groqModelsCache.keyPrefix === keyPrefix &&
    Date.now() - groqModelsCache.fetchedAt < 10 * 60 * 1000 &&
    groqModelsCache.models.length > 0
  ) {
    return groqModelsCache.models;
  }

  const configured = process.env.GROQ_MODEL?.trim();
  try {
    const resp = await fetch('https://api.groq.com/openai/v1/models', {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (resp.ok) {
      const payload = (await resp.json()) as { data?: Array<{ id?: string; active?: boolean }> };
      const available = (payload.data || [])
        .filter((m) => m?.id && m.active !== false && !GROQ_NON_CHAT_RE.test(m.id))
        .map((m) => m.id as string);

      if (available.length > 0) {
        const ordered: string[] = [];
        if (configured && available.includes(configured)) {
          ordered.push(configured);
        }
        for (const pref of GROQ_PREFERRED_MODELS) {
          if (available.includes(pref) && !ordered.includes(pref)) {
            ordered.push(pref);
          }
        }
        for (const id of available) {
          if (!ordered.includes(id)) {
            ordered.push(id);
          }
        }
        groqModelsCache = { keyPrefix, models: ordered, fetchedAt: Date.now() };
        return ordered;
      }
    }
  } catch {
    // Fall back to static preference list below if /models fails
  }

  return [
    ...(configured ? [configured] : []),
    ...GROQ_PREFERRED_MODELS.filter((m) => m !== configured),
  ];
}

async function getOpenRouterCandidateModels(): Promise<string[]> {
  const configured = process.env.OPENROUTER_MODEL?.trim();
  if (
    openRouterModelsCache &&
    Date.now() - openRouterModelsCache.fetchedAt < 10 * 60 * 1000 &&
    openRouterModelsCache.models.length > 0
  ) {
    return configured
      ? [configured, ...openRouterModelsCache.models.filter((m) => m !== configured)]
      : openRouterModelsCache.models;
  }

  try {
    const resp = await fetch('https://openrouter.ai/api/v1/models');
    if (resp.ok) {
      const payload = (await resp.json()) as {
        data?: Array<{ id?: string; pricing?: { prompt?: string; completion?: string } }>;
      };
      const freeIds = (payload.data || [])
        .filter(
          (m) =>
            m?.id &&
            (m.id === 'openrouter/free' ||
              m.id.endsWith(':free') ||
              (m.pricing?.prompt === '0' && m.pricing?.completion === '0')) &&
            !GROQ_NON_CHAT_RE.test(m.id),
        )
        .map((m) => m.id as string);

      if (freeIds.length > 0) {
        const ordered: string[] = [];
        if (configured) ordered.push(configured);
        for (const pref of OPENROUTER_PREFERRED_MODELS) {
          if ((pref === 'openrouter/free' || freeIds.includes(pref)) && !ordered.includes(pref)) {
            ordered.push(pref);
          }
        }
        for (const id of freeIds) {
          if (!ordered.includes(id)) ordered.push(id);
        }
        openRouterModelsCache = { models: ordered, fetchedAt: Date.now() };
        return ordered;
      }
    }
  } catch {
    // Use preferred list fallback below
  }

  return [
    ...(configured ? [configured] : []),
    ...OPENROUTER_PREFERRED_MODELS.filter((m) => m !== configured),
  ];
}

async function callOpenAiCompatibleChat(params: {
  endpoint: string;
  apiKey: string;
  providerLabel: 'groq' | 'openrouter';
  model: string;
  messages: Array<{ role: 'system' | 'user'; content: string }>;
  jsonObject?: boolean;
  extraHeaders?: Record<string, string>;
}): Promise<{ ok: true; text: string; model: string } | { ok: false; status: number; errText: string }> {
  const bodyPayload: Record<string, unknown> = {
    model: params.model,
    messages: params.messages,
    temperature: 0.2,
    max_tokens: 2048,
  };
  if (params.jsonObject) {
    bodyPayload.response_format = { type: 'json_object' };
  }

  const resp = await fetch(params.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.apiKey}`,
      ...(params.extraHeaders || {}),
    },
    body: JSON.stringify(bodyPayload),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    return { ok: false, status: resp.status, errText };
  }

  const data = (await resp.json()) as {
    model?: string;
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content?.trim() || '';
  return { ok: true, text, model: `${params.providerLabel}/${data.model || params.model}` };
}

async function generateWithGroq(params: {
  systemInstruction?: string;
  prompt: string;
  jsonObject?: boolean;
}): Promise<{ text: string; model: string }> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GROQ_API_KEY is not configured.');
  }
  const messages: Array<{ role: 'system' | 'user'; content: string }> = [];
  if (params.systemInstruction) {
    messages.push({ role: 'system', content: params.systemInstruction });
  }
  messages.push({ role: 'user', content: params.prompt });

  const candidates = await getGroqCandidateModels(apiKey);
  let lastError = 'No compatible Groq chat model available for this API key.';

  for (const model of candidates.slice(0, 6)) {
    let result = await callOpenAiCompatibleChat({
      endpoint: 'https://api.groq.com/openai/v1/chat/completions',
      apiKey,
      providerLabel: 'groq',
      model,
      messages,
      jsonObject: params.jsonObject,
    });

    if (!result.ok && params.jsonObject && result.status === 400 && !result.errText.includes('decommissioned')) {
      result = await callOpenAiCompatibleChat({
        endpoint: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey,
        providerLabel: 'groq',
        model,
        messages,
        jsonObject: false,
      });
    }

    if (result.ok) {
      return { text: result.text, model: result.model };
    }

    lastError = `Groq API error (${result.status}): ${result.errText}`;
    if (result.status === 401) {
      throw new Error(lastError);
    }
    const isModelUnavailable =
      result.status === 404 ||
      result.errText.includes('model_not_found') ||
      result.errText.includes('decommissioned') ||
      result.errText.includes('does not exist');
    if (!isModelUnavailable) {
      throw new Error(lastError);
    }
  }

  throw new Error(lastError);
}

async function generateWithOpenRouter(params: {
  systemInstruction?: string;
  prompt: string;
  jsonObject?: boolean;
}): Promise<{ text: string; model: string }> {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('OPENROUTER_API_KEY is not configured.');
  }
  const messages: Array<{ role: 'system' | 'user'; content: string }> = [];
  if (params.systemInstruction) {
    messages.push({ role: 'system', content: params.systemInstruction });
  }
  messages.push({ role: 'user', content: params.prompt });

  const candidates = await getOpenRouterCandidateModels();
  const extraHeaders = {
    'HTTP-Referer': process.env.APP_URL || `http://localhost:${PORT}`,
    'X-Title': 'SP AI - Sindhco Production AI',
  };
  let lastError = 'No compatible OpenRouter model available.';

  for (const model of candidates.slice(0, 6)) {
    let result = await callOpenAiCompatibleChat({
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
      apiKey,
      providerLabel: 'openrouter',
      model,
      messages,
      jsonObject: params.jsonObject,
      extraHeaders,
    });

    if (!result.ok && params.jsonObject && result.status === 400) {
      result = await callOpenAiCompatibleChat({
        endpoint: 'https://openrouter.ai/api/v1/chat/completions',
        apiKey,
        providerLabel: 'openrouter',
        model,
        messages,
        jsonObject: false,
        extraHeaders,
      });
    }

    if (result.ok) {
      return { text: result.text, model: result.model };
    }

    lastError = `OpenRouter API error (${result.status}): ${result.errText}`;
    if (result.status === 401 || result.status === 402) {
      throw new Error(lastError);
    }
    const retryable = result.status === 404 || result.status === 429 || result.status >= 500;
    if (!retryable) {
      throw new Error(lastError);
    }
  }

  throw new Error(lastError);
}

async function generateAiResponse(params: {
  systemInstruction?: string;
  prompt: string;
  jsonObject?: boolean;
}): Promise<{ text: string; model: string }> {
  const errors: string[] = [];

  if (process.env.GROQ_API_KEY?.trim()) {
    try {
      return await generateWithGroq(params);
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'Groq failed');
    }
  }

  if (process.env.OPENROUTER_API_KEY?.trim()) {
    try {
      return await generateWithOpenRouter(params);
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'OpenRouter failed');
    }
  }

  if (process.env.GEMINI_API_KEY?.trim()) {
    const ai = getGenAiClient();
    const response = await ai.models.generateContent({
      model: MODEL_ID,
      config: params.systemInstruction ? { systemInstruction: params.systemInstruction } : undefined,
      contents: params.prompt,
    });
    return { text: response.text?.trim() || '', model: MODEL_ID };
  }

  throw new Error(errors.join(' | ') || 'No AI provider key configured.');
}

function formatServerDateDisplay(date: Date): string {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dd = String(date.getDate()).padStart(2, '0');
  const mmm = months[date.getMonth()];
  const yyyy = date.getFullYear();
  return `${dd}-${mmm}-${yyyy}`;
}

function formatServerTime24(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function cleanText(val: unknown, maxLen = 1000): string {
  if (typeof val !== 'string') return '';
  return val.slice(0, maxLen);
}

interface StockSummaryLike {
  bulkPowderKg?: number;
  looseUnits?: number;
  blisterDetails?: Record<string, number>;
  jarDetails?: Record<string, number>;
  cartonDetails?: Record<string, number>;
  totalUnitsAccounted?: number;
  lastMovementDate?: string;
}

interface BatchStockItemLike {
  bmrNo?: string;
  productName?: string;
  dosageForm?: string;
  batchNo?: string;
  status?: string;
  isTrial?: boolean;
  stockSummary?: StockSummaryLike | null;
}

interface RegisterRowLike {
  bmrNo?: string;
  date?: string;
  productName?: string;
  batchNo?: string;
  batchSize?: string;
  status?: string;
}

function formatMapSummary(map?: Record<string, number>): string {
  const entries = Object.entries(map || {}).filter(([, c]) => Number(c) > 0);
  if (entries.length === 0) return '0';
  return entries
    .map(([spec, c]) => (spec.includes('x') ? `${c} (${spec})` : `${c} (of ${spec})`))
    .join(', ');
}

function answerStockOrBatchLookup(question: string, rawContext: Record<string, unknown>): string | null {
  const q = question.toLowerCase();
  const stockBatches = Array.isArray(rawContext.batchesWithStock)
    ? (rawContext.batchesWithStock as BatchStockItemLike[])
    : [];
  const activeBatches = Array.isArray(rawContext.activeBatches)
    ? (rawContext.activeBatches as Array<{ bmrNo?: string; productName?: string; batchNo?: string; status?: string; progressPercent?: number }>)
    : [];
  const regRows = Array.isArray(rawContext.matchedRegisterRows)
    ? (rawContext.matchedRegisterRows as RegisterRowLike[])
    : [];
  const regSummary = rawContext.bmrRegisterSummary as
    | { counterLastAssignedBmr?: string; nextAvailableRealBmr?: string; totalRecords?: number }
    | undefined;

  const isStockQuestion =
    q.includes('stock') ||
    q.includes('loose') ||
    q.includes('blister') ||
    q.includes('jar') ||
    q.includes('carton') ||
    q.includes('batch') ||
    q.includes('bmr') ||
    q.includes('status') ||
    q.includes('counter');

  if (!isStockQuestion && stockBatches.length === 0 && regRows.length === 0) {
    return null;
  }

  const tokens = q
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !['what', 'show', 'give', 'tell', 'stock', 'batch', 'status', 'have', 'left', 'remaining', 'for', 'the', 'how', 'much', 'many', 'with'].includes(t));

  const lines: string[] = [];

  const matchedStock = stockBatches.filter((b) => {
    if (tokens.length === 0) return true;
    const hay = `${b.productName || ''} ${b.bmrNo || ''} ${b.batchNo || ''}`.toLowerCase();
    return tokens.some((t) => hay.includes(t));
  });

  if (matchedStock.length > 0) {
    lines.push('Current Live Stock & Batch Balances:');
    for (const b of matchedStock.slice(0, 8)) {
      const s = b.stockSummary;
      if (s && (s.totalUnitsAccounted || 0) > 0) {
        const parts = [
          b.dosageForm === 'Capsule' ? `Bulk: ${s.bulkPowderKg || 0} kg` : '',
          `Loose: ${(s.looseUnits || 0).toLocaleString()}`,
          `Blisters: ${formatMapSummary(s.blisterDetails)}`,
          `Jars: ${formatMapSummary(s.jarDetails)}`,
          `Cartons: ${formatMapSummary(s.cartonDetails)}`,
          `Total accounted: ${(s.totalUnitsAccounted || 0).toLocaleString()} units`,
          `Last movement: ${s.lastMovementDate || '—'}`,
        ].filter(Boolean);
        lines.push(`• ${b.productName} | Batch ${b.batchNo} (${b.bmrNo}${b.isTrial ? ' TRIAL' : ''}, ${b.status}): ${parts.join(' | ')}`);
      } else {
        lines.push(`• ${b.productName} | Batch ${b.batchNo} (${b.bmrNo}, ${b.status}): Stock: 0`);
      }
    }
  } else if (tokens.length > 0 && (q.includes('stock') || q.includes('jar') || q.includes('blister') || q.includes('loose'))) {
    lines.push('Stock: 0 — No active or manufactured batches with remaining stock matched your query.');
  }

  if (regRows.length > 0) {
    lines.push('', 'Matching BMR Register Records:');
    for (const r of regRows.slice(0, 6)) {
      lines.push(`• ${r.bmrNo}: ${r.productName || '(Blank)'} | Batch: ${r.batchNo || '—'} | Date: ${r.date || '—'} | Status: ${r.status || 'Blank'}`);
    }
  }

  if ((q.includes('counter') || q.includes('next bmr')) && regSummary) {
    lines.push(
      '',
      `BMR Register Counter: Last dated BMR is ${regSummary.counterLastAssignedBmr || 'BMR-262107'}; next real BMR slot is ${regSummary.nextAvailableRealBmr || 'BMR-262108'} (${regSummary.totalRecords || 0} rows).`,
    );
  } else if (lines.length === 0 && activeBatches.length > 0) {
    lines.push('Recent Virtual BMR Batches:');
    for (const b of activeBatches.slice(0, 6)) {
      lines.push(`• ${b.bmrNo} (${b.batchNo}): ${b.productName} — ${b.status} (${b.progressPercent || 0}%)`);
    }
  }

  return lines.length > 0 ? lines.join('\n') : null;
}

function makeTableCell(text: string, bold = false, shaded = false): TableCell {
  return new TableCell({
    shading: shaded ? { fill: 'E2E8F0' } : undefined,
    margins: { top: 80, bottom: 80, left: 100, right: 100 },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
      left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
      right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
    },
    children: [
      new Paragraph({
        children: [
          new TextRun({
            text,
            bold,
            size: 19,
            font: 'Calibri',
          }),
        ],
      }),
    ],
  });
}

interface DrapPassageInput {
  fileName?: string;
  part?: string;
  ruleRef?: string;
  originalPage?: string;
  pdfPage?: string;
  text?: string;
}

interface UploadedDocPassageInput {
  fileName?: string;
  title?: string;
  page?: string;
  text?: string;
}

interface BmrIngredientDocInput {
  name: string;
  role: string;
  scaledQty: number;
  unit: string;
  labelClaimPerUnit?: string;
}

interface SopSectionDocInput {
  heading: string;
  content: string;
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', service: 'SP AI — Sindhco Production AI' });
  });

  app.get('/api/time', (_req: Request, res: Response) => {
    const now = new Date();
    res.json({
      iso: now.toISOString(),
      dateDisplay: formatServerDateDisplay(now),
      time24: formatServerTime24(now),
      epochMs: now.getTime(),
    });
  });

  app.post('/api/ai/chat', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const body = req.body as {
        question?: string;
        department?: string;
        mode?: 'grounded' | 'rnd_open';
        projectContext?: {
          title?: string;
          studyType?: string;
          productLink?: string;
          notes?: string;
        };
        history?: Array<{ role?: string; text?: string }>;
        aiReadFormulationData?: boolean;
        liveContext?: Record<string, unknown>;
        retrievedPassages?: DrapPassageInput[];
        uploadedPassages?: UploadedDocPassageInput[];
      };

      const question = cleanText(body.question, 2500).trim();
      if (!question) {
        res.status(400).json({ error: 'Question cannot be empty.' });
        return;
      }

      const department = cleanText(body.department || 'Dashboard', 60);
      const isRndOpenMode = body.mode === 'rnd_open';
      const allowFormulations = Boolean(body.aiReadFormulationData);
      const rawContext = body.liveContext && typeof body.liveContext === 'object' ? { ...body.liveContext } : {};
      if (!allowFormulations && 'formulations' in rawContext) {
        delete rawContext.formulations;
      }

      const retrievedPassages = Array.isArray(body.retrievedPassages) ? body.retrievedPassages.slice(0, 8) : [];
      const uploadedPassages = Array.isArray(body.uploadedPassages) ? body.uploadedPassages.slice(0, 6) : [];
      const historyTurns = Array.isArray(body.history)
        ? body.history
            .filter((h) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.text === 'string' && h.text.trim())
            .slice(-10)
        : [];

      const projectTitle = cleanText(body.projectContext?.title || '', 200);
      const projectStudyType = cleanText(body.projectContext?.studyType || '', 60);
      const projectProduct = cleanText(body.projectContext?.productLink || '', 160);
      const projectNotes = cleanText(body.projectContext?.notes || '', 1200);

      const systemInstruction = isRndOpenMode
        ? [
            'You are SP AI R&D Copilot — an expert, open-ended pharmaceutical and nutraceutical Research & Development AI assistant (comparable to Gemini or ChatGPT) inside Sindhco Nutraceuticals.',
            projectTitle ? `Active R&D Project Topic: ${projectTitle}` : 'Active Context: R&D Project Workspace',
            projectStudyType ? `Study Type: ${projectStudyType}` : '',
            projectProduct ? `Linked Product: ${projectProduct}` : '',
            projectNotes ? `Project Scope / Notes: ${projectNotes}` : '',
            `Privacy Setting ("AI may read internal Form 7 formulations"): ${allowFormulations ? 'ENABLED' : 'OFF'}.`,
            allowFormulations
              ? 'You may reference Sindhco internal Form 7 formulations provided in context when relevant.'
              : 'Do NOT reveal or quote Sindhco confidential internal Form 7 per-unit weights when formulation reading is OFF; however, DO answer all general scientific, formulation design, excipient selection, stability protocol, process troubleshooting, dosage form, regulatory, chemical, and R&D questions freely and thoroughly.',
            'CAPABILITIES & STYLE:',
            '1. Answer ANY question on this R&D project topic (or related pharmaceutical, nutraceutical, chemistry, stability, excipient compatibility, taste-masking, packaging, USP/BP, ICH Q1A, DRAP AMHP Rules 2026, or trial calculations) directly, clearly, and helpfully using your full scientific knowledge.',
            '2. Never refuse with "Not found in the uploaded documents." Treat the uploaded Sindhco records and DRAP excerpts as helpful extra context, not a restriction.',
            '3. Use clear structured headings, bullet points, or concise tables when helpful. Support English or Roman Urdu if the user writes in Roman Urdu.',
          ]
            .filter(Boolean)
            .join('\n')
        : [
            'You are SP AI (Sindhco Production AI Assistant) for Sindhco Nutraceuticals.',
            `Active Department Context: ${department}.`,
            `Privacy Setting ("AI may read formulation data"): ${allowFormulations ? 'ENABLED' : 'OFF (RESTRICTED)'}.`,
            allowFormulations
              ? 'Formulation data may be referenced from the provided approved Form 7 / R&D records.'
              : 'CRITICAL PRIVACY GUARD: "AI may read formulation data" is OFF. You MUST NOT reveal, guess, or calculate ingredient weights, percentages, or per-unit formula quantities. If asked about formulation quantities, clearly explain that formulation reading is disabled in Settings and ask the administrator to enable it if authorized.',
            'GROUNDING & CITATION RULES:',
            '1. Use ONLY the provided Sindhco live operational data (batchesWithStock, activeBatches, matchedRegisterRows, bmrRegisterSummary), DRAP AMHP Rules 2026 excerpts, and uploaded document excerpts.',
            '2. For stock or batch queries, inspect batchesWithStock and matchedRegisterRows directly and report exact batchNo, bmrNo, bulkPowderKg, looseUnits, blisterDetails, jarDetails, cartonDetails, totalUnitsAccounted, and lastMovementDate. If no stock exists, state "Stock: 0".',
            '3. Never invent DRAP rule numbers, clause numbers, expiry dates, batch metrics, stock counts, or pharmacopoeial limits.',
            '4. If regulatory or scientific information is not present in the provided passages, state clearly: "Not found in the uploaded documents."',
            '5. Always cite the document file name and page/rule reference when quoting DRAP rules or uploaded guidelines.',
            '6. You are READ-ONLY for production batch records, raw material balances, and BMR register approvals. Provide actionable drafting/analysis for human verification.',
            '7. Use DD-MMM-YYYY dates and 24-hour time formatting.',
          ].join('\n');

      // Graceful fallback when neither GROQ_API_KEY, OPENROUTER_API_KEY, nor GEMINI_API_KEY is configured in Settings -> Secrets
      if (!hasAnyAiKey()) {
        const lookupAnswer = answerStockOrBatchLookup(question, rawContext);
        res.status(200).json({
          text:
            lookupAnswer ||
            'AI natural-language Q&A is not connected yet because no AI API key is configured in Settings > Secrets. Add GROQ_API_KEY, OPENROUTER_API_KEY, or GEMINI_API_KEY there to enable DRAP document Q&A, R&D project AI chat, SOP drafting, and CAPA generation.',
          model: 'offline-lookup',
          sources: [],
        });
        return;
      }

      const contextBlocks: string[] = [];
      if (isRndOpenMode && projectTitle) {
        contextBlocks.push(
          `ACTIVE R&D PROJECT:\nTitle: ${projectTitle}\nStudy Type: ${projectStudyType || 'R&D Project'}\nLinked Product: ${projectProduct || 'General'}\nNotes: ${projectNotes || 'None'}`,
        );
      }

      if (!isRndOpenMode || allowFormulations) {
        contextBlocks.push(`LIVE SINDHCO OPERATIONAL SUMMARY:\n${JSON.stringify(rawContext, null, 2)}`);
      }

      if (retrievedPassages.length > 0) {
        const formatted = retrievedPassages
          .map(
            (p, idx) =>
              `[${idx + 1}] ${p.fileName || 'DRAP_AMHP_Rules_2026_Nutraceutical_Extract.pdf'} | ${p.ruleRef || ''} (${p.originalPage || ''}, ${p.pdfPage || ''}):\n${p.text || ''}`,
          )
          .join('\n\n');
        contextBlocks.push(`DRAP AMHP RULES 2026 EXCERPTS:\n${formatted}`);
      }

      if (uploadedPassages.length > 0) {
        const formattedDocs = uploadedPassages
          .map(
            (p, idx) =>
              `[U${idx + 1}] ${p.fileName || p.title || 'Uploaded Document'} (Page ${p.page || '1'}):\n${p.text || ''}`,
          )
          .join('\n\n');
        contextBlocks.push(`UPLOADED SINDHCO DOCUMENTS:\n${formattedDocs}`);
      }

      if (historyTurns.length > 0) {
        const formattedHistory = historyTurns
          .map((h) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${cleanText(h.text, 1200)}`)
          .join('\n\n');
        contextBlocks.push(`RECENT CONVERSATION HISTORY:\n${formattedHistory}`);
      }

      const aiResult = await generateAiResponse({
        systemInstruction,
        prompt: `${contextBlocks.join('\n\n---\n\n')}\n\nUSER QUESTION (${req.user?.email || 'staff'}):\n${question}`,
      });

      const answerText = aiResult.text || (isRndOpenMode ? 'Unable to generate a response.' : 'Not found in the uploaded documents.');
      const sources = isRndOpenMode
        ? []
        : [
            ...retrievedPassages.map((p) => ({
              fileName: p.fileName || 'DRAP_AMHP_Rules_2026_Nutraceutical_Extract.pdf',
              page: [p.originalPage, p.pdfPage].filter(Boolean).join(' / ') || 'Extract',
              ruleRef: p.ruleRef || p.part || 'DRAP Rules 2026',
            })),
            ...uploadedPassages.map((p) => ({
              fileName: p.fileName || p.title || 'Uploaded Document',
              page: `p. ${p.page || '1'}`,
              ruleRef: p.title || 'Controlled Document',
            })),
          ];

      res.json({
        text: answerText,
        model: aiResult.model,
        sources,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'AI request failed';
      const isBillingOrPerm =
        msg.includes('free tier is not available') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('"code":403');
      if (isBillingOrPerm) {
        const lookupAnswer = answerStockOrBatchLookup(
          cleanText((req.body as { question?: string })?.question, 2500),
          (req.body as { liveContext?: Record<string, unknown> })?.liveContext || {},
        );
        if (lookupAnswer) {
          res.status(200).json({
            text: `${lookupAnswer}\n\nNote: Full AI Q&A is paused because Gemini returned a billing/permission error. Add GROQ_API_KEY in Settings > Secrets or enable billing for Gemini.`,
            model: 'offline-lookup',
            sources: [],
          });
          return;
        }
        res.status(403).json({
          error:
            'Gemini API returned 403: Free tier is not available for this Google Cloud project. Add GROQ_API_KEY in Settings > Secrets or enable billing at https://aistudio.google.com/billing.',
        });
        return;
      }
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/ai/generate-sop', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const body = req.body as {
        title?: string;
        department?: string;
        machineName?: string;
        notes?: string;
        drapExcerpts?: DrapPassageInput[];
      };
      const title = cleanText(body.title, 200).trim();
      if (!title) {
        res.status(400).json({ error: 'SOP title is required.' });
        return;
      }
      const department = cleanText(body.department || 'Production', 80);
      const machineName = cleanText(body.machineName || 'General Equipment', 160);
      const notes = cleanText(body.notes || '', 1500);
      const excerpts = Array.isArray(body.drapExcerpts) ? body.drapExcerpts.slice(0, 4) : [];

      const prompt = [
        `Draft a Sindhco Nutraceuticals Standard Operating Procedure (SOP) in structured JSON.`,
        `Title: ${title}`,
        `Department: ${department}`,
        `Machine / Process: ${machineName}`,
        `Additional Instructions: ${notes || 'Align with DRAP AMHP Rules 2026 Schedule A GMP.'}`,
        excerpts.length > 0
          ? `Reference DRAP Schedule A excerpts:\n${excerpts.map((e) => `${e.ruleRef} (${e.pdfPage}): ${e.text}`).join('\n')}`
          : '',
        `Return ONLY a valid JSON object with a "sections" array of { "heading": string, "content": string } covering: 1. Purpose, 2. Scope, 3. Responsibilities, 4. Safety & Line Clearance, 5. Step-by-Step Procedure, 6. Cleaning & Documentation, 7. References (DRAP AMHP Rules 2026).`,
      ]
        .filter(Boolean)
        .join('\n\n');

      if (!hasAnyAiKey()) {
        res.status(503).json({ error: 'No AI API key configured. Add GROQ_API_KEY, OPENROUTER_API_KEY, or GEMINI_API_KEY in Settings > Secrets.' });
        return;
      }

      const aiResult = await generateAiResponse({
        prompt,
        jsonObject: true,
      });

      const raw = aiResult.text || '';
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      let sections: SopSectionDocInput[] = [];
      if (jsonMatch) {
        try {
          const parsed = JSON.parse(jsonMatch[0]) as { sections?: SopSectionDocInput[] };
          if (Array.isArray(parsed.sections)) {
            sections = parsed.sections
              .filter((s) => s && typeof s.heading === 'string' && typeof s.content === 'string')
              .slice(0, 15);
          }
        } catch {
          sections = [];
        }
      }
      if (sections.length === 0) {
        sections = [
          { heading: '1. Purpose', content: `Define standardized GMP execution for ${title} at Sindhco Nutraceuticals.` },
          { heading: '2. Scope', content: `Applies to ${department} operations involving ${machineName}.` },
          { heading: '3. Responsibilities', content: 'Operator executes steps; Production Officer & QA Officer verify line clearance and logs.' },
          { heading: '4. Procedure', content: raw.trim() || 'Follow verified line clearance, calibrated equipment checks, and log entries.' },
        ];
      }

      res.json({ sections, model: aiResult.model });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to generate SOP draft';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/ai/draft-capa', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const body = req.body as {
        issueType?: string;
        title?: string;
        description?: string;
        batchRef?: string;
      };
      const title = cleanText(body.title, 200).trim();
      if (!title) {
        res.status(400).json({ error: 'Issue title is required.' });
        return;
      }

      if (!hasAnyAiKey()) {
        res.status(503).json({ error: 'No AI API key configured. Add GROQ_API_KEY, OPENROUTER_API_KEY, or GEMINI_API_KEY in Settings > Secrets.' });
        return;
      }

      const prompt = [
        'Draft a concise, inspection-ready CAPA plan for Sindhco Nutraceuticals QA review.',
        `Issue Type: ${cleanText(body.issueType || 'Deviation', 40)}`,
        `Batch / Lot Reference: ${cleanText(body.batchRef || 'N/A', 80)}`,
        `Title: ${title}`,
        `Description: ${cleanText(body.description || '', 1200)}`,
        'Return ONLY JSON: { "impact": string, "rootCause": string, "correctiveAction": string, "capaDraft": string }',
      ].join('\n');

      const aiResult = await generateAiResponse({
        prompt,
        jsonObject: true,
      });

      const raw = aiResult.text || '';
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      let parsed: { impact?: string; rootCause?: string; correctiveAction?: string; capaDraft?: string } = {};
      if (jsonMatch) {
        try {
          parsed = JSON.parse(jsonMatch[0]) as typeof parsed;
        } catch {
          parsed = {};
        }
      }

      res.json({
        impact: parsed.impact || 'Requires QA batch impact assessment against Schedule A GMP limits.',
        rootCause: parsed.rootCause || 'Preliminary investigation pending operator & calibration log review.',
        correctiveAction: parsed.correctiveAction || 'Segregate affected lot/batch and verify SOP compliance before release.',
        capaDraft:
          parsed.capaDraft ||
          raw.trim() ||
          'Immediate containment, documented root cause investigation, preventive SOP training, and 30-day effectiveness verification.',
        model: aiResult.model,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to draft CAPA';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/ai/suggest-drap-tasks', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const body = req.body as {
        focusArea?: string;
        inspectionDate?: string;
        passages?: DrapPassageInput[];
      };
      const passages = Array.isArray(body.passages) ? body.passages.slice(0, 8) : [];
      const focusArea = cleanText(body.focusArea || 'General DRAP AMHP Rules 2026 Inspection Readiness', 200);
      const inspectionDate = cleanText(body.inspectionDate || '2026-12-20', 30);

      if (!hasAnyAiKey()) {
        res.status(503).json({ error: 'No AI API key configured. Add GROQ_API_KEY, OPENROUTER_API_KEY, or GEMINI_API_KEY in Settings > Secrets.' });
        return;
      }

      const prompt = [
        'Extract concrete regulatory compliance action tasks strictly from the provided DRAP AMHP Rules 2026 passages.',
        `Focus Area: ${focusArea}`,
        `Target Inspection Date: ${inspectionDate}`,
        `Passages:\n${passages.map((p) => `[${p.ruleRef} | ${p.originalPage}, ${p.pdfPage}] ${p.text}`).join('\n\n')}`,
        'Return ONLY JSON: { "tasks": [ { "title": string, "ruleRef": string, "pageRef": string, "evidenceNeeded": string, "owner": string } ] } (max 5 tasks). Only cite ruleRef and pageRef directly present in the passages above.',
      ].join('\n\n');

      const aiResult = await generateAiResponse({
        prompt,
        jsonObject: true,
      });

      const raw = aiResult.text || '';
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      let tasks: Array<{ title: string; ruleRef: string; pageRef: string; evidenceNeeded: string; owner: string }> = [];
      if (jsonMatch) {
        try {
          const parsed = JSON.parse(jsonMatch[0]) as { tasks?: typeof tasks };
          if (Array.isArray(parsed.tasks)) {
            tasks = parsed.tasks.slice(0, 5);
          }
        } catch {
          tasks = [];
        }
      }

      res.json({ tasks, model: aiResult.model });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to extract DRAP tasks';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/docs/generate-bmr-docx', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const body = req.body as {
        productName: string;
        dosageForm: string;
        bmrNo: string;
        batchNo: string;
        batchSize: number;
        batchUnit: string;
        packSize: number;
        packConfig: string;
        shelfLifeMonths: number;
        revision: string;
        effectiveDate: string;
        form7Ref: string;
        ingredients: BmrIngredientDocInput[];
        manualReviewItems: string[];
        stages: string[];
      };

      const productName = cleanText(body.productName || 'Sindhco Product', 180);
      const bmrNo = cleanText(body.bmrNo || 'DRAFT-BMR', 40);
      const batchNo = cleanText(body.batchNo || 'TBD', 60);
      const ingredients = Array.isArray(body.ingredients) ? body.ingredients : [];
      const manualReviewItems = Array.isArray(body.manualReviewItems) ? body.manualReviewItems : [];
      const stages = Array.isArray(body.stages) ? body.stages : [];

      const headerTable = new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            children: [
              makeTableCell('Company', true, true),
              makeTableCell('Sindhco Nutraceuticals'),
              makeTableCell('Document Status', true, true),
              makeTableCell('DRAFT — NOT FOR PRODUCTION UNTIL QA APPROVED', true),
            ],
          }),
          new TableRow({
            children: [
              makeTableCell('Product Name', true, true),
              makeTableCell(productName, true),
              makeTableCell('Dosage Form', true, true),
              makeTableCell(cleanText(body.dosageForm, 40)),
            ],
          }),
          new TableRow({
            children: [
              makeTableCell('BMR No.', true, true),
              makeTableCell(bmrNo, true),
              makeTableCell('Batch No.', true, true),
              makeTableCell(batchNo, true),
            ],
          }),
          new TableRow({
            children: [
              makeTableCell('Batch Size', true, true),
              makeTableCell(`${body.batchSize} ${cleanText(body.batchUnit, 20)}`),
              makeTableCell('Pack Size & Config', true, true),
              makeTableCell(`${body.packSize} (${cleanText(body.packConfig, 100)})`),
            ],
          }),
          new TableRow({
            children: [
              makeTableCell('Form 7 Ref', true, true),
              makeTableCell(cleanText(body.form7Ref || 'DRAP Form 7', 60)),
              makeTableCell('Revision / Effective', true, true),
              makeTableCell(`${cleanText(body.revision || 'Rev-01', 20)} / ${cleanText(body.effectiveDate || formatServerDateDisplay(new Date()), 30)}`),
            ],
          }),
          new TableRow({
            children: [
              makeTableCell('Shelf Life', true, true),
              makeTableCell(`${body.shelfLifeMonths || 24} months`),
              makeTableCell('Mfg / Exp Pattern', true, true),
              makeTableCell('MM-YY / MM-YY (e.g. 11-26 / 10-28)'),
            ],
          }),
        ],
      });

      const formulaRows = [
        new TableRow({
          children: [
            makeTableCell('Sr.', true, true),
            makeTableCell('Ingredient Name', true, true),
            makeTableCell('Role', true, true),
            makeTableCell('Label Claim / Base', true, true),
            makeTableCell('Scaled Batch Qty', true, true),
          ],
        }),
        ...ingredients.map(
          (ing, idx) =>
            new TableRow({
              children: [
                makeTableCell(String(idx + 1)),
                makeTableCell(ing.name),
                makeTableCell(ing.role),
                makeTableCell(ing.labelClaimPerUnit || '-'),
                makeTableCell(`${Number(ing.scaledQty).toFixed(3)} ${ing.unit}`, true),
              ],
            }),
        ),
      ];

      const rmsRows = [
        new TableRow({
          children: [
            makeTableCell('Sr.', true, true),
            makeTableCell('Material Description', true, true),
            makeTableCell('Required Qty (Synced)', true, true),
            makeTableCell('GRN No.', true, true),
            makeTableCell('QC Release No.', true, true),
          ],
        }),
        ...ingredients.map(
          (ing, idx) =>
            new TableRow({
              children: [
                makeTableCell(String(idx + 1)),
                makeTableCell(ing.name),
                makeTableCell(`${Number(ing.scaledQty).toFixed(3)} ${ing.unit}`),
                makeTableCell('________________'),
                makeTableCell('________________'),
              ],
            }),
        ),
      ];

      const stageRows = [
        new TableRow({
          children: [
            makeTableCell('Stage', true, true),
            makeTableCell('Line Clearance QA Sign', true, true),
            makeTableCell('Date (DD-MMM-YYYY) & 24h Time', true, true),
            makeTableCell('Verified By', true, true),
          ],
        }),
        ...stages.map(
          (st, idx) =>
            new TableRow({
              children: [
                makeTableCell(`${idx + 1}. ${st}`, true),
                makeTableCell('[ ] Cleared   QA: __________'),
                makeTableCell('Date: __________  Time: ______'),
                makeTableCell('Prod: __________'),
              ],
            }),
        ),
      ];

      const doc = new Document({
        sections: [
          {
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    text: 'DRAFT — NOT FOR PRODUCTION UNTIL QA APPROVED',
                    bold: true,
                    color: 'B91C1C',
                    size: 24,
                  }),
                ],
              }),
              new Paragraph({
                heading: HeadingLevel.HEADING_1,
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    text: `SINDHCO NUTRACEUTICALS — BATCH MANUFACTURING RECORD`,
                    bold: true,
                    size: 28,
                  }),
                ],
              }),
              new Paragraph({ text: '' }),
              headerTable,
              new Paragraph({ text: '' }),
              new Paragraph({
                heading: HeadingLevel.HEADING_2,
                children: [new TextRun({ text: '1. Synchronized Master Formula Table', bold: true })],
              }),
              new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: formulaRows }),
              new Paragraph({ text: '' }),
              new Paragraph({
                heading: HeadingLevel.HEADING_2,
                children: [new TextRun({ text: '2. Synchronized Raw Material Store (RMS) Requisition & Dispensing Slip', bold: true })],
              }),
              new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: rmsRows }),
              new Paragraph({ text: '' }),
              new Paragraph({
                heading: HeadingLevel.HEADING_2,
                children: [new TextRun({ text: '3. Manual Review Checklist Before QA Release', bold: true })],
              }),
              ...(manualReviewItems.length > 0
                ? manualReviewItems.map((item) => new Paragraph({ text: `• [ ] ${item}` }))
                : [new Paragraph({ text: '• [ ] Verify all weights, vessel capacities, and packaging line clearance.' })]),
              new Paragraph({ text: '' }),
              new Paragraph({
                heading: HeadingLevel.HEADING_2,
                children: [new TextRun({ text: '4. Manufacturing & Line Clearance Execution Log', bold: true })],
              }),
              new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: stageRows }),
            ],
          },
        ],
      });

      const buffer = await Packer.toBuffer(doc);
      const safeName = productName.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
      const fileName = `BMR_for_${safeName}_${body.batchSize}_${cleanText(body.batchUnit, 12)}.docx`;

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.send(buffer);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to build BMR Word document';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/docs/generate-sop-docx', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const body = req.body as {
        sopNumber: string;
        title: string;
        department: string;
        version: string;
        effectiveDate: string;
        reviewDate: string;
        status: string;
        approvedBy?: string;
        sections: SopSectionDocInput[];
      };

      const sopNumber = cleanText(body.sopNumber || 'SN/SOP/NEW', 60);
      const title = cleanText(body.title || 'Standard Operating Procedure', 200);
      const sections = Array.isArray(body.sections) ? body.sections : [];

      const metaTable = new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            children: [
              makeTableCell('Sindhco Nutraceuticals', true, true),
              makeTableCell('STANDARD OPERATING PROCEDURE', true, true),
              makeTableCell('SOP Number', true, true),
              makeTableCell(sopNumber, true),
            ],
          }),
          new TableRow({
            children: [
              makeTableCell('Title', true, true),
              makeTableCell(title, true),
              makeTableCell('Department', true, true),
              makeTableCell(cleanText(body.department, 80)),
            ],
          }),
          new TableRow({
            children: [
              makeTableCell('Version / Status', true, true),
              makeTableCell(`${cleanText(body.version, 20)} (${cleanText(body.status, 30)})`),
              makeTableCell('Effective / Review', true, true),
              makeTableCell(`${cleanText(body.effectiveDate, 30)} / ${cleanText(body.reviewDate, 30)}`),
            ],
          }),
        ],
      });

      const doc = new Document({
        sections: [
          {
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    text: body.status === 'Approved' ? 'CONTROLLED QA COPY' : 'DRAFT — PENDING QA APPROVAL',
                    bold: true,
                    color: body.status === 'Approved' ? '15803D' : 'B91C1C',
                    size: 22,
                  }),
                ],
              }),
              metaTable,
              new Paragraph({ text: '' }),
              ...sections.flatMap((sec) => [
                new Paragraph({
                  heading: HeadingLevel.HEADING_2,
                  children: [new TextRun({ text: sec.heading, bold: true })],
                }),
                new Paragraph({
                  text: sec.content,
                }),
                new Paragraph({ text: '' }),
              ]),
              new Paragraph({
                text: `Approved By: ${cleanText(body.approvedBy || 'Pending QA Sign-off', 160)}`,
              }),
            ],
          },
        ],
      });

      const buffer = await Packer.toBuffer(doc);
      const safeSop = sopNumber.replace(/[^a-zA-Z0-9]+/g, '_');
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      res.setHeader('Content-Disposition', `attachment; filename="${safeSop}.docx"`);
      res.send(buffer);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to build SOP Word document';
      res.status(500).json({ error: msg });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const disableHmr = process.env.DISABLE_HMR === 'true' || Boolean(process.env.K_SERVICE || process.env.APP_URL);
    if (disableHmr && !process.env.DISABLE_HMR) {
      process.env.DISABLE_HMR = 'true';
    }
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : true,
        ws: disableHmr ? false : undefined,
      },
      appType: 'spa',
    });
    if (disableHmr) {
      app.get('/@vite/client', async (_req: Request, res: Response, next) => {
        try {
          const result = await vite.transformRequest('/@vite/client');
          if (!result?.code) {
            next();
            return;
          }
          const patched = result.code.replace(
            /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
            'const transport = normalizeModuleRunnerTransport({ connect() {}, disconnect() {}, send() {} });',
          );
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.send(patched);
        } catch {
          next();
        }
      });
    }
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SP AI server listening on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SP AI server:', err);
  process.exit(1);
});
