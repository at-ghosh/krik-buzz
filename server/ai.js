const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_MODEL = 'openai/gpt-oss-20b';
const REQUEST_TIMEOUT_MS = 4000;

// Fast local fallback filter: catches obvious abuse even when Groq is unset or down.
// Word boundaries avoid flagging innocent sports slang (e.g. "killed that ball", "class").
const ABUSIVE_PATTERNS = [
  /\b(?:fuck(?:ing|er|ers|ed|off)?|motherfuck(?:er|ers|ing)?)\b/i,
  /\b(?:shit(?:ty|head)?|bullshit)\b/i,
  /\b(?:bitch(?:es|ing)?|bastard(?:s)?|asshole(?:s)?|dickhead(?:s)?|cunt(?:s)?)\b/i,
  /\b(?:slut(?:s)?|whore(?:s)?|retard(?:ed|s)?|faggot(?:s)?|nigger(?:s)?)\b/i,
  /\b(?:kill\s+yourself|kys|go\s+die|i(?:\s+will|'ll)\s+kill\s+you)\b/i,
  /\b(?:you(?:'re|\s+are)\s+(?:an?\s+)?(?:idiot|moron|loser|stupid))\b/i,
];

function checkLocalFilter(text) {
  return ABUSIVE_PATTERNS.some((re) => re.test(text));
}

function parseJsonResponse(raw) {
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  return JSON.parse(cleaned);
}

export async function groqChat({
  model = process.env.GROQ_MODEL || DEFAULT_MODEL,
  messages,
  maxTokens = 384,
  temperature = 0,
  json = false,
  timeoutMs = REQUEST_TIMEOUT_MS,
}) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new Error('GROQ_API_KEY not set');

  const body = {
    model,
    messages,
    max_completion_tokens: maxTokens,
    temperature,
  };
  if (model.startsWith('openai/gpt-oss')) {
    body.reasoning_effort = 'low';
  }
  if (json) {
    body.response_format = { type: 'json_object' };
  }

  const res = await fetch(GROQ_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Groq HTTP ${res.status}: ${errText.slice(0, 160)}`);
  }

  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('Groq returned empty content');
  }
  return content.trim();
}

export async function moderateChat(text) {
  if (checkLocalFilter(text)) {
    return {
      allowed: false,
      reason: 'Message blocked for abusive language.',
      source: 'local',
    };
  }

  if (!process.env.GROQ_API_KEY) {
    return { allowed: true, source: 'fallback' };
  }

  const model = process.env.GROQ_MODERATION_MODEL || process.env.GROQ_MODEL || DEFAULT_MODEL;
  try {
    if (model.toLowerCase().includes('llama-guard')) {
      const verdict = await groqChat({
        model,
        messages: [{ role: 'user', content: text }],
        maxTokens: 64,
      });
      if (/^unsafe\b/i.test(verdict)) {
        return {
          allowed: false,
          reason: 'Message blocked by safety moderation.',
          source: 'groq',
        };
      }
      return { allowed: true, source: 'groq' };
    }

    const raw = await groqChat({
      model,
      json: true,
      maxTokens: 384,
      messages: [
        {
          role: 'system',
          content:
            'You moderate a live cricket match fan chat. Allow friendly banter, excitement, criticism of cricket plays, and harmless sports slang (like "killed that ball", "smashed it", "destroyed the bowler"). Block harassment, personal insults, profanity, hate speech, slurs, threats, self-harm, or sexual abuse. Reply with JSON only: {"flagged": boolean, "reason": string}.',
        },
        { role: 'user', content: text },
      ],
    });
    const parsed = parseJsonResponse(raw);
    if (parsed?.flagged === true) {
      return {
        allowed: false,
        reason:
          typeof parsed.reason === 'string' && parsed.reason.trim()
            ? parsed.reason.trim().slice(0, 120)
            : 'Message blocked by moderation.',
        source: 'groq',
      };
    }
    return { allowed: true, source: 'groq' };
  } catch (err) {
    console.warn('Moderation AI unavailable, using local fallback:', err.message);
    return { allowed: true, source: 'fallback' };
  }
}
