import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError, errorMessage } from '../api/auth'
import {
  assignComplaintToMe,
  mergeComplaint,
  resolveComplaint,
  updateComplaintStatus,
} from '../api/authority'
import { getComplaintDetail, getComplaintHistory } from '../api/complaints'
import type { Complaint, ComplaintStatus, StatusHistory, VerificationResult } from '../types'

type OfficerComplaintModalProps = {
  complaintId: number
  officerId: string
  categoryNames: ReadonlyMap<number, string>
  queueComplaints: Complaint[]
  onClose: () => void
  onChanged: () => void
  onUnauthorized: () => void
}

function formatStatus(status: string) {
  return status.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function formatDateTime(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Date unavailable'
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

function statusStyle(status: ComplaintStatus) {
  if (status === 'in_progress' || status === 'reopened') return 'status-progress'
  if (status === 'resolved' || status === 'verified') return 'status-resolved'
  if (status === 'assigned') return 'status-assigned'
  if (status === 'duplicate') return 'status-duplicate'
  return 'status-submitted'
}

export function OfficerComplaintModal({
  complaintId,
  officerId,
  categoryNames,
  queueComplaints,
  onClose,
  onChanged,
  onUnauthorized,
}: OfficerComplaintModalProps) {
  const [complaint, setComplaint] = useState<Complaint | null>(null)
  const [history, setHistory] = useState<StatusHistory[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [busyAction, setBusyAction] = useState('')
  const [actionError, setActionError] = useState('')
  const [actionMessage, setActionMessage] = useState('')
  const [statusNote, setStatusNote] = useState('')
  const [resolutionNote, setResolutionNote] = useState('')
  const [afterPhoto, setAfterPhoto] = useState<File | null>(null)
  const [verification, setVerification] = useState<VerificationResult | null>(null)
  const [masterId, setMasterId] = useState('')
  const [confirmMerge, setConfirmMerge] = useState(false)
  const afterPhotoInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let active = true
    const loadComplaint = async () => {
      setLoading(true)
      setLoadError('')
      try {
        const [detail, statusHistory] = await Promise.all([
          getComplaintDetail(complaintId),
          getComplaintHistory(complaintId),
        ])
        if (active) {
          setComplaint(detail)
          setHistory(statusHistory)
        }
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          onUnauthorized()
        } else if (active) {
          setLoadError(errorMessage(error))
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    void loadComplaint()
    return () => {
      active = false
    }
  }, [complaintId, onUnauthorized, reloadKey])

  const handleActionError = (error: unknown) => {
    if (error instanceof ApiError && error.status === 401) {
      onUnauthorized()
      return
    }
    setActionError(errorMessage(error))
  }

  const assignToMe = async () => {
    setBusyAction('assign')
    setActionError('')
    setActionMessage('')
    try {
      await assignComplaintToMe(complaintId, officerId)
      setActionMessage('Complaint assigned to you.')
      onChanged()
      setReloadKey((key) => key + 1)
    } catch (error) {
      handleActionError(error)
    } finally {
      setBusyAction('')
    }
  }

  const startWork = async () => {
    setBusyAction('status')
    setActionError('')
    setActionMessage('')
    try {
      await updateComplaintStatus(complaintId, statusNote.trim() || null)
      setActionMessage('Complaint moved to in progress.')
      setStatusNote('')
      onChanged()
      setReloadKey((key) => key + 1)
    } catch (error) {
      handleActionError(error)
    } finally {
      setBusyAction('')
    }
  }

  const submitResolution = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!afterPhoto) {
      setActionError('Choose an after photo before resolving this complaint.')
      return
    }
    if (afterPhoto.size > 5 * 1024 * 1024) {
      setActionError('The image is too large. Choose a photo no larger than 5 MB.')
      return
    }
    setBusyAction('resolve')
    setActionError('')
    setActionMessage('')
    try {
      const result = await resolveComplaint(complaintId, afterPhoto, resolutionNote)
      setVerification(result)
      setActionMessage('Resolution submitted. The resident must confirm or reject the fix.')
      setResolutionNote('')
      setAfterPhoto(null)
      if (afterPhotoInput.current) afterPhotoInput.current.value = ''
      onChanged()
      setReloadKey((key) => key + 1)
    } catch (error) {
      handleActionError(error)
    } finally {
      setBusyAction('')
    }
  }

  const submitMerge = async () => {
    const parsedMasterId = Number(masterId)
    if (!Number.isInteger(parsedMasterId) || parsedMasterId <= 0) {
      setActionError('Choose an eligible master complaint.')
      return
    }
    setBusyAction('merge')
    setActionError('')
    setActionMessage('')
    try {
      const result = await mergeComplaint(complaintId, parsedMasterId)
      setActionMessage(result.message)
      setConfirmMerge(false)
      onChanged()
      setReloadKey((key) => key + 1)
    } catch (error) {
      handleActionError(error)
    } finally {
      setBusyAction('')
    }
  }

  const eligibleMasters = queueComplaints.filter((candidate) =>
    candidate.id !== complaintId &&
    candidate.category_id === complaint?.category_id &&
    !['resolved', 'verified', 'duplicate'].includes(candidate.status),
  )
  const hasValidCoordinates = complaint !== null &&
    Number.isFinite(complaint.latitude) &&
    complaint.latitude >= -90 &&
    complaint.latitude <= 90 &&
    Number.isFinite(complaint.longitude) &&
    complaint.longitude >= -180 &&
    complaint.longitude <= 180

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busyAction) onClose()
      }}
    >
      <section className="complaint-modal details-modal officer-detail-modal" role="dialog" aria-modal="true" aria-labelledby="officer-detail-title">
        <div className="modal-header">
          <div>
            <p className="eyebrow">Department complaint · #{complaintId}</p>
            <h2 id="officer-detail-title">{complaint?.title ?? 'Complaint details'}</h2>
          </div>
          <button className="icon-button" type="button" aria-label="Close complaint details" onClick={onClose}>
            <span aria-hidden="true">×</span>
          </button>
        </div>

        {loading ? (
          <div className="dashboard-state" role="status">Loading complaint and status history…</div>
        ) : loadError ? (
          <div className="dashboard-state dashboard-state-error" role="alert">
            <p>{loadError}</p>
            <button type="button" className="secondary-button" onClick={() => setReloadKey((key) => key + 1)}>Try again</button>
          </div>
        ) : complaint ? (
          <div className="details-content">
            <div className="details-meta">
              <span className="details-category">
                {(categoryNames.get(complaint.category_id) ?? 'Category unavailable').replaceAll('_', ' ')}
              </span>
              <span className={`status-badge ${statusStyle(complaint.status)}`}>
                <span className="status-dot" />{formatStatus(complaint.status)}
              </span>
            </div>
            {actionMessage && <div className="action-message action-success" role="status">{actionMessage}</div>}
            {actionError && <div className="action-message action-error" role="alert">{actionError}</div>}

            {verification && (
              <section className="officer-verdict" aria-label="Resolution review">
                <strong>AI review: {verification.verdict.replaceAll('_', ' ')}</strong>
                <span>
                  {verification.confidence === null
                    ? 'Confidence not provided'
                    : `${Math.round(verification.confidence * 100)}% confidence`}
                </span>
                {verification.reason && <p>{verification.reason}</p>}
                <p>The complaint is marked resolved, but the resident still needs to confirm or reject the fix.</p>
              </section>
            )}

            <p className="details-description">{complaint.description}</p>
            <dl className="details-facts">
              <div>
                <dt>Location</dt>
                <dd className="officer-location-details">
                  <span>{complaint.address_text?.trim() || 'Address not provided'}</span>
                  <span>
                    {hasValidCoordinates
                      ? `Coordinates: ${complaint.latitude}, ${complaint.longitude}`
                      : 'Location unavailable.'}
                  </span>
                  <button
                    className="secondary-button officer-directions-button"
                    type="button"
                    disabled={!hasValidCoordinates}
                    onClick={() => {
                      if (hasValidCoordinates) {
                        const destination = `${complaint.latitude},${complaint.longitude}`
                        window.open(
                          `https://www.google.com/maps/dir/?api=1&destination=${destination}`,
                          '_blank',
                          'noopener,noreferrer',
                        )
                      }
                    }}
                  >
                    Get directions
                  </button>
                </dd>
              </div>
              <div><dt>Priority</dt><dd>{complaint.priority.replaceAll('_', ' ')}</dd></div>
              <div><dt>Reported</dt><dd>{formatDateTime(complaint.created_at)}</dd></div>
              <div><dt>Latest update</dt><dd>{formatDateTime(complaint.updated_at)}</dd></div>
              <div><dt>Assigned officer</dt><dd>{complaint.assigned_to === officerId ? 'You' : complaint.assigned_to || 'Unassigned'}</dd></div>
            </dl>

            {complaint.media.length > 0 && (
              <section className="complaint-media" aria-label="Complaint photos">
                <h3>Complaint photos</h3>
                <div className="complaint-media-grid">
                  {complaint.media.map((media) => (
                    <a href={media.url} target="_blank" rel="noreferrer" key={media.id}>
                      <img src={media.url} alt={`${media.kind === 'before' ? 'Before' : 'After'} complaint photo`} loading="lazy" />
                      <span>{media.kind === 'before' ? 'Before photo' : 'After photo'}</span>
                    </a>
                  ))}
                </div>
              </section>
            )}

            <section className="officer-actions" aria-labelledby="officer-actions-heading">
              <h3 id="officer-actions-heading">Available actions</h3>
              {(complaint.status === 'submitted' || complaint.status === 'assigned') && complaint.assigned_to !== officerId && (
                <button className="secondary-button" type="button" disabled={Boolean(busyAction)} onClick={() => void assignToMe()}>
                  {busyAction === 'assign' ? 'Assigning…' : 'Assign to me'}
                </button>
              )}
              {complaint.assigned_to === officerId && ['submitted', 'assigned'].includes(complaint.status) && (
                <p className="officer-inline-note">This complaint is assigned to you.</p>
              )}

              {['assigned', 'reopened'].includes(complaint.status) && (
                <div className="officer-action-card">
                  <label>
                    <span>Work note (optional)</span>
                    <textarea value={statusNote} maxLength={1000} rows={2} onChange={(event) => setStatusNote(event.target.value)} />
                  </label>
                  <button className="primary-button" type="button" disabled={Boolean(busyAction)} onClick={() => void startWork()}>
                    {busyAction === 'status' ? 'Updating…' : 'Move to in progress'}
                  </button>
                </div>
              )}

              {complaint.status === 'in_progress' && (
                <form className="officer-action-card" onSubmit={(event) => void submitResolution(event)}>
                  <label className="upload-control">
                    <input
                      ref={afterPhotoInput}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      required
                      onChange={(event) => {
                        const file = event.currentTarget.files?.[0] ?? null
                        if (file && file.size > 5 * 1024 * 1024) {
                          event.currentTarget.value = ''
                          setAfterPhoto(null)
                          setActionError('The image is too large. Choose a photo no larger than 5 MB.')
                          return
                        }
                        setAfterPhoto(file)
                        setActionError('')
                      }}
                    />
                    <span className="upload-icon" aria-hidden="true">＋</span>
                    <span>
                      <strong>{afterPhoto?.name ?? 'Add an after photo'}</strong>
                      <small>JPEG, PNG or WEBP · up to 5 MB. A current repair photo is required.</small>
                    </span>
                  </label>
                  <label>
                    <span>Resolution note (optional)</span>
                    <textarea value={resolutionNote} maxLength={1000} rows={2} onChange={(event) => setResolutionNote(event.target.value)} />
                  </label>
                  <button className="primary-button" type="submit" disabled={Boolean(busyAction)}>
                    {busyAction === 'resolve' ? 'Submitting resolution…' : 'Resolve with after photo'}
                  </button>
                  <p className="officer-inline-note">An AI review is advisory. The resident must still confirm or reject the resolution.</p>
                </form>
              )}

              {eligibleMasters.length > 0 && !['resolved', 'verified', 'duplicate'].includes(complaint.status) && (
                <div className="officer-action-card">
                  <h4>Merge as a duplicate</h4>
                  <p>Choose an open complaint in this department with the same category. The selected complaint will become a duplicate.</p>
                  <label>
                    <span>Master complaint</span>
                    <select value={masterId} onChange={(event) => { setMasterId(event.target.value); setConfirmMerge(false) }}>
                      <option value="">Select a complaint</option>
                      {eligibleMasters.map((candidate) => (
                        <option key={candidate.id} value={candidate.id}>#{candidate.id} · {candidate.title}</option>
                      ))}
                    </select>
                  </label>
                  {confirmMerge ? (
                    <div className="officer-confirm-row">
                      <span>This action cannot be undone.</span>
                      <button className="secondary-button" type="button" onClick={() => setConfirmMerge(false)}>Cancel</button>
                      <button className="primary-button" type="button" disabled={Boolean(busyAction)} onClick={() => void submitMerge()}>
                        {busyAction === 'merge' ? 'Merging…' : 'Confirm merge'}
                      </button>
                    </div>
                  ) : (
                    <button className="secondary-button" type="button" disabled={!masterId || Boolean(busyAction)} onClick={() => setConfirmMerge(true)}>
                      Continue
                    </button>
                  )}
                  <small>Only complaints currently in the loaded department queue are listed; the API verifies department and category.</small>
                </div>
              )}
            </section>

            <section className="history-section" aria-labelledby="officer-history-heading">
              <h3 id="officer-history-heading">Status history</h3>
              {history.length === 0 ? (
                <p className="history-empty">No status updates are available yet.</p>
              ) : (
                <ol className="history-list">
                  {history.map((entry) => (
                    <li key={entry.id}>
                      <span className="history-marker" aria-hidden="true" />
                      <div>
                        <strong>{formatStatus(entry.new_status)}</strong>
                        <time dateTime={entry.created_at}>{formatDateTime(entry.created_at)}</time>
                        {entry.note && <p>{entry.note}</p>}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        ) : null}
      </section>
    </div>
  )
}
