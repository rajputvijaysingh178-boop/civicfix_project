import { useRef, useState, type FormEvent } from 'react'
import { ApiError } from '../api/auth'
import {
  checkDuplicateComplaints,
  createComplaint,
  supportComplaint,
  uploadBeforePhoto,
} from '../api/complaints'
import { errorMessage } from '../api/auth'
import type {
  Category,
  Complaint,
  ComplaintAssistantPrefill,
  ComplaintCreate,
  DuplicateCandidate,
} from '../types'

type ReportComplaintModalProps = {
  categories: Category[]
  ownComplaintIds: Set<number>
  assistantPrefill?: ComplaintAssistantPrefill | null
  onClose: () => void
  onCreated: () => void
  onUnauthorized: () => void
}

type ReportStage = 'editing' | 'checking' | 'duplicate-error' | 'duplicates' | 'creating' | 'create-error' | 'partial' | 'success'

function displayStatus(status: string) {
  return status.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

export function ReportComplaintModal({
  categories,
  ownComplaintIds,
  assistantPrefill,
  onClose,
  onCreated,
  onUnauthorized,
}: ReportComplaintModalProps) {
  const [stage, setStage] = useState<ReportStage>('editing')
  const [draft, setDraft] = useState<ComplaintCreate | null>(null)
  const [selectedPhoto, setSelectedPhoto] = useState<File | null>(null)
  const [candidates, setCandidates] = useState<DuplicateCandidate[]>([])
  const [error, setError] = useState('')
  const [supportError, setSupportError] = useState('')
  const [supportMessage, setSupportMessage] = useState('')
  const [supportingId, setSupportingId] = useState<number | null>(null)
  const [supportedIds, setSupportedIds] = useState<Set<number>>(() => new Set())
  const [supportCounts, setSupportCounts] = useState<Record<number, number>>({})
  const [createdComplaint, setCreatedComplaint] = useState<Complaint | null>(null)
  const photoInput = useRef<HTMLInputElement>(null)

  const checkForDuplicates = async (
    event?: FormEvent<HTMLFormElement>,
    savedDraft?: ComplaintCreate,
  ) => {
    event?.preventDefault()
    setError('')
    let complaintDraft = savedDraft ?? draft

    if (!complaintDraft && event) {
      const values = new FormData(event.currentTarget)
      const latitude = Number(values.get('latitude'))
      const longitude = Number(values.get('longitude'))
      const categoryId = Number(values.get('category_id'))
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !categoryId) {
        setError('Enter a valid location and choose a complaint category.')
        return
      }

      complaintDraft = {
        title: String(values.get('title')).trim(),
        description: String(values.get('description')).trim(),
        category_id: categoryId,
        latitude,
        longitude,
        address_text: String(values.get('address_text')).trim() || null,
      }
      setDraft(complaintDraft)
      const selectedFile = photoInput.current?.files?.[0]
      if (selectedFile) setSelectedPhoto(selectedFile)
    }

    if (!complaintDraft) return
    setStage('checking')
    try {
      const matches = await checkDuplicateComplaints({
        title: complaintDraft.title,
        description: complaintDraft.description,
        category_id: complaintDraft.category_id,
        latitude: complaintDraft.latitude,
        longitude: complaintDraft.longitude,
      })
      setCandidates(matches)
      setStage('duplicates')
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.status === 401) {
        onUnauthorized()
        return
      }
      setError(errorMessage(requestError))
      setStage('duplicate-error')
    }
  }

  const supportExistingComplaint = async (complaintId: number) => {
    setSupportingId(complaintId)
    setSupportError('')
    setSupportMessage('')
    try {
      const result = await supportComplaint(complaintId)
      setSupportedIds((current) => new Set(current).add(complaintId))
      setSupportCounts((current) => ({ ...current, [complaintId]: result.support_count }))
      setSupportMessage(`You supported complaint #${result.complaint_id}.`)
      onCreated()
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.status === 401) {
        onUnauthorized()
        return
      }
      setSupportError(errorMessage(requestError))
    } finally {
      setSupportingId(null)
    }
  }

  const createNewComplaint = async () => {
    if (!draft) return
    setStage('creating')
    setError('')

    let created: Complaint
    try {
      created = await createComplaint(draft)
      setCreatedComplaint(created)
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.status === 401) {
        onUnauthorized()
        return
      }
      setError(errorMessage(requestError))
      setStage('create-error')
      return
    }

    if (!selectedPhoto) {
      setStage('success')
      onCreated()
      return
    }

    try {
      await uploadBeforePhoto(created.id, selectedPhoto)
      setStage('success')
      onCreated()
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.status === 401) {
        onUnauthorized()
        return
      }
      setError(errorMessage(requestError))
      setStage('partial')
      onCreated()
    }
  }

  const retryPhotoUpload = async () => {
    if (!createdComplaint || !selectedPhoto) return
    setStage('creating')
    setError('')
    try {
      await uploadBeforePhoto(createdComplaint.id, selectedPhoto)
      setStage('success')
      onCreated()
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.status === 401) {
        onUnauthorized()
        return
      }
      setError(errorMessage(requestError))
      setStage('partial')
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && stage !== 'checking' && stage !== 'creating') onClose()
    }}>
      <section className="complaint-modal" role="dialog" aria-modal="true" aria-labelledby="report-title">
        <div className="modal-header">
          <div>
            <p className="eyebrow">New complaint</p>
            <h2 id="report-title">Report an issue</h2>
          </div>
          <button className="icon-button" type="button" aria-label="Close report form" onClick={onClose}>
            <span aria-hidden="true">×</span>
          </button>
        </div>

        {stage === 'editing' || stage === 'checking' || stage === 'duplicate-error' ? (
          <form className="complaint-form" onSubmit={(event) => void checkForDuplicates(event)}>
            {error && <div className="action-message action-error" role="alert">{error}</div>}
            {!categories.length && (
              <div className="action-message action-error" role="alert">
                Categories are unavailable. Close this form and retry loading the dashboard before submitting.
              </div>
            )}
            <label>
              <span>Title</span>
              <input name="title" type="text" minLength={5} maxLength={100} defaultValue={draft?.title ?? assistantPrefill?.title} placeholder="Briefly describe the issue" required />
            </label>
            <label>
              <span>Description</span>
              <textarea name="description" minLength={10} maxLength={5000} defaultValue={draft?.description ?? assistantPrefill?.description} placeholder="Add details that may help the municipal team assess the issue" rows={4} required />
            </label>
            <div className="form-grid">
              <label>
                <span>Category</span>
                <select name="category_id" defaultValue={draft?.category_id ?? assistantPrefill?.category_id ?? ''} required>
                  <option value="" disabled>Select a category</option>
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>{category.name.replaceAll('_', ' ')}</option>
                  ))}
                </select>
              </label>
              <label>
                <span>Address or location (optional)</span>
                <input name="address_text" type="text" maxLength={500} defaultValue={draft?.address_text ?? ''} placeholder="Nearby street or landmark" />
              </label>
            </div>
            <div className="form-grid coordinate-fields">
              <label>
                <span>Latitude</span>
                <input name="latitude" type="number" min={-90} max={90} step="any" defaultValue={draft?.latitude} placeholder="e.g. 19.076" required />
              </label>
              <label>
                <span>Longitude</span>
                <input name="longitude" type="number" min={-180} max={180} step="any" defaultValue={draft?.longitude} placeholder="e.g. 72.878" required />
              </label>
            </div>
            <label className="upload-control">
              <input
                ref={photoInput}
                name="photo"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0] ?? null
                  if (file && file.size > 5 * 1024 * 1024) {
                    event.currentTarget.value = ''
                    setSelectedPhoto(null)
                    setError('The image is too large. Choose a photo no larger than 5 MB.')
                    return
                  }
                  setSelectedPhoto(file)
                  setError('')
                }}
              />
              <span className="upload-icon" aria-hidden="true">＋</span>
              <span>
                <strong>{selectedPhoto ? selectedPhoto.name : 'Add a before photo (optional)'}</strong>
                <small>JPEG, PNG or WEBP · up to 5 MB</small>
              </span>
            </label>
            {stage === 'checking' ? (
              <div className="dashboard-state compact-state" role="status">Checking for nearby reports…</div>
            ) : (
              <div className="modal-actions">
                <button className="secondary-button" type="button" onClick={onClose}>Cancel</button>
                <button
                  className="primary-button"
                  type={stage === 'duplicate-error' ? 'button' : 'submit'}
                  onClick={stage === 'duplicate-error' ? () => void checkForDuplicates(undefined, draft ?? undefined) : undefined}
                  disabled={!categories.length}
                >
                  {stage === 'duplicate-error' ? 'Retry duplicate check' : 'Check for nearby duplicates'}
                </button>
              </div>
            )}
          </form>
        ) : stage === 'duplicates' ? (
          <div className="report-step">
            {candidates.length > 0 ? (
              <>
                <div className="report-step-heading">
                  <h3>Similar nearby complaints</h3>
                  <p>These reports may describe the same issue. Support one or continue with a new complaint.</p>
                </div>
                <div className="duplicate-list">
                  {candidates.map((candidate) => {
                    const ownComplaint = ownComplaintIds.has(candidate.complaint_id)
                    const alreadySupported = supportedIds.has(candidate.complaint_id)
                    return (
                      <article className="duplicate-card" key={candidate.complaint_id}>
                        <div>
                          <strong>{candidate.title}</strong>
                          <span>Complaint #{candidate.complaint_id} · {Math.round(candidate.distance_m)} m away · {displayStatus(candidate.status)}</span>
                        </div>
                        {ownComplaint ? (
                          <span className="duplicate-own-note">Your complaint</span>
                        ) : (
                          <button
                            type="button"
                            className="secondary-button"
                            disabled={alreadySupported || supportingId !== null}
                            onClick={() => void supportExistingComplaint(candidate.complaint_id)}
                          >
                            {alreadySupported
                              ? `Supported · ${supportCounts[candidate.complaint_id]}`
                              : supportingId === candidate.complaint_id
                                ? 'Supporting…'
                                : 'Support'}
                          </button>
                        )}
                      </article>
                    )
                  })}
                </div>
              </>
            ) : (
              <div className="report-step-heading">
                <h3>No similar reports found</h3>
                <p>You can continue and submit this as a new complaint.</p>
              </div>
            )}
            {supportMessage && <div className="action-message action-success" role="status">{supportMessage}</div>}
            {supportError && <div className="action-message action-error" role="alert">{supportError}</div>}
            <div className="modal-actions">
              <button className="secondary-button" type="button" onClick={() => setStage('editing')}>Edit details</button>
              <button className="primary-button" type="button" onClick={() => void createNewComplaint()}>Continue with a new complaint</button>
            </div>
          </div>
        ) : stage === 'creating' ? (
          <div className="dashboard-state" role="status">
            {createdComplaint ? `Complaint #${createdComplaint.id} was created. Uploading your photo…` : 'Creating your complaint…'}
          </div>
        ) : stage === 'create-error' ? (
          <div className="report-step">
            <div className="action-message action-error" role="alert">{error}</div>
            <div className="modal-actions">
              <button className="secondary-button" type="button" onClick={() => setStage('duplicates')}>Back</button>
              <button className="primary-button" type="button" onClick={() => void createNewComplaint()}>Retry submission</button>
            </div>
          </div>
        ) : stage === 'partial' ? (
          <div className="success-state">
            <div className="success-icon">!</div>
            <h3>Complaint #{createdComplaint?.id} was created</h3>
            <p>Your complaint is saved, but the before photo still needs to be uploaded. {error}</p>
            <div className="modal-actions">
              <button className="secondary-button" type="button" onClick={onClose}>Close</button>
              <button className="primary-button" type="button" onClick={() => void retryPhotoUpload()}>Retry photo upload</button>
            </div>
          </div>
        ) : (
          <div className="success-state">
            <div className="success-icon">✓</div>
            <h3>Complaint #{createdComplaint?.id} submitted</h3>
            <p>{selectedPhoto ? 'Your before photo was uploaded successfully.' : 'Your complaint has been recorded.'}</p>
            <button className="primary-button" type="button" onClick={onClose}>Done</button>
          </div>
        )}
      </section>
    </div>
  )
}
