import { useSyncExternalStore } from 'react'

export type AiProvider = 'groq' | 'openrouter'

/**
 * Keys and models for voice logging. Kept in localStorage, not the database, so they are never
 * written to a backup file. They only ever leave the phone to go to Groq or OpenRouter.
 */
export interface AiSettings {
  groqKey: string
  openrouterKey: string
  /** Which service works out the foods from what you said. Voice always uses Groq. */
  provider: AiProvider
  groqModel: string
  openrouterModel: string
}

export const DEFAULT_AI: AiSettings = {
  groqKey: '',
  openrouterKey: '',
  provider: 'groq',
  groqModel: 'openai/gpt-oss-120b',
  // OpenRouter's router that picks any working free model, so a retired model never breaks logging.
  openrouterModel: 'openrouter/free',
}

const STORAGE_KEY = 'cal-track-ai'
const listeners = new Set<() => void>()
let cached: { raw: string | null; value: AiSettings } | null = null

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

export function loadAi(): AiSettings {
  const raw = storage()?.getItem(STORAGE_KEY) ?? null
  if (cached && cached.raw === raw) return cached.value
  let value = DEFAULT_AI
  if (raw) {
    try {
      value = { ...DEFAULT_AI, ...(JSON.parse(raw) as Partial<AiSettings>) }
    } catch {
      value = DEFAULT_AI
    }
  }
  cached = { raw, value }
  return value
}

export function saveAi(patch: Partial<AiSettings>): AiSettings {
  const next = { ...loadAi(), ...patch }
  storage()?.setItem(STORAGE_KEY, JSON.stringify(next))
  listeners.forEach((l) => l())
  return next
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useAiSettings(): AiSettings {
  return useSyncExternalStore(subscribe, loadAi, loadAi)
}

export interface ChatConfig {
  provider: AiProvider
  url: string
  key: string
  model: string
}

/** The service to use for working out foods: your chosen one, or the other if only it has a key. */
export function chatConfig(s: AiSettings): ChatConfig | null {
  const groq: ChatConfig | null = s.groqKey.trim()
    ? { provider: 'groq', url: 'https://api.groq.com/openai/v1/chat/completions', key: s.groqKey.trim(), model: s.groqModel.trim() || DEFAULT_AI.groqModel }
    : null
  const openrouter: ChatConfig | null = s.openrouterKey.trim()
    ? {
        provider: 'openrouter',
        url: 'https://openrouter.ai/api/v1/chat/completions',
        key: s.openrouterKey.trim(),
        model: s.openrouterModel.trim() || DEFAULT_AI.openrouterModel,
      }
    : null
  return s.provider === 'openrouter' ? (openrouter ?? groq) : (groq ?? openrouter)
}

/** Voice needs a Groq key (Whisper). Without one you can still type or use the keyboard's mic. */
export const canRecord = (s: AiSettings) => s.groqKey.trim().length > 0
