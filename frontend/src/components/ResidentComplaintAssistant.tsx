import { useRef, useState, type FormEvent } from 'react'
import { ApiError, errorMessage } from '../api/auth'
import { analyzeResidentComplaint } from '../api/complaints'
import type {
  Category,
  ComplaintAssistantAnalysis,
  ComplaintAssistantPrefill,
} from '../types'

type ChatMessage = {
  role: 'resident' | 'assistant'
  text: string
  analysis?: ComplaintAssistantAnalysis
  description?: string
}

type ResidentComplaintAssistantProps = {
  categories: Category[]
  onUseSuggestion: (prefill: ComplaintAssistantPrefill) => void
  onUnauthorized: () => void
}

function createSessionId() {
  return window.crypto.randomUUID()
}

export function ResidentComplaintAssistant({
  categories,
  onUseSuggestion,
  onUnauthorized,
}: ResidentComplaintAssistantProps) {
  const [sessionId, setSessionId] = useState(createSessionId)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [description, setDescription] = useState('')
  const [image, setImage] = useState<File | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const imageInput = useRef<HTMLInputElement>(null)

  const startNewChat = () => {
    setSessionId(createSessionId())
    setMessages([])
    setDescription('')
    setImage(null)
    setError('')
    if (imageInput.current) imageInput.current.value = ''
  }

  const handleUseSuggestion = (message: ChatMessage) => {
    const analysis = message.analysis
    if (
      !analysis ||
      analysis.category_id === null ||
      !categories.some((category) => category.id === analysis.category_id)
    ) {
      return
    }
    onUseSuggestion({
      title: analysis.visible_issue,
      description: message.description || analysis.visible_issue,
      category_id: analysis.category_id,
    })
  }

  const analyzeImage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!image) {
      setError('Choose an issue photo to analyze.')
      return
    }
    if (image.size > 5 * 1024 * 1024) {
      setError('The image is too large. Choose a photo no larger than 5 MB.')
      return
    }

    setLoading(true)
    setError('')
    const submittedDescription = description.trim()
    const residentMessage = submittedDescription || 'Photo attached'
    setMessages((current) => [...current, { role: 'resident', text: residentMessage }])
    try {
      const analysis = await analyzeResidentComplaint(image, submittedDescription, sessionId)
      setMessages((current) => [
        ...current,
        {
          role: 'assistant',
          text: analysis.assistant_message,
          analysis,
          description: submittedDescription,
        },
      ])
      setDescription('')
      setImage(null)
      if (imageInput.current) imageInput.current.value = ''
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.status === 401) {
        onUnauthorized()
        return
      }
      setError(errorMessage(requestError))
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="complaints-section resident-assistant" aria-labelledby="resident-assistant-heading">
      <div className="section-heading">
        <div>
          <h2 id="resident-assistant-heading">Complaint assistant</h2>
          <p>Get Gemini suggestions from an issue photo. Chat text expires automatically; you review and submit the complaint yourself.</p>
        </div>
        <button className="secondary-button" type="button" onClick={startNewChat} disabled={loading}>
          New chat
        </button>
      </div>

      <div className="assistant-chat" aria-live="polite">
        {messages.length === 0 ? (
          <p className="assistant-empty">Attach a photo and optionally describe what you noticed.</p>
        ) : (
          messages.map((message, index) => (
            <article className={`assistant-message assistant-message-${message.role}`} key={`${index}-${message.role}`}>
              <strong>{message.role === 'resident' ? 'You' : 'CivicFix assistant'}</strong>
              <p>{message.text}</p>
              {message.analysis && (
                <div className="assistant-suggestions">
                  {message.analysis.unclear ? (
                    <p className="assistant-unclear">Image unclear — no category or priority suggested.</p>
                  ) : (
                    <>
                      <dl>
                        <div><dt>Visible issue</dt><dd>{message.analysis.visible_issue}</dd></div>
                        <div><dt>Category</dt><dd>{message.analysis.category_name}</dd></div>
                        <div><dt>Suggested priority</dt><dd>{message.analysis.priority}</dd></div>
                        <div><dt>AI department suggestion</dt><dd>{message.analysis.suggested_department_name ?? 'No department suggestion'}</dd></div>
                        <div><dt>Saved category routing</dt><dd>{message.analysis.mapped_department_name ?? 'Needs routing'}</dd></div>
                      </dl>
                      <p className="assistant-advisory">
                        Suggestions are advisory. Complaint routing continues to use the saved category mapping.
                      </p>
                    </>
                  )}
                  {message.analysis.category_id !== null &&
                    categories.some((category) => category.id === message.analysis?.category_id) && (
                      <button
                        className="primary-button"
                        type="button"
                        onClick={() => handleUseSuggestion(message)}
                      >
                        Use issue and category in complaint form
                      </button>
                    )}
                </div>
              )}
            </article>
          ))
        )}
        {loading && <p className="assistant-loading" role="status">Analyzing the image…</p>}
      </div>

      {error && <div className="action-message action-error assistant-error" role="alert">{error}</div>}
      <form className="assistant-form" onSubmit={(event) => void analyzeImage(event)}>
        <label>
          <span>Optional description</span>
          <textarea
            value={description}
            maxLength={1000}
            rows={2}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Add context about the issue"
          />
        </label>
        <label className="upload-control assistant-upload">
          <input
            ref={imageInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0] ?? null
              setImage(file)
              setError('')
            }}
          />
          <span className="upload-icon" aria-hidden="true">＋</span>
          <span>
            <strong>{image?.name ?? 'Attach an issue photo'}</strong>
            <small>JPEG, PNG or WEBP · up to 5 MB. Sent to Gemini only; reattach in the complaint form if you want to save it as evidence.</small>
          </span>
        </label>
        <button className="primary-button" type="submit" disabled={loading || !image}>
          {loading ? 'Analyzing…' : 'Analyze photo'}
        </button>
      </form>
    </section>
  )
}
