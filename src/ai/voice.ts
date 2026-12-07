import { AiError, errorMessage } from './parse'

/** Formats to record in, best first. iPhone Safari records audio/mp4; others usually webm. */
const TYPES = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg']

export interface Recording {
  /** Stops recording and returns the clip. */
  stop: () => Promise<Blob>
  /** Stops and throws the clip away. */
  cancel: () => void
}

export async function startRecording(): Promise<Recording> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    throw new AiError("This phone can't record here. Type it, or use the keyboard's mic.")
  }
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  } catch {
    throw new AiError('Cal Track needs the microphone. Allow it when asked, or in iPhone Settings > Safari.')
  }
  const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported?.(t))
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
  const chunks: Blob[] = []
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data)
  recorder.start()
  const release = () => stream.getTracks().forEach((t) => t.stop())

  return {
    stop: () =>
      new Promise((resolve) => {
        recorder.onstop = () => {
          release()
          resolve(new Blob(chunks, { type: recorder.mimeType || mimeType || 'audio/mp4' }))
        }
        recorder.stop()
      }),
    cancel: () => {
      recorder.onstop = release
      if (recorder.state !== 'inactive') recorder.stop()
      else release()
    },
  }
}

const extension = (type: string) => (type.includes('webm') ? 'webm' : type.includes('ogg') ? 'ogg' : 'm4a')

/** Food words that help Whisper spell what you said. */
const VOCAB = 'Food diary. Tesco, Sainsbury\'s, Aldi, Lidl, Asda, M&S, Greggs, Warburtons, Weetabix, flat white, semi-skimmed.'

/** Turns a clip into text with Groq's free Whisper. */
export async function transcribe(clip: Blob, key: string, signal?: AbortSignal): Promise<string> {
  const form = new FormData()
  form.append('file', clip, `clip.${extension(clip.type)}`)
  form.append('model', 'whisper-large-v3-turbo')
  form.append('language', 'en')
  form.append('prompt', VOCAB)
  form.append('response_format', 'json')
  let res: Response
  try {
    res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key.trim()}` },
      body: form,
      signal,
    })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new AiError('No connection. Check your internet and try again.')
  }
  if (!res.ok) throw new AiError(errorMessage(res.status, 'whisper'))
  const data = (await res.json()) as { text?: string }
  return (data.text ?? '').trim()
}
