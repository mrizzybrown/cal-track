import { useState } from 'react'
import { AiError, heardFoods } from '../ai/parse'
import { chatConfig, DEFAULT_AI, saveAi, useAiSettings, type AiProvider, type AiSettings } from '../ai/settings'

type TestState = { status: 'idle' } | { status: 'testing' } | { status: 'ok'; message: string } | { status: 'error'; message: string }

/** Settings for voice logging: free API keys, which service works out foods, and a test. */
export function AiSection() {
  const ai = useAiSettings()
  const [test, setTest] = useState<TestState>({ status: 'idle' })
  const [showModels, setShowModels] = useState(false)
  const bothKeys = ai.groqKey.trim() && ai.openrouterKey.trim()

  async function runTest() {
    const cfg = chatConfig(ai)
    if (!cfg) return
    setTest({ status: 'testing' })
    try {
      const heard = await heardFoods('a banana', cfg)
      const item = heard.items[0]
      setTest(
        item
          ? { status: 'ok', message: `Working. ${cfg.provider === 'groq' ? 'Groq' : 'OpenRouter'} says a banana is about ${item.kcal} kcal.` }
          : { status: 'error', message: 'Connected, but the reply had no food in it. Try another model.' },
      )
    } catch (e) {
      setTest({ status: 'error', message: e instanceof AiError ? e.message : 'Something went wrong.' })
    }
  }

  return (
    <>
      <h2 className="section-title">Voice logging</h2>
      <section className="card form">
        <KeyField
          id="groq-key"
          label="Groq key"
          value={ai.groqKey}
          onSave={(groqKey) => {
            saveAi({ groqKey })
            setTest({ status: 'idle' })
          }}
        />
        <KeyField
          id="openrouter-key"
          label="OpenRouter key"
          optional
          value={ai.openrouterKey}
          onSave={(openrouterKey) => {
            saveAi({ openrouterKey })
            setTest({ status: 'idle' })
          }}
        />
        {bothKeys && (
          <div className="field">
            <span className="field-label">Work out foods with</span>
            <div className="segmented" role="radiogroup" aria-label="Work out foods with">
              {(['groq', 'openrouter'] as AiProvider[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={ai.provider === p}
                  className={ai.provider === p ? 'seg active' : 'seg'}
                  onClick={() => {
                    saveAi({ provider: p })
                    setTest({ status: 'idle' })
                  }}
                >
                  {p === 'groq' ? 'Groq' : 'OpenRouter'}
                </button>
              ))}
            </div>
          </div>
        )}
        {showModels && (
          <>
            <ModelField id="groq-model" label="Groq model" field="groqModel" ai={ai} />
            <ModelField id="openrouter-model" label="OpenRouter model" field="openrouterModel" ai={ai} />
          </>
        )}
        {chatConfig(ai) && (
          <button type="button" className="secondary-button" disabled={test.status === 'testing'} onClick={runTest}>
            {test.status === 'testing' ? 'Testing…' : 'Test'}
          </button>
        )}
        {(test.status === 'ok' || test.status === 'error') && (
          <p className={test.status === 'error' ? 'hint error' : 'hint'} role="status">
            {test.message}
          </p>
        )}
      </section>
      <p className="hint">
        Free keys: console.groq.com (voice and food, enough for hundreds of logs a day). OpenRouter is optional. Keys stay
        on this iPhone and are never put in backups. What you say is sent to Groq or OpenRouter to be worked out.{' '}
        <button type="button" className="link-button inline" onClick={() => setShowModels((s) => !s)}>
          {showModels ? 'Hide models' : 'Change models'}
        </button>
      </p>
    </>
  )
}

function KeyField({
  id,
  label,
  value,
  optional,
  onSave,
}: {
  id: string
  label: string
  value: string
  optional?: boolean
  onSave: (v: string) => void
}) {
  const [text, setText] = useState(value)
  const [shown, setShown] = useState(false)
  const commit = () => text.trim() !== value && onSave(text.trim())
  return (
    <div className="field">
      <label htmlFor={id}>
        {label} {optional && <span className="optional">(optional)</span>}
      </label>
      <div className="input-wrap">
        <input
          id={id}
          type={shown ? 'text' : 'password'}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="Paste key"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
        {text && (
          <button type="button" className="text-button" onClick={() => setShown((s) => !s)}>
            {shown ? 'Hide' : 'Show'}
          </button>
        )}
      </div>
    </div>
  )
}

function ModelField({ id, label, field, ai }: { id: string; label: string; field: 'groqModel' | 'openrouterModel'; ai: AiSettings }) {
  const [text, setText] = useState(ai[field])
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        placeholder={DEFAULT_AI[field]}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => saveAi({ [field]: text.trim() || DEFAULT_AI[field] })}
      />
    </div>
  )
}
