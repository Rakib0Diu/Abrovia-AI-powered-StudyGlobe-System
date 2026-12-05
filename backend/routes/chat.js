const express = require('express');
const { GoogleGenAI, ThinkingLevel } = require('@google/genai');
const { supabase } = require('../config/supabase');
const {
  fetchAbroviaCatalogContext,
  buildAbroviaSystemInstruction,
} = require('../utils/abroviaPrompt');

const router = express.Router();

const MODEL_NAME = 'gemini-4-hydrogen';
const FALLBACK_SUPPORT_MESSAGE =
  "I'm having trouble connecting right now. Please try again in a moment, or email **support@abrovia.com** for assistance.";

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

// POST /api/chat
router.post('/', async (req, res) => {
  const contents = normalizeMessages(req.body?.messages);

  if (contents.length === 0) {
    return res.status(400).json({
      error: 'Request must include a non-empty messages array with at least one user message.',
      reply: 'Please enter a question about universities, countries, programs, or scholarships.',
    });
  }

  const ai = getGenAIClient();
  if (!ai) {
    console.warn('[chat] Request rejected: GEMINI_API_KEY is missing or unconfigured.');
    return res.status(503).json({
      error: 'GEMINI_API_KEY is not configured on the server.',
      reply:
        'Abrovia AI is not configured yet. Please browse our [Universities](/universities) or [Scholarships](/scholarships) pages, or contact **support@abrovia.com**.',
    });
  }

  try {
    let catalogContext = '';
    try {
      catalogContext = await fetchAbroviaCatalogContext(supabase);
    } catch (dbErr) {
      console.error('[chat] Failed to fetch Supabase catalog context:', dbErr?.message || dbErr);
      catalogContext =
        '=== LIVE ABROVIA CATALOG DATA ===\nCatalog temporarily unavailable. Advise the user cleanly and invite them to browse Abrovia pages or contact support@abrovia.com.';
    }

    const systemInstruction = buildAbroviaSystemInstruction(catalogContext);

    const response = await ai.models.generateContent({
      model: MODEL_NAME,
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
      return res.status(502).json({
        error: 'Model returned an empty response.',
        reply: FALLBACK_SUPPORT_MESSAGE,
      });
    }

    return res.status(200).json({ reply: replyText });
  } catch (err) {
    const status = err?.status || err?.statusCode || 500;
    console.error('[chat] Gemini API error:', err?.message || err);

    if (status === 429) {
      return res.status(429).json({
        error: 'Rate limit exceeded.',
        reply:
          "Abrovia AI is handling a high volume of questions right now. Please wait a few seconds and try again, or browse [Universities](/universities).",
      });
    }

    if (status === 401 || status === 403) {
      return res.status(502).json({
        error: 'Invalid or unauthorized Gemini API key.',
        reply:
          'Abrovia AI is temporarily unavailable due to a configuration issue. Please contact **support@abrovia.com**.',
      });
    }

    return res.status(502).json({
      error: 'Failed to generate advisor response.',
      reply: FALLBACK_SUPPORT_MESSAGE,
    });
  }
});

module.exports = router;
