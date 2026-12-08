const express = require('express');
const { GoogleGenAI, ThinkingLevel } = require('@google/genai');
const { supabase } = require('../config/supabase');
const {
  fetchAbroviaCatalogContext,
  extractConversationProfile,
  formatStudentProfileSection,
  buildAbroviaSystemInstruction,
} = require('../utils/abroviaPrompt');

const router = express.Router();

const PRIMARY_MODEL = (process.env.GEMINI_MODEL || '').trim() || 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.5-flash-lite';
const TRANSIENT_RETRY_DELAY_MS = 2000;

function getGenAIClient() {
  const apiKey = process.env.GEMINI_API_KEY ? process.env.GEMINI_API_KEY.trim() : '';
  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    return null;
  }
  return new GoogleGenAI({ apiKey });
}

function normalizeMessages(rawMessages) {
  if (!Array.isArray(rawMessages)) {
    return [];
  }

  const normalized = [];
  for (const item of rawMessages) {
    if (!item || typeof item.text !== 'string') continue;
    const text = item.text.trim();
    if (!text) continue;

    const role =
      item.role === 'model' || item.role === 'assistant' ? 'model' : 'user';

    // Gemini expects conversation history to start with a user turn
    if (normalized.length === 0 && role !== 'user') {
      continue;
    }

    const previous = normalized[normalized.length - 1];
    if (previous && previous.role === role) {
      previous.parts[0].text += `\n\n${text}`;
    } else {
      normalized.push({
        role,
        parts: [{ text }],
      });
    }
  }

  return normalized;
}

/**
 * Strictly optional Bearer token lookup.
 * If the student is logged out, or the token is invalid/expired, skip silently and return null.
 */
async function getOptionalUserProfile(req) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
      return null;
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return null;
    }

    const { data: authData, error: authError } = await supabase.auth.getUser(token);
    if (authError || !authData?.user) {
      return null;
    }

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select(
        'education_level, gpa, ielts_score, preferred_country_id, preferred_degree_level, preferred_field, budget_max, country:countries(name)'
      )
      .eq('id', authData.user.id)
      .maybeSingle();

    if (profileError || !profile) {
      return null;
    }

    return {
      ...profile,
      preferred_country_name: profile.country?.name || null,
    };
  } catch {
    return null;
  }
}

function getErrorStatus(err) {
  return Number(err?.status || err?.statusCode || err?.cause?.status || 0) || 500;
}

function isTimeoutError(err) {
  const msg = String(err?.message || '').toLowerCase();
  return (
    err?.name === 'AbortError' ||
    err?.code === 'ETIMEDOUT' ||
    err?.cause?.code === 'ETIMEDOUT' ||
    msg.includes('timeout') ||
    msg.includes('timed out')
  );
}

function isTransientError(err) {
  const status = getErrorStatus(err);
  if (status === 502 || status === 503) return true;
  const code = err?.code || err?.cause?.code || '';
  return ['ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND', 'UND_ERR_CONNECT_TIMEOUT'].includes(code);
}

async function generateWithFallback(ai, requestPayload) {
  try {
    return await ai.models.generateContent({
      ...requestPayload,
      model: PRIMARY_MODEL,
    });
  } catch (err) {
    const status = getErrorStatus(err);

    // On 503 (model overloaded) or 429 (rate/quota limit), immediately fall back to gemini-3.5-flash-lite
    if ((status === 503 || status === 429) && PRIMARY_MODEL !== FALLBACK_MODEL) {
      console.warn(
        `[chat] Primary model "${PRIMARY_MODEL}" returned ${status}; falling back to "${FALLBACK_MODEL}".`,
        { message: err?.message }
      );
      return await ai.models.generateContent({
        ...requestPayload,
        model: FALLBACK_MODEL,
      });
    }

    // For other transient 502/network errors, allow 1 retry (~2s)
    if (status !== 429 && isTransientError(err)) {
      console.warn('[chat] Transient upstream error; retrying once in 2s:', {
        status,
        model: PRIMARY_MODEL,
        message: err?.message,
      });
      await new Promise((resolve) => setTimeout(resolve, TRANSIENT_RETRY_DELAY_MS));
      return await ai.models.generateContent({
        ...requestPayload,
        model: PRIMARY_MODEL,
      });
    }

    throw err;
  }
}

// POST /api/chat
router.post('/', async (req, res) => {
  const rawMessages = Array.isArray(req.body?.messages) ? req.body.messages : [];
  const contents = normalizeMessages(rawMessages);

  if (contents.length === 0) {
    return res.status(400).json({
      error: 'Request must include a non-empty messages array with at least one user message.',
      code: 'INVALID_INPUT',
      reply: 'Please enter a question about universities, countries, programs, or scholarships.',
    });
  }

  const ai = getGenAIClient();
  if (!ai) {
    console.warn('[chat] Request rejected: GEMINI_API_KEY is missing or unconfigured.');
    return res.status(503).json({
      error: 'GEMINI_API_KEY is not configured on the server.',
      code: 'MISSING_API_KEY',
      reply:
        'Abrovia AI is not configured yet. Please browse our [Universities](/universities) or [Scholarships](/scholarships) pages, or contact **support@abrovia.com**.',
    });
  }

  try {
    const [catalogResult, savedProfile] = await Promise.all([
      fetchAbroviaCatalogContext(supabase).catch((dbErr) => {
        console.error('[chat] Failed to fetch Supabase catalog context:', dbErr?.message || dbErr);
        return null;
      }),
      getOptionalUserProfile(req),
    ]);

    if (!catalogResult) {
      return res.status(503).json({
        error: 'Catalog data is temporarily unavailable.',
        code: 'DATABASE_UNAVAILABLE',
        reply:
          "I couldn't load Abrovia's university and scholarship database right now, so I can't verify live program details. Please click **Retry** shortly or browse [Universities](/universities).",
      });
    }

    const studentMemory = extractConversationProfile(rawMessages, savedProfile);
    const studentProfileSection = formatStudentProfileSection(studentMemory);
    const systemInstruction = buildAbroviaSystemInstruction(catalogResult, studentProfileSection);

    const response = await generateWithFallback(ai, {
      contents,
      config: {
        systemInstruction,
        // Use LOW thinking level for snappy advisor responses; omit low maxOutputTokens cap so thinking tokens never truncate replies
        thinkingConfig: {
          thinkingLevel: ThinkingLevel.LOW,
        },
      },
    });

    const replyText = response?.text?.trim();

    if (!replyText) {
      console.error('[chat] Gemini API returned an empty response.');
      return res.status(502).json({
        error: 'Model returned an empty response.',
        code: 'EMPTY_RESPONSE',
        reply: 'Abrovia AI returned an empty response. Please click **Retry** to try again.',
      });
    }

    return res.status(200).json({ reply: replyText });
  } catch (err) {
    const status = getErrorStatus(err);
    const timeout = isTimeoutError(err);

    console.error('[chat] Gemini API error:', {
      status,
      code: err?.code || err?.cause?.code || null,
      message: err?.message || String(err),
      cause: err?.cause?.message || null,
    });

    if (status === 429) {
      return res.status(429).json({
        error: 'Rate limit or quota exceeded.',
        code: 'RATE_LIMIT',
        reply:
          'Abrovia AI has hit a temporary rate limit. Please wait a few seconds and click **Retry**, or browse [Universities](/universities) and [Scholarships](/scholarships).',
      });
    }

    if (timeout) {
      return res.status(504).json({
        error: 'Upstream AI request timed out.',
        code: 'TIMEOUT',
        reply: 'The request timed out before finishing. Please click **Retry** to try again.',
      });
    }

    if (status === 401 || status === 403) {
      return res.status(502).json({
        error: 'Invalid or unauthorized Gemini API key.',
        code: 'AUTH_ERROR',
        reply:
          'Abrovia AI is temporarily unavailable due to a configuration issue. Please contact **support@abrovia.com**.',
      });
    }

    if (status === 500 || status === 502 || status === 503) {
      return res.status(status).json({
        error: 'Temporary upstream AI service error.',
        code: 'UPSTREAM_UNAVAILABLE',
        reply:
          'Abrovia AI is temporarily unavailable from the model provider. Please click **Retry** in a moment.',
      });
    }

    return res.status(502).json({
      error: 'Failed to generate advisor response.',
      code: 'UNKNOWN_ERROR',
      reply:
        "I couldn't complete that response right now. Please click **Retry** or browse [Universities](/universities).",
    });
  }
});

module.exports = router;
