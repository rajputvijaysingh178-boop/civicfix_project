import { useEffect, useState } from 'react'
import { ApiError, errorMessage } from '../api/auth'
import { getNotifications, markNotificationRead } from '../api/complaints'
import type { Notification } from '../types'

type NotificationsPanelProps = {
  reloadKey: number
  onUnreadCount: (count: number) => void
  onChanged: () => void
  onViewComplaint: (complaintId: number) => void
  onUnauthorized: () => void
}

function formatNotificationDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Date unavailable'
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

export function NotificationsPanel({
  reloadKey,
  onUnreadCount,
  onChanged,
  onViewComplaint,
  onUnauthorized,
}: NotificationsPanelProps) {
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retryCount, setRetryCount] = useState(0)
  const [markingId, setMarkingId] = useState<number | null>(null)
  const [actionError, setActionError] = useState('')
  const [actionMessage, setActionMessage] = useState('')

  useEffect(() => {
    let active = true
    const loadNotifications = async () => {
      setLoading(true)
      setError('')
      try {
        const result = await getNotifications()
        if (active) setNotifications(result)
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

    void loadNotifications()
    return () => {
      active = false
    }
  }, [onUnauthorized, reloadKey, retryCount])

  useEffect(() => {
    onUnreadCount(notifications.filter((notification) => !notification.is_read).length)
  }, [notifications, onUnreadCount])

  const markRead = async (notificationId: number) => {
    setMarkingId(notificationId)
    setActionError('')
    setActionMessage('')
    try {
      const updated = await markNotificationRead(notificationId)
      setNotifications((current) => current.map((notification) =>
        notification.id === updated.id ? updated : notification,
      ))
      setActionMessage('Notification marked as read.')
      onChanged()
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.status === 401) {
        onUnauthorized()
      } else {
        setActionError(errorMessage(requestError))
      }
    } finally {
      setMarkingId(null)
    }
  }

  return (
    <section className="complaints-section notifications-section" id="resident-notifications" aria-labelledby="notifications-heading">
      <div className="section-heading">
        <div>
          <h2 id="notifications-heading">Notifications</h2>
          <p>Updates about your complaints and community activity.</p>
        </div>
      </div>

      {actionMessage && <div className="notification-feedback action-success" role="status">{actionMessage}</div>}
      {actionError && <div className="notification-feedback action-error" role="alert">{actionError}</div>}

      {loading ? (
        <div className="dashboard-state" role="status">Loading your notifications…</div>
      ) : error ? (
        <div className="dashboard-state dashboard-state-error" role="alert">
          <p>{error}</p>
          <button className="secondary-button" type="button" onClick={() => setRetryCount((count) => count + 1)}>Try again</button>
        </div>
      ) : notifications.length === 0 ? (
        <div className="dashboard-state dashboard-empty-state">
          <h3>You’re all caught up</h3>
          <p>New updates about your complaints will appear here.</p>
        </div>
      ) : (
        <ul className="notification-list">
          {notifications.map((notification) => {
            const complaintId = notification.complaint_id
            return (
              <li className={`notification-item ${notification.is_read ? '' : 'notification-unread'}`} key={notification.id}>
                <span className="notification-indicator" aria-hidden="true" />
                <div className="notification-copy">
                  <p>{notification.message}</p>
                  <time dateTime={notification.created_at}>{formatNotificationDate(notification.created_at)}</time>
                  {typeof complaintId === 'number' && (
                    <button
                      className="notification-complaint-link"
                      type="button"
                      onClick={() => onViewComplaint(complaintId)}
                    >
                      View complaint #{complaintId}
                    </button>
                  )}
                </div>
                {!notification.is_read && (
                  <button
                    type="button"
                    className="secondary-button notification-read-button"
                    disabled={markingId !== null}
                    onClick={() => void markRead(notification.id)}
                  >
                    {markingId === notification.id ? 'Saving…' : 'Mark as read'}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
