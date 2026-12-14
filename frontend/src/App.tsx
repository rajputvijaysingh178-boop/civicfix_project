import { useCallback, useEffect, useState, type ReactNode } from 'react'
import {
  ApiError,
  clearStoredTokens,
  errorMessage,
  restoreSessionProfile,
  type UserProfile,
} from './api/auth'
import { getCategories, getResidentComplaints } from './api/complaints'
import './App.css'
import { AuthScreen } from './components/AuthScreen'
import { AdminWorkspace } from './components/AdminWorkspace'
import { ComplaintDetailsModal } from './components/ComplaintDetailsModal'
import { NotificationsPanel } from './components/NotificationsPanel'
import { OfficerWorkspace } from './components/OfficerWorkspace'
import { ReportComplaintModal } from './components/ReportComplaintModal'
import { ResidentComplaintAssistant } from './components/ResidentComplaintAssistant'
import type {
  Category,
  Complaint,
  ComplaintAssistantPrefill,
  ComplaintStatus,
} from './types'

type IconName =
  | 'grid'
  | 'file'
  | 'bell'
  | 'user'
  | 'plus'
  | 'location'
  | 'clock'
  | 'chevron'
  | 'menu'
  | 'close'
  | 'camera'
  | 'pin'
  | 'check'
  | 'sun'
  | 'moon'
  | 'logout'

function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, ReactNode> = {
    grid: <><rect x="3" y="3" width="7" height="7" rx="2" /><rect x="14" y="3" width="7" height="7" rx="2" /><rect x="3" y="14" width="7" height="7" rx="2" /><rect x="14" y="14" width="7" height="7" rx="2" /></>,
    file: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M8 13h8M8 17h6" /></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></>,
    user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    location: <><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0z" /><circle cx="12" cy="10" r="2.5" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    chevron: <path d="m9 18 6-6-6-6" />,
    menu: <><path d="M4 7h16M4 12h16M4 17h16" /></>,
    close: <><path d="m6 6 12 12M18 6 6 18" /></>,
    camera: <><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z" /><circle cx="12" cy="13" r="3" /></>,
    pin: <><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0z" /><circle cx="12" cy="10" r="2" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" /></>,
    moon: <path d="M20.9 13A9 9 0 0 1 11 3.1 9 9 0 1 0 20.9 13Z" />,
    logout: <><path d="M10 17l5-5-5-5M15 12H3" /><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6" /></>,
  }

  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  )
}

const navItems: { label: string; icon: IconName }[] = [
  { label: 'Dashboard', icon: 'grid' },
  { label: 'My Complaints', icon: 'file' },
  { label: 'Notifications', icon: 'bell' },
  { label: 'Profile', icon: 'user' },
]

const statusClass: Record<ComplaintStatus, string> = {
  submitted: 'status-submitted',
  assigned: 'status-assigned',
  in_progress: 'status-progress',
  resolved: 'status-resolved',
  verified: 'status-resolved',
  reopened: 'status-progress',
  duplicate: 'status-duplicate',
}

const statusLabel: Record<ComplaintStatus, string> = {
  submitted: 'Submitted',
  assigned: 'Assigned',
  in_progress: 'In progress',
  resolved: 'Resolved',
  verified: 'Verified',
  reopened: 'Reopened',
  duplicate: 'Duplicate',
}
const RESIDENT_PAGE_SIZE = 20

function StatusBadge({ status }: { status: ComplaintStatus }) {
  return <span className={`status-badge ${statusClass[status]}`}><span className="status-dot" />{statusLabel[status]}</span>
}

function formatDate(dateString: string) {
  const date = new Date(dateString)
  if (Number.isNaN(date.getTime())) return 'Date unavailable'
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date)
}

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('') || 'U'
}

function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return window.localStorage.getItem('civicfix-theme') === 'dark' ? 'dark' : 'light'
    } catch (error) {
      console.warn('Could not read the saved CivicFix theme preference.', error)
      return 'light'
    }
  })
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [authChecking, setAuthChecking] = useState(true)
  const [sessionError, setSessionError] = useState('')
  const [complaints, setComplaints] = useState<Complaint[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [categoriesById, setCategoriesById] = useState<Record<number, string>>({})
  const [complaintsLoading, setComplaintsLoading] = useState(false)
  const [complaintsError, setComplaintsError] = useState('')
  const [complaintPage, setComplaintPage] = useState(1)
  const [retryCount, setRetryCount] = useState(0)
  const [notificationsReloadKey, setNotificationsReloadKey] = useState(0)
  const [unreadNotifications, setUnreadNotifications] = useState(0)
  const [activeNav, setActiveNav] = useState('Dashboard')
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [assistantPrefill, setAssistantPrefill] = useState<ComplaintAssistantPrefill | null>(null)
  const [detailComplaintId, setDetailComplaintId] = useState<number | null>(null)

  const handleUnauthorized = useCallback(() => {
    clearStoredTokens()
    setProfile(null)
    setSessionError('Your session expired. Please sign in again.')
    setComplaints([])
    setCategories([])
    setCategoriesById({})
    setComplaintPage(1)
    setShowForm(false)
    setAssistantPrefill(null)
    setDetailComplaintId(null)
    setUnreadNotifications(0)
    setActiveNav('Dashboard')
    setMobileNavOpen(false)
  }, [])

  const refreshRelevantData = useCallback(() => {
    setComplaintPage(1)
    setRetryCount((count) => count + 1)
    setNotificationsReloadKey((count) => count + 1)
  }, [])

  const refreshNotifications = useCallback(() => {
    setNotificationsReloadKey((count) => count + 1)
  }, [])

  useEffect(() => {
    let active = true
    const restoreProfile = async () => {
      try {
        const restoredProfile = await restoreSessionProfile()
        if (active) setProfile(restoredProfile)
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          clearStoredTokens()
          if (active) setSessionError('Your session expired. Please sign in again.')
        } else if (active) {
          setSessionError(errorMessage(error))
        }
      } finally {
        if (active) setAuthChecking(false)
      }
    }

    void restoreProfile()
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!profile || profile.role !== 'resident') return
    let active = true

    const loadComplaints = async () => {
      setComplaintsLoading(true)
      setComplaintsError('')
      try {
        const [residentComplaints, residentCategories] = await Promise.all([
          getResidentComplaints(complaintPage, RESIDENT_PAGE_SIZE),
          getCategories(),
        ])
        const categoryNames = residentCategories.reduce<Record<number, string>>(
          (names, category) => {
            names[category.id] = category.name
            return names
          },
          {},
        )
        if (active) {
          setComplaints(residentComplaints)
          setCategories(residentCategories)
          setCategoriesById(categoryNames)
        }
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          if (active) handleUnauthorized()
        } else if (active) {
          setComplaintsError(errorMessage(error))
        }
      } finally {
        if (active) setComplaintsLoading(false)
      }
    }

    void loadComplaints()
    return () => {
      active = false
    }
  }, [profile, retryCount, complaintPage, handleUnauthorized])

  const toggleTheme = () => {
    const nextTheme = theme === 'light' ? 'dark' : 'light'
    setTheme(nextTheme)
    try {
      window.localStorage.setItem('civicfix-theme', nextTheme)
    } catch (error) {
      // The selected theme still applies for this session if storage is unavailable.
      console.warn('Could not save the CivicFix theme preference.', error)
    }
  }

  const openForm = () => {
    setAssistantPrefill(null)
    setShowForm(true)
  }

  const openFormWithAssistantSuggestion = (prefill: ComplaintAssistantPrefill) => {
    setAssistantPrefill(prefill)
    setShowForm(true)
  }

  const selectNav = (label: string) => {
    setActiveNav(label)
    setMobileNavOpen(false)
    if (label === 'Notifications') {
      document.getElementById('resident-notifications')?.scrollIntoView({ behavior: 'smooth' })
    } else if (label === 'My Complaints') {
      document.getElementById('resident-complaints')?.scrollIntoView({ behavior: 'smooth' })
    } else if (label === 'Profile') {
      document.getElementById('resident-profile')?.scrollIntoView({ behavior: 'smooth' })
    } else if (label === 'Dashboard') {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }

  const logout = () => {
    clearStoredTokens()
    setProfile(null)
    setSessionError('')
    setActiveNav('Dashboard')
    setMobileNavOpen(false)
    setComplaintPage(1)
    setComplaints([])
    setCategories([])
    setCategoriesById({})
    setShowForm(false)
    setAssistantPrefill(null)
    setDetailComplaintId(null)
    setUnreadNotifications(0)
  }

  const inProgressCount = complaints.filter(
    (complaint) => complaint.status === 'in_progress',
  ).length
  const resolvedCount = complaints.filter(
    (complaint) => complaint.status === 'resolved' || complaint.status === 'verified',
  ).length
  const summaryUnavailable = complaintsLoading || Boolean(complaintsError)

  return (
    <div className="app-shell" data-theme={theme}>
      {authChecking ? (
        <div className="auth-loading" role="status">Checking your CivicFix session…</div>
      ) : profile?.role === 'officer' ? (
        <OfficerWorkspace
          profile={profile}
          theme={theme}
          onToggleTheme={toggleTheme}
          onLogout={logout}
          onUnauthorized={handleUnauthorized}
        />
      ) : profile?.role === 'admin' ? (
        <AdminWorkspace
          profile={profile}
          theme={theme}
          onToggleTheme={toggleTheme}
          onLogout={logout}
          onUnauthorized={handleUnauthorized}
          onProfileUpdated={setProfile}
        />
      ) : profile?.role === 'resident' ? (
        <>
      <aside className={`sidebar ${mobileNavOpen ? 'sidebar-open' : ''}`} aria-label="Primary navigation">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true"><span /></div>
          <span>CivicFix</span>
        </div>

        <nav className="side-nav">
          {navItems.map((item) => (
            <button
              key={item.label}
              type="button"
              className={`nav-item ${activeNav === item.label ? 'nav-item-active' : ''}`}
              onClick={() => selectNav(item.label)}
              aria-current={activeNav === item.label ? 'page' : undefined}
            >
              <Icon name={item.icon} />
              <span>{item.label}</span>
              {item.label === 'Notifications' && unreadNotifications > 0 && (
                <span className="notification-count">{unreadNotifications > 99 ? '99+' : unreadNotifications}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-user">
          <div className="avatar" aria-hidden="true">{initials(profile.name)}</div>
          <div>
            <strong>{profile.name}</strong>
            <span>{profile.role}</span>
          </div>
          <div className="profile-actions">
            <button
              type="button"
              className="theme-toggle"
              aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
              aria-pressed={theme === 'dark'}
              onClick={toggleTheme}
            >
              <Icon name={theme === 'light' ? 'moon' : 'sun'} size={18} />
              <span>{theme === 'light' ? 'Dark mode' : 'Light mode'}</span>
            </button>
            <button type="button" className="logout-button" onClick={logout}>
              <Icon name="logout" size={17} />
              <span>Log out</span>
            </button>
          </div>
        </div>
      </aside>

      {mobileNavOpen && <button className="nav-backdrop" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} />}

      <main className="main-content">
        <header className="topbar">
          <button className="icon-button menu-button" type="button" aria-label="Open navigation" onClick={() => setMobileNavOpen(true)}>
            <Icon name="menu" />
          </button>
          <div className="mobile-brand">CivicFix</div>
          <button className="icon-button notification-button" type="button" aria-label="Notifications" onClick={() => selectNav('Notifications')}>
            <Icon name="bell" />
            <span />
          </button>
        </header>

        <div className="page">
          <div className="page-heading">
            <div>
              <p className="eyebrow">Resident portal</p>
              <h1>Good morning, {profile.name}</h1>
              <p className="page-subtitle">Here’s what’s happening with your complaints. Counts reflect the current page.</p>
            </div>
            <button className="primary-button" type="button" onClick={openForm}>
              <Icon name="plus" size={18} />
              Report an issue
            </button>
          </div>

          <section className="summary-grid" aria-label="Complaint summary">
            <article className="summary-card">
              <div className="summary-icon teal"><Icon name="file" /></div>
              <div><span>Complaints shown</span><strong>{summaryUnavailable ? '—' : complaints.length}</strong></div>
              <span className="summary-trend">Page {complaintPage}</span>
            </article>
            <article className="summary-card">
              <div className="summary-icon blue"><Icon name="clock" /></div>
              <div><span>In progress here</span><strong>{summaryUnavailable ? '—' : inProgressCount}</strong></div>
              <span className="summary-trend">Current page</span>
            </article>
            <article className="summary-card">
              <div className="summary-icon green"><Icon name="check" /></div>
              <div><span>Resolved here</span><strong>{summaryUnavailable ? '—' : resolvedCount}</strong></div>
              <span className="summary-trend">Current page</span>
            </article>
          </section>

          <ResidentComplaintAssistant
            categories={categories}
            onUseSuggestion={openFormWithAssistantSuggestion}
            onUnauthorized={handleUnauthorized}
          />

          <section className="complaints-section" id="resident-complaints">
            <div className="section-heading">
              <div>
                <h2>Recent complaints</h2>
                <p>Track the status of issues you’ve reported.</p>
              </div>
              <button className="text-button" type="button" onClick={() => selectNav('My Complaints')}>
                View all <Icon name="chevron" size={15} />
              </button>
            </div>

            {complaintsLoading ? (
              <div className="dashboard-state" role="status">Loading your complaints…</div>
            ) : complaintsError ? (
              <div className="dashboard-state dashboard-state-error" role="alert">
                <p>{complaintsError}</p>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setRetryCount((count) => count + 1)}
                >
                  Try again
                </button>
              </div>
            ) : complaints.length === 0 ? (
              <div className="dashboard-state dashboard-empty-state">
                <div className="empty-state-icon" aria-hidden="true"><Icon name="file" size={23} /></div>
                <h3>{complaintPage === 1 ? 'No complaints yet' : 'No complaints on this page'}</h3>
                <p>{complaintPage === 1 ? 'When you report a local issue, it will appear here with its status and updates.' : 'You have reached the end of your complaint list.'}</p>
                {complaintPage === 1 ? (
                  <button className="secondary-button" type="button" onClick={openForm}>Report an issue</button>
                ) : (
                  <button className="secondary-button" type="button" onClick={() => setComplaintPage((page) => Math.max(1, page - 1))}>Previous page</button>
                )}
              </div>
            ) : (
              <div className="complaint-table" role="table" aria-label="Recent complaints">
                <div className="table-header" role="row">
                  <span role="columnheader">Issue</span>
                  <span role="columnheader">Location</span>
                  <span role="columnheader">Status</span>
                  <span role="columnheader">Last update</span>
                  <span aria-hidden="true" />
                </div>
                {complaints.map((complaint) => {
                  const categoryName = categoriesById[complaint.category_id] ?? 'Category unavailable'
                  return (
                    <div className="table-row" role="row" key={complaint.id}>
                      <div className="issue-cell" role="cell">
                        <div className="issue-icon" aria-hidden="true">📍</div>
                        <div>
                          <strong>{complaint.title}</strong>
                          <span>ID #{complaint.id} · {categoryName}</span>
                        </div>
                      </div>
                      <div className="location-cell" role="cell">
                        <Icon name="location" size={15} />
                        {complaint.address_text?.trim() || 'Address not provided'}
                      </div>
                      <div role="cell"><StatusBadge status={complaint.status} /></div>
                      <div className="date-cell" role="cell">{formatDate(complaint.updated_at)}</div>
                      <button className="row-button" type="button" aria-label={`View complaint ${complaint.id}`} onClick={() => setDetailComplaintId(complaint.id)}>
                        <Icon name="chevron" size={17} />
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
            {!complaintsLoading && !complaintsError && complaints.length > 0 && (
              <div className="officer-pagination resident-pagination">
                <span>Page {complaintPage} · {RESIDENT_PAGE_SIZE} per page · total count not provided by the API</span>
                <div>
                  <button type="button" className="secondary-button" disabled={complaintPage <= 1} onClick={() => setComplaintPage((page) => Math.max(1, page - 1))}>Previous</button>
                  <button type="button" className="secondary-button" disabled={complaints.length < RESIDENT_PAGE_SIZE} onClick={() => setComplaintPage((page) => page + 1)}>Next</button>
                </div>
              </div>
            )}
          </section>
          <NotificationsPanel
            reloadKey={notificationsReloadKey}
            onUnreadCount={setUnreadNotifications}
            onChanged={refreshNotifications}
            onViewComplaint={(complaintId) => setDetailComplaintId(complaintId)}
            onUnauthorized={handleUnauthorized}
          />
          <section className="complaints-section" id="resident-profile" aria-labelledby="resident-profile-heading">
            <div className="section-heading">
              <div>
                <h2 id="resident-profile-heading">Your profile</h2>
                <p>Account details returned by the authenticated profile route.</p>
              </div>
            </div>
            <dl className="details-facts profile-facts">
              <div><dt>Name</dt><dd>{profile.name}</dd></div>
              <div><dt>Email</dt><dd>{profile.email}</dd></div>
              <div><dt>Role</dt><dd>{profile.role}</dd></div>
              <div><dt>Account ID</dt><dd>{profile.id}</dd></div>
            </dl>
          </section>
        </div>
      </main>

      {showForm && (
        <ReportComplaintModal
          categories={categories}
          ownComplaintIds={new Set(complaints.map((complaint) => complaint.id))}
          assistantPrefill={assistantPrefill}
          onClose={() => {
            setShowForm(false)
            setAssistantPrefill(null)
          }}
          onCreated={refreshRelevantData}
          onUnauthorized={handleUnauthorized}
        />
      )}
      {detailComplaintId !== null && (
        <ComplaintDetailsModal
          complaintId={detailComplaintId}
          categoriesById={categoriesById}
          onClose={() => setDetailComplaintId(null)}
          onChanged={refreshRelevantData}
          onUnauthorized={handleUnauthorized}
        />
      )}
        </>
      ) : profile ? (
        <main className="role-gate">
          <div className="role-gate-card">
            <p className="eyebrow">CivicFix portal</p>
            <h1>{profile.role} workspace coming soon</h1>
            <p>This account role does not have a workspace in this frontend yet.</p>
            <button type="button" className="secondary-button" onClick={logout}>Sign out</button>
          </div>
        </main>
      ) : (
        <AuthScreen
          initialMessage={sessionError}
          onAuthenticated={(authenticatedProfile) => {
            setProfile(authenticatedProfile)
            setSessionError('')
          }}
        />
      )}
    </div>
  )
}

export default App
