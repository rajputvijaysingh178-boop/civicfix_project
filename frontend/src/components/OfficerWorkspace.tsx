import { useCallback, useEffect, useMemo, useState } from 'react'
import { ApiError, errorMessage, type UserProfile } from '../api/auth'
import {
  getAnalyticsSummary,
  getAuthorityComplaints,
  getDepartmentPerformance,
  getHotspots,
} from '../api/authority'
import { getCategories } from '../api/complaints'
import type {
  AnalyticsSummary,
  AuthorityFilters,
  Category,
  Complaint,
  ComplaintPriority,
  ComplaintStatus,
  DepartmentPerformance,
  Hotspot,
} from '../types'
import { OfficerComplaintModal } from './OfficerComplaintModal'

const PAGE_SIZE = 20
const STATUSES: ComplaintStatus[] = [
  'submitted',
  'assigned',
  'in_progress',
  'resolved',
  'verified',
  'reopened',
  'duplicate',
]
const PRIORITIES: ComplaintPriority[] = ['other', 'medium', 'high', 'urgent']

type OfficerWorkspaceProps = {
  profile: UserProfile
  theme: 'light' | 'dark'
  onToggleTheme: () => void
  onLogout: () => void
  onUnauthorized: () => void
}

function titleCase(value: string) {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function statusStyle(status: ComplaintStatus) {
  if (status === 'in_progress' || status === 'reopened') return 'status-progress'
  if (status === 'resolved' || status === 'verified') return 'status-resolved'
  if (status === 'assigned') return 'status-assigned'
  if (status === 'duplicate') return 'status-duplicate'
  return 'status-submitted'
}

function formatDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Date unavailable'
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date)
}

function formatHours(hours: number | null) {
  return hours === null ? '—' : `${hours.toFixed(1)} h`
}

export function OfficerWorkspace({
  profile,
  theme,
  onToggleTheme,
  onLogout,
  onUnauthorized,
}: OfficerWorkspaceProps) {
  const [activeSection, setActiveSection] = useState<'queue' | 'insights'>('queue')
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [categories, setCategories] = useState<Category[]>([])
  const [categoryError, setCategoryError] = useState('')
  const [queue, setQueue] = useState<Complaint[]>([])
  const [queueLoading, setQueueLoading] = useState(true)
  const [queueError, setQueueError] = useState('')
  const [statusFilter, setStatusFilter] = useState<ComplaintStatus | ''>('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [priorityFilter, setPriorityFilter] = useState<ComplaintPriority | ''>('')
  const [page, setPage] = useState(1)
  const [queueReload, setQueueReload] = useState(0)
  const [selectedComplaintId, setSelectedComplaintId] = useState<number | null>(null)

  const [summary, setSummary] = useState<AnalyticsSummary | null>(null)
  const [performance, setPerformance] = useState<DepartmentPerformance[]>([])
  const [hotspots, setHotspots] = useState<Hotspot[]>([])
  const [insightsLoading, setInsightsLoading] = useState(false)
  const [insightsError, setInsightsError] = useState('')
  const [insightsRetry, setInsightsRetry] = useState(0)
  const [refreshingHotspots, setRefreshingHotspots] = useState(false)
  const [hotspotError, setHotspotError] = useState('')

  const categoryNames = useMemo(
    () => new Map(categories.map((category) => [category.id, category.name])),
    [categories],
  )

  useEffect(() => {
    let active = true
    getCategories()
      .then((result) => {
        if (active) {
          setCategories(result)
          setCategoryError('')
        }
      })
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 401) {
          onUnauthorized()
        } else if (active) {
          setCategoryError(errorMessage(error))
        }
      })
    return () => {
      active = false
    }
  }, [onUnauthorized])

  const loadQueue = useCallback(async () => {
    setQueueLoading(true)
    setQueueError('')
    const filters: AuthorityFilters = {
      page,
      page_size: PAGE_SIZE,
    }
    if (statusFilter) filters.status = statusFilter
    if (categoryFilter) filters.category_id = Number(categoryFilter)
    if (priorityFilter) filters.priority = priorityFilter
    try {
      const result = await getAuthorityComplaints(filters)
      setQueue(result)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onUnauthorized()
      } else {
        setQueueError(errorMessage(error))
      }
    } finally {
      setQueueLoading(false)
    }
  }, [categoryFilter, onUnauthorized, page, priorityFilter, statusFilter])

  useEffect(() => {
    void loadQueue()
  }, [loadQueue, queueReload])

  const loadInsights = useCallback(async (refresh = false) => {
    if (refresh) {
      setRefreshingHotspots(true)
      setHotspotError('')
    } else {
      setInsightsLoading(true)
      setInsightsError('')
    }

    try {
      const [nextSummary, nextPerformance, nextHotspots] = await Promise.all([
        getAnalyticsSummary(),
        getDepartmentPerformance(),
        getHotspots(refresh),
      ])
      setSummary(nextSummary)
      setPerformance(nextPerformance)
      setHotspots(nextHotspots)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onUnauthorized()
      } else if (refresh) {
        setHotspotError(errorMessage(error))
      } else {
        setInsightsError(errorMessage(error))
      }
    } finally {
      setInsightsLoading(false)
      setRefreshingHotspots(false)
    }
  }, [onUnauthorized])

  useEffect(() => {
    if (activeSection === 'insights') void loadInsights()
  }, [activeSection, insightsRetry, loadInsights])

  const refreshQueue = () => setQueueReload((count) => count + 1)

  return (
    <div className="officer-shell">
      <aside className={`sidebar ${mobileNavOpen ? 'sidebar-open' : ''}`} aria-label="Officer navigation">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true"><span /></div>
          <span>CivicFix</span>
        </div>
        <nav className="side-nav">
          <button
            type="button"
            className={`nav-item ${activeSection === 'queue' ? 'nav-item-active' : ''}`}
            aria-current={activeSection === 'queue' ? 'page' : undefined}
            onClick={() => { setActiveSection('queue'); setMobileNavOpen(false) }}
          >
            <span className="officer-nav-icon" aria-hidden="true">▤</span>
            <span>Department queue</span>
          </button>
          <button
            type="button"
            className={`nav-item ${activeSection === 'insights' ? 'nav-item-active' : ''}`}
            aria-current={activeSection === 'insights' ? 'page' : undefined}
            onClick={() => { setActiveSection('insights'); setMobileNavOpen(false) }}
          >
            <span className="officer-nav-icon" aria-hidden="true">⌁</span>
            <span>Department insights</span>
          </button>
        </nav>
        <div className="sidebar-user officer-sidebar-user">
          <div className="avatar" aria-hidden="true">{profile.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'O'}</div>
          <div>
            <strong>{profile.name}</strong>
            <span>{profile.department_id ? `Department #${profile.department_id}` : 'No department assigned'}</span>
          </div>
          <div className="profile-actions">
            <button type="button" className="theme-toggle" aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`} aria-pressed={theme === 'dark'} onClick={onToggleTheme}>
              <span aria-hidden="true">{theme === 'light' ? '☾' : '☼'}</span>
              <span>{theme === 'light' ? 'Dark mode' : 'Light mode'}</span>
            </button>
            <button type="button" className="logout-button" onClick={onLogout}>Log out</button>
          </div>
        </div>
      </aside>

      {mobileNavOpen && <button className="nav-backdrop" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} />}
      <main className="main-content officer-main">
        <header className="topbar">
          <button className="icon-button menu-button" type="button" aria-label="Open navigation" onClick={() => setMobileNavOpen(true)}>☰</button>
          <div className="mobile-brand">CivicFix · Officer</div>
          <span className="officer-mobile-department">{profile.department_id ? `Dept. #${profile.department_id}` : ''}</span>
        </header>

        <div className="page officer-page">
          <div className="page-heading">
            <div>
              <p className="eyebrow">Officer workspace</p>
              <h1>{activeSection === 'queue' ? 'Department complaint queue' : 'Department insights'}</h1>
              <p className="page-subtitle">
                {activeSection === 'queue'
                  ? `Review and manage reports${profile.department_id ? ` for department #${profile.department_id}` : ''}.`
                  : 'Operational trends for your department.'}
              </p>
            </div>
            {activeSection === 'queue' && (
              <button type="button" className="secondary-button" onClick={refreshQueue} disabled={queueLoading}>
                {queueLoading ? 'Refreshing…' : 'Refresh queue'}
              </button>
            )}
          </div>

          {categoryError && <div className="action-message action-error officer-category-error" role="alert">Categories could not be loaded: {categoryError}</div>}

          {activeSection === 'queue' ? (
            <section className="complaints-section officer-queue-section" aria-labelledby="queue-heading">
              <div className="section-heading officer-queue-heading">
                <div>
                  <h2 id="queue-heading">Complaints</h2>
                  <p>The API scopes officer results to your department.</p>
                </div>
              </div>
              <div className="officer-filters">
                <label>
                  <span>Status</span>
                  <select value={statusFilter} onChange={(event) => {
                    const selected = STATUSES.find((status) => status === event.target.value) ?? ''
                    setStatusFilter(selected)
                    setPage(1)
                  }}>
                    <option value="">Active queue (default)</option>
                    {STATUSES.map((status) => <option key={status} value={status}>{titleCase(status)}</option>)}
                  </select>
                </label>
                <label>
                  <span>Category</span>
                  <select value={categoryFilter} onChange={(event) => {
                    setCategoryFilter(event.target.value)
                    setPage(1)
                  }}>
                    <option value="">All categories</option>
                    {categories.map((category) => <option key={category.id} value={category.id}>{titleCase(category.name)}</option>)}
                  </select>
                </label>
                <label>
                  <span>Priority</span>
                  <select value={priorityFilter} onChange={(event) => {
                    const selected = PRIORITIES.find((priority) => priority === event.target.value) ?? ''
                    setPriorityFilter(selected)
                    setPage(1)
                  }}>
                    <option value="">All priorities</option>
                    {PRIORITIES.map((priority) => <option key={priority} value={priority}>{titleCase(priority)}</option>)}
                  </select>
                </label>
              </div>

              {queueLoading ? (
                <div className="dashboard-state" role="status">Loading department complaints…</div>
              ) : queueError ? (
                <div className="dashboard-state dashboard-state-error" role="alert">
                  <p>{queueError}</p>
                  <button type="button" className="secondary-button" onClick={refreshQueue}>Try again</button>
                </div>
              ) : queue.length === 0 ? (
                <div className="dashboard-state dashboard-empty-state">
                  <h3>{page === 1 ? 'No complaints found' : 'No more complaints'}</h3>
                  <p>{page === 1 ? 'Try another filter or check the queue again later.' : 'You have reached the end of this result set.'}</p>
                  {page > 1 && <button type="button" className="secondary-button" onClick={() => setPage((current) => Math.max(1, current - 1))}>Previous page</button>}
                </div>
              ) : (
                <>
                  <div className="officer-queue-list">
                    {queue.map((complaint) => (
                      <article className="officer-queue-row" key={complaint.id}>
                        <div className="officer-queue-issue">
                          <span className="officer-complaint-id">#{complaint.id}</span>
                          <div>
                            <strong>{complaint.title}</strong>
                            <span>{titleCase(categoryNames.get(complaint.category_id) ?? 'Category unavailable')} · {complaint.address_text?.trim() || 'Address not provided'}</span>
                          </div>
                        </div>
                        <span className={`status-badge ${statusStyle(complaint.status)}`}><span className="status-dot" />{titleCase(complaint.status)}</span>
                        <span className={`officer-priority officer-priority-${complaint.priority}`}>{titleCase(complaint.priority)}</span>
                        <span className="officer-updated">Updated {formatDate(complaint.updated_at)}</span>
                        <button type="button" className="secondary-button officer-open-button" onClick={() => setSelectedComplaintId(complaint.id)}>Review</button>
                      </article>
                    ))}
                  </div>
                  <div className="officer-pagination">
                    <span>Page {page} · {PAGE_SIZE} per page</span>
                    <div>
                      <button type="button" className="secondary-button" disabled={page <= 1 || queueLoading} onClick={() => setPage((current) => Math.max(1, current - 1))}>Previous</button>
                      <button type="button" className="secondary-button" disabled={queue.length < PAGE_SIZE || queueLoading} onClick={() => setPage((current) => current + 1)}>Next</button>
                    </div>
                  </div>
                </>
              )}
            </section>
          ) : (
            <section className="officer-insights" aria-label="Department analytics">
              {insightsLoading ? (
                <div className="complaints-section dashboard-state" role="status">Loading department analytics…</div>
              ) : insightsError ? (
                <div className="complaints-section dashboard-state dashboard-state-error" role="alert">
                  <p>{insightsError}</p>
                  <button type="button" className="secondary-button" onClick={() => setInsightsRetry((count) => count + 1)}>Try again</button>
                </div>
              ) : summary ? (
                <>
                  <div className="summary-grid officer-summary-grid">
                    <article className="summary-card">
                      <div><span>Open complaints</span><strong>{(summary.totals_by_status.submitted ?? 0) + (summary.totals_by_status.assigned ?? 0) + (summary.totals_by_status.in_progress ?? 0) + (summary.totals_by_status.reopened ?? 0)}</strong></div>
                      <span className="summary-trend">Department scope</span>
                    </article>
                    <article className="summary-card">
                      <div><span>Resolved complaints</span><strong>{summary.totals_by_status.resolved ?? 0}</strong></div>
                      <span className="summary-trend">Awaiting resident confirmation</span>
                    </article>
                    <article className="summary-card">
                      <div><span>Average resolution</span><strong>{formatHours(summary.avg_resolution_time_hours)}</strong></div>
                      <span className="summary-trend">Since complaints were reported</span>
                    </article>
                  </div>

                  <section className="complaints-section officer-analytics-card">
                    <div className="section-heading">
                      <div><h2>Department performance</h2><p>Resolved count and average time from report to resolution.</p></div>
                    </div>
                    {performance.length === 0 ? (
                      <div className="dashboard-state dashboard-empty-state"><h3>No performance data yet</h3></div>
                    ) : (
                      <div className="officer-performance-list">
                        {performance.map((department) => (
                          <div className="officer-performance-row" key={department.department_id}>
                            <strong>{department.department_name}</strong>
                            <span>{department.resolved_complaint_count} resolved</span>
                            <span>{formatHours(department.avg_resolution_time_hours)} average</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  <section className="complaints-section officer-analytics-card">
                    <div className="section-heading">
                      <div><h2>Department hotspots</h2><p>Recent clusters reported by the backend, with approximate center and radius.</p></div>
                      <button type="button" className="secondary-button" disabled={refreshingHotspots} onClick={() => void loadInsights(true)}>
                        {refreshingHotspots ? 'Refreshing…' : 'Refresh hotspots'}
                      </button>
                    </div>
                    {hotspotError && <div className="action-message action-error officer-category-error" role="alert">{hotspotError}</div>}
                    {hotspots.length === 0 ? (
                      <div className="dashboard-state dashboard-empty-state"><h3>No hotspots available</h3><p>Hotspots are calculated from recent reports and may be empty when clusters are too small.</p></div>
                    ) : (
                      <div className="officer-hotspot-list">
                        {hotspots.map((hotspot) => (
                          <article className="officer-hotspot-card" key={hotspot.cell_or_cluster_id}>
                            <div>
                              <strong>{hotspot.category_id === null ? 'All categories' : titleCase(categoryNames.get(hotspot.category_id) ?? 'Category unavailable')}</strong>
                              <span>{hotspot.complaint_count} complaints · radius {Math.round(hotspot.radius_m)} m</span>
                            </div>
                            <span className="officer-hotspot-score">Score {hotspot.score.toFixed(2)}</span>
                            <span className="officer-coordinate-link">
                              Approx. {hotspot.center_lat.toFixed(5)}, {hotspot.center_lng.toFixed(5)}
                            </span>
                          </article>
                        ))}
                      </div>
                    )}
                  </section>
                </>
              ) : null}
            </section>
          )}
        </div>
      </main>

      {selectedComplaintId !== null && (
        <OfficerComplaintModal
          complaintId={selectedComplaintId}
          officerId={profile.id}
          categoryNames={categoryNames}
          queueComplaints={queue}
          onClose={() => setSelectedComplaintId(null)}
          onChanged={refreshQueue}
          onUnauthorized={onUnauthorized}
        />
      )}
    </div>
  )
}
