import { useEffect, useState } from 'react'
import { ApiError, errorMessage } from '../api/auth'
import {
  confirmComplaintResolution,
  getComplaintDetail,
  getComplaintHistory,
} from '../api/complaints'
import type { Complaint, ComplaintStatus, StatusHistory } from '../types'

type ComplaintDetailsModalProps = {
  complaintId: number
  categoriesById: Record<number, string>
  onClose: () => void
  onChanged: () => void
  onUnauthorized: () => void
}

function formatStatus(status: string) {
  return status.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function statusStyle(status: ComplaintStatus) {
  if (status === 'in_progress' || status === 'reopened') return 'status-progress'
  if (status === 'resolved' || status === 'verified') return 'status-resolved'
  if (status === 'assigned') return 'status-assigned'
  if (status === 'duplicate') return 'status-duplicate'
  return 'status-submitted'
}

function formatDateTime(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Date unavailable'
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

export function ComplaintDetailsModal({
  complaintId,
  categoriesById,
  onClose,
  onChanged,
  onUnauthorized,
}: ComplaintDetailsModalProps) {
  const [complaint, setComplaint] = useState<Complaint | null>(null)
  const [history, setHistory] = useState<StatusHistory[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retryCount, setRetryCount] = useState(0)
  const [comment, setComment] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [actionError, setActionError] = useState('')
  const [actionMessage, setActionMessage] = useState('')

  useEffect(() => {
    let active = true
    const loadDetails = async () => {
      setLoading(true)
      setError('')
      try {
        const [details, statusHistory] = await Promise.all([
          getComplaintDetail(complaintId),
          getComplaintHistory(complaintId),
        ])
        if (active) {
          setComplaint(details)
          setHistory(statusHistory)
        }
      } catch (requestError) {
        if (requestError instanceof ApiError && requestError.status === 401) {
          onUnauthorized()
        } else if (active) {
          setError(errorMessage(requestError))
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    void loadDetails()
    return () => {
      active = false
    }
  }, [complaintId, onUnauthorized, retryCount])

  const submitResolutionResponse = async (confirmed: boolean) => {
    setConfirming(true)
    setActionError('')
    setActionMessage('')
    try {
      const response = await confirmComplaintResolution(
        complaintId,
        confirmed,
        comment.trim() || null,
      )
      setActionMessage(response.message)
      setComment('')
      onChanged()
      setRetryCount((count) => count + 1)
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.status === 401) {
        onUnauthorized()
      } else {
        setActionError(errorMessage(requestError))
      }
    } finally {
      setConfirming(false)
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !confirming) onClose()
    }}>
      <section className="complaint-modal details-modal" role="dialog" aria-modal="true" aria-labelledby="complaint-detail-title">
        <div className="modal-header">
          <div>
            <p className="eyebrow">Complaint #{complaintId}</p>
            <h2 id="complaint-detail-title">{complaint?.title ?? 'Complaint details'}</h2>
          </div>
          <button className="icon-button" type="button" aria-label="Close complaint details" onClick={onClose}>
            <span aria-hidden="true">×</span>
          </button>
        </div>

        {loading ? (
          <div className="dashboard-state" role="status">Loading complaint details and history…</div>
        ) : error ? (
          <div className="dashboard-state dashboard-state-error" role="alert">
            <p>{error}</p>
            <button className="secondary-button" type="button" onClick={() => setRetryCount((count) => count + 1)}>Try again</button>
          </div>
        ) : complaint ? (
          <div className="details-content">
            <div className="details-meta">
              <span className="details-category">
                {categoriesById[complaint.category_id] ?? 'Category unavailable'}
              </span>
              <span className={`status-badge ${statusStyle(complaint.status)}`}>
                <span className="status-dot" />{formatStatus(complaint.status)}
              </span>
            </div>
            {actionMessage && <div className="action-message action-success" role="status">{actionMessage}</div>}
            <p className="details-description">{complaint.description}</p>
            <dl className="details-facts">
              <div><dt>Location</dt><dd>{complaint.address_text?.trim() || 'Address not provided'}</dd></div>
              <div><dt>Reported</dt><dd>{formatDateTime(complaint.created_at)}</dd></div>
              <div><dt>Latest update</dt><dd>{formatDateTime(complaint.updated_at)}</dd></div>
            </dl>

            {complaint.media.length > 0 && (
              <section className="complaint-media" aria-label="Complaint photos">
                <h3>Photos</h3>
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

            {complaint.status === 'resolved' && (
              <section className="resolution-actions" aria-labelledby="resolution-heading">
                <h3 id="resolution-heading">Was the issue fixed?</h3>
                <p>Confirm the repair or ask the authority to take another look.</p>
                <label>
                  <span>Comment (optional)</span>
                  <textarea
                    value={comment}
                    maxLength={1000}
                    rows={3}
                    onChange={(event) => setComment(event.target.value)}
                    placeholder="Add a note for the authority"
                  />
                </label>
                {actionError && <div className="action-message action-error" role="alert">{actionError}</div>}
                <div className="resolution-buttons">
                  <button className="secondary-button" type="button" disabled={confirming} onClick={() => void submitResolutionResponse(false)}>
                    {confirming ? 'Sending…' : 'No, reopen'}
                  </button>
                  <button className="primary-button" type="button" disabled={confirming} onClick={() => void submitResolutionResponse(true)}>
                    {confirming ? 'Sending…' : 'Yes, confirm fix'}
                  </button>
                </div>
              </section>
            )}

            <section className="history-section" aria-labelledby="history-heading">
              <h3 id="history-heading">Status history</h3>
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
