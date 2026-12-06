// Voice input on the board, for Pro: the page records the person speaking an answer or a message
// (WAV, mono 16-bit at 16 kHz, its silence at the edges cut off) and this writes it down.
//   POST /speech  multipart form: audio (the WAV), lang (the board's language, "ru", "en"…)
//   → { text } | { error: 'sign_in' | 'pro' | 'bad_audio' | 'not_configured' | 'failed' | 'nothing_heard' }
// The recording goes to a speech model through OpenRouter and is stored nowhere. Parakeet Ultra
// (0.1 cent a minute) for the languages it knows, hearing the language itself; Whisper Large v3
// Turbo, told the language, for the others (Chinese, Japanese, Korean, Thai, Vietnamese, Turkish)
// and when Parakeet fails. As Karabas does (logic/dictation.py there).
// Function secret: OPENROUTER_API_KEY.
import { createClient } from 'npm:@supabase/supabase-js@2.117.2'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const OPENROUTER = 'https://openrouter.ai/api/v1/audio/transcriptions'
const MODEL = 'moondream/parakeet-ultra'
const MODEL_LANGUAGES = new Set(['bg', 'hr', 'cs', 'da', 'nl', 'en', 'et', 'fi', 'fr', 'de', 'el', 'hu', 'it', 'lv', 'lt', 'mt', 'pl', 'pt', 'ro',
  'sk', 'sl', 'es', 'sv', 'ru', 'uk'])
const FALLBACK = 'openai/whisper-large-v3-turbo'
const MAX_BYTES = 10 * 1024 * 1024 // about five minutes of speech at 32 KB a second

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, apikey, x-client-info',
  'access-control-allow-methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } })

// Pro now: the plan is Pro and its end, if any, is still ahead (as src/billing.js reads it).
async function isPro(userId: string) {
  const { data } = await admin.from('accounts').select('plan, pro_until').eq('user_id', userId).maybeSingle()
  return data?.plan === 'pro' && (!data.pro_until || Date.parse(data.pro_until) > Date.now())
}

function base64(bytes: Uint8Array) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

async function transcribe(wav: string, model: string, language: string | null) {
  const res = await fetch(OPENROUTER, {
    method: 'POST',
    headers: { authorization: `Bearer ${Deno.env.get('OPENROUTER_API_KEY')}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model, input_audio: { data: wav, format: 'wav' }, ...(language && { language }) }),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`${model}: ${res.status} ${JSON.stringify(body).slice(0, 300)}`)
  return String(body.text ?? body.data?.text ?? '').trim()
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
  if (req.method !== 'POST') return json({ error: 'not_found' }, 404)
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer /, '')
  const { data: { user } } = await admin.auth.getUser(token)
  if (!user) return json({ error: 'sign_in' }, 401)
  if (!await isPro(user.id)) return json({ error: 'pro' }, 403)
  if (!Deno.env.get('OPENROUTER_API_KEY')) return json({ error: 'not_configured' }, 503)

  const form = await req.formData().catch(() => null)
  const audio = form?.get('audio')
  if (!(audio instanceof File) || !audio.size || audio.size > MAX_BYTES || !/^audio\/(x-)?wav\b/.test(audio.type)) return json({ error: 'bad_audio' }, 400)
  const lang = String(form?.get('lang') ?? '').toLowerCase().slice(0, 2)
  const wav = base64(new Uint8Array(await audio.arrayBuffer()))

  let text: string
  try {
    if (MODEL_LANGUAGES.has(lang) || !lang) {
      try { text = await transcribe(wav, MODEL, null) } catch (e) {
        console.warn(`speech: ${(e as Error).message}; ${FALLBACK} instead`)
        text = await transcribe(wav, FALLBACK, lang || null)
      }
    } else text = await transcribe(wav, FALLBACK, lang)
  } catch (e) {
    console.error(`speech: ${(e as Error).message}`)
    return json({ error: 'failed' }, 502)
  }
  return text ? json({ text }) : json({ error: 'nothing_heard' }, 422)
})
