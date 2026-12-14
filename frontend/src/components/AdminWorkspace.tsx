import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ApiError, errorMessage, type UserProfile } from '../api/auth'
import {
  createAdminCategory,
  createAdminDepartment,
  getAdminDepartments,
  getAdminUsers,
  routeUnassignedCategoryComplaints,
  updateAdminCategoryDepartment,
  updateUserRole,
  type AdminUser,
  type Department,
  type UserRole,
  type UpdatedUser,
} from '../api/admin'
import {
  getAnalyticsSummary,
  getDepartmentPerformance,
  getHotspots,
} from '../api/authority'
import { getCategories } from '../api/complaints'
import type {
  AnalyticsSummary,
  Category,
  DepartmentPerformance,
  Hotspot,
} from '../types'

type AdminWorkspaceProps = {
  profile: UserProfile
  theme: 'light' | 'dark'
  onToggleTheme: () => void
  onLogout: () => void
  onUnauthorized: () => void
  onProfileUpdated: (profile: UserProfile) => void
}

type Section = 'overview' | 'departments' | 'roles' | 'routing'
const USER_PAGE_SIZE = 50

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'A'
}

function hoursLabel(hours: number | null) {
  return hours === null ? '—' : `${hours.toFixed(1)} h`
}

function AdminSection({
  title,
  icon,
  active,
  onClick,
}: {
  title: string
  icon: string
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className={`nav-item ${active ? 'nav-item-active' : ''}`}
      aria-current={active ? 'page' : undefined}
      onClick={onClick}
    >
      <span className="admin-nav-icon" aria-hidden="true">{icon}</span>
      <span>{title}</span>
    </button>
  )
}

export function AdminWorkspace({
  profile,
  theme,
  onToggleTheme,
  onLogout,
  onUnauthorized,
  onProfileUpdated,
}: AdminWorkspaceProps) {
  const [section, setSection] = useState<Section>('overview')
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  const [departments, setDepartments] = useState<Department[]>([])
  const [departmentsLoading, setDepartmentsLoading] = useState(true)
  const [departmentsError, setDepartmentsError] = useState('')
  const [departmentName, setDepartmentName] = useState('')
  const [departmentDescription, setDepartmentDescription] = useState('')
  const [departmentEmail, setDepartmentEmail] = useState('')
  const [creatingDepartment, setCreatingDepartment] = useState(false)
  const [departmentMessage, setDepartmentMessage] = useState('')
  const [departmentMessageError, setDepartmentMessageError] = useState(false)

  const [categories, setCategories] = useState<Category[]>([])
  const [categoriesLoading, setCategoriesLoading] = useState(true)
  const [categoriesError, setCategoriesError] = useState('')
  const [newCategoryName, setNewCategoryName] = useState('')
  const [creatingCategory, setCreatingCategory] = useState(false)
  const [categorySelections, setCategorySelections] = useState<Record<number, string>>({})
  const [savingCategoryId, setSavingCategoryId] = useState<number | null>(null)
  const [categoryMessage, setCategoryMessage] = useState('')
  const [categoryMessageError, setCategoryMessageError] = useState(false)
  const [routeConfirmCategoryId, setRouteConfirmCategoryId] = useState<number | null>(null)
  const [routingCategoryId, setRoutingCategoryId] = useState<number | null>(null)

  const [userId, setUserId] = useState('')
  const [users, setUsers] = useState<AdminUser[]>([])
  const [usersLoading, setUsersLoading] = useState(true)
  const [usersError, setUsersError] = useState('')
  const [userSearch, setUserSearch] = useState('')
  const [appliedUserSearch, setAppliedUserSearch] = useState('')
  const [userPage, setUserPage] = useState(1)
  const [nextRole, setNextRole] = useState<UserRole>('resident')
  const [roleDepartmentId, setRoleDepartmentId] = useState('')
  const [updatingRole, setUpdatingRole] = useState(false)
  const [roleResult, setRoleResult] = useState<UpdatedUser | null>(null)
  const [roleError, setRoleError] = useState('')

  const [summary, setSummary] = useState<AnalyticsSummary | null>(null)
  const [performance, setPerformance] = useState<DepartmentPerformance[]>([])
  const [hotspots, setHotspots] = useState<Hotspot[]>([])
  const [analyticsLoading, setAnalyticsLoading] = useState(true)
  const [analyticsError, setAnalyticsError] = useState('')
  const [refreshingHotspots, setRefreshingHotspots] = useState(false)
  const [hotspotError, setHotspotError] = useState('')

  const loadDepartments = useCallback(async () => {
    try {
      setDepartments(await getAdminDepartments())
      setDepartmentsError('')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized()
      else setDepartmentsError(errorMessage(error))
    } finally {
      setDepartmentsLoading(false)
    }
  }, [onUnauthorized])

  const loadUsers = useCallback(async () => {
    try {
      setUsers(await getAdminUsers(appliedUserSearch, userPage, USER_PAGE_SIZE))
      setUsersError('')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized()
      else setUsersError(errorMessage(error))
    } finally {
      setUsersLoading(false)
    }
  }, [appliedUserSearch, onUnauthorized, userPage])

  const loadCategories = useCallback(async () => {
    try {
      setCategories(await getCategories())
      setCategoriesError('')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized()
      else setCategoriesError(errorMessage(error))
    } finally {
      setCategoriesLoading(false)
    }
  }, [onUnauthorized])

  const loadAnalytics = useCallback(async () => {
    try {
      const [nextSummary, nextPerformance, nextHotspots] = await Promise.all([
        getAnalyticsSummary(),
        getDepartmentPerformance(),
        getHotspots(),
      ])
      setSummary(nextSummary)
      setPerformance(nextPerformance)
      setHotspots(nextHotspots)
      setAnalyticsError('')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized()
      else setAnalyticsError(errorMessage(error))
    } finally {
      setAnalyticsLoading(false)
    }
  }, [onUnauthorized])

  useEffect(() => {
    void loadDepartments()
    void loadUsers()
    void loadCategories()
    void loadAnalytics()
  }, [loadAnalytics, loadCategories, loadDepartments, loadUsers])

  const chooseSection = (next: Section) => {
    setSection(next)
    setMobileNavOpen(false)
  }

  const submitUserSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const nextSearch = userSearch.trim()
    setUsersLoading(true)
    setUsersError('')
    if (nextSearch === appliedUserSearch && userPage === 1) {
      void loadUsers()
      return
    }
    setUserPage(1)
    setAppliedUserSearch(nextSearch)
  }

  const selectUser = (user: AdminUser) => {
    setUserId(user.id)
    setNextRole(user.role)
    setRoleDepartmentId(user.department_id === null ? '' : String(user.department_id))
    setRoleResult(null)
    setRoleError('')
  }

  const submitCategory = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setCreatingCategory(true)
    setCategoryMessage('')
    setCategoryMessageError(false)
    try {
      const created = await createAdminCategory(newCategoryName.trim())
      setCategories((current) => [...current, created].sort((a, b) => a.name.localeCompare(b.name)))
      setCategoriesError('')
      setNewCategoryName('')
      setCategoryMessage(`${created.name} was added and needs routing.`)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized()
      else {
        setCategoryMessage(errorMessage(error))
        setCategoryMessageError(true)
      }
    } finally {
      setCreatingCategory(false)
    }
  }

  const saveCategoryRouting = async (category: Category) => {
    const selectedDepartment = categorySelections[category.id] ??
      (category.default_department_id === null ? '' : String(category.default_department_id))
    setSavingCategoryId(category.id)
    setCategoryMessage('')
    setCategoryMessageError(false)
    try {
      const updated = await updateAdminCategoryDepartment(
        category.id,
        selectedDepartment ? Number(selectedDepartment) : null,
      )
      setCategories((current) => current.map((item) => item.id === updated.id ? updated : item))
      setCategorySelections((current) => ({
        ...current,
        [updated.id]: updated.default_department_id === null ? '' : String(updated.default_department_id),
      }))
      const departmentName = departments.find((department) => department.id === updated.default_department_id)?.name
      setCategoryMessage(
        updated.default_department_id === null
          ? `${updated.name} is now marked as needing routing. Existing complaints were not changed.`
          : `${updated.name} now routes new complaints to ${departmentName ?? `department #${updated.default_department_id}`}. Existing complaints were not changed.`,
      )
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized()
      else {
        setCategoryMessage(errorMessage(error))
        setCategoryMessageError(true)
      }
    } finally {
      setSavingCategoryId(null)
    }
  }

  const routeExistingUnassigned = async (category: Category) => {
    setRoutingCategoryId(category.id)
    setCategoryMessage('')
    setCategoryMessageError(false)
    try {
      const result = await routeUnassignedCategoryComplaints(category.id)
      setCategoryMessage(`${result.routed_count} unassigned complaints in ${category.name} were routed.`)
      setRouteConfirmCategoryId(null)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized()
      else {
        setCategoryMessage(errorMessage(error))
        setCategoryMessageError(true)
      }
    } finally {
      setRoutingCategoryId(null)
    }
  }

  const submitDepartment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setCreatingDepartment(true)
    setDepartmentMessage('')
    setDepartmentMessageError(false)
    try {
      const created = await createAdminDepartment({
        name: departmentName.trim(),
        description: departmentDescription.trim(),
        contact_email: departmentEmail.trim(),
      })
      setDepartments((current) => [...current, created].sort((a, b) => a.name.localeCompare(b.name)))
      setDepartmentName('')
      setDepartmentDescription('')
      setDepartmentEmail('')
      setDepartmentMessage(`${created.name} was created.`)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized()
      else {
        setDepartmentMessage(errorMessage(error))
        setDepartmentMessageError(true)
      }
    } finally {
      setCreatingDepartment(false)
    }
  }

  const submitRoleChange = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setRoleError('')
    setRoleResult(null)
    if (nextRole === 'officer' && !roleDepartmentId) {
      setRoleError('Select a department when assigning the officer role.')
      return
    }

    setUpdatingRole(true)
    try {
      const updated = await updateUserRole(
        userId.trim(),
        nextRole,
        nextRole === 'officer' ? Number(roleDepartmentId) : null,
      )
      setRoleResult(updated)
      if (updated.id === profile.id) {
        onProfileUpdated(updated)
        return
      }
      setUsersLoading(true)
      setUsersError('')
      await loadUsers()
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized()
      else setRoleError(errorMessage(error))
    } finally {
      setUpdatingRole(false)
    }
  }

  const refreshHotspots = async () => {
    setRefreshingHotspots(true)
    setHotspotError('')
    try {
      setHotspots(await getHotspots(true))
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized()
      else setHotspotError(errorMessage(error))
    } finally {
      setRefreshingHotspots(false)
    }
  }

  return (
    <div className="officer-shell admin-shell">
      <aside className={`sidebar ${mobileNavOpen ? 'sidebar-open' : ''}`} aria-label="Admin navigation">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true"><span /></div>
          <span>CivicFix</span>
        </div>
        <nav className="side-nav">
          <AdminSection title="Overview" icon="⌂" active={section === 'overview'} onClick={() => chooseSection('overview')} />
          <AdminSection title="Departments" icon="▤" active={section === 'departments'} onClick={() => chooseSection('departments')} />
          <AdminSection title="Category routing" icon="⇄" active={section === 'routing'} onClick={() => chooseSection('routing')} />
          <AdminSection title="User roles" icon="◎" active={section === 'roles'} onClick={() => chooseSection('roles')} />
        </nav>
        <div className="sidebar-user officer-sidebar-user">
          <div className="avatar" aria-hidden="true">{initials(profile.name)}</div>
          <div><strong>{profile.name}</strong><span>Administrator</span></div>
          <div className="profile-actions">
            <button type="button" className="theme-toggle" aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`} aria-pressed={theme === 'dark'} onClick={onToggleTheme}>
              {theme === 'light' ? '◐ Dark mode' : '☼ Light mode'}
            </button>
            <button type="button" className="logout-button" onClick={onLogout}>Log out</button>
          </div>
        </div>
      </aside>

      {mobileNavOpen && <button className="nav-backdrop" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} />}

      <main className="main-content officer-main">
        <header className="topbar">
          <button className="icon-button menu-button" type="button" aria-label="Open navigation" onClick={() => setMobileNavOpen(true)}>☰</button>
          <div className="mobile-brand">CivicFix Admin</div>
          <span className="admin-mobile-role">Admin</span>
        </header>

        <div className="page officer-page admin-page">
          <div className="page-heading">
            <div>
              <p className="eyebrow">Admin workspace</p>
              <h1>{section === 'overview' ? `Welcome, ${profile.name}` : section === 'departments' ? 'Departments' : section === 'routing' ? 'Category routing' : 'User roles'}</h1>
              <p className="page-subtitle">
                {section === 'overview'
                  ? 'Citywide service information available to administrators.'
                  : section === 'departments'
                    ? 'Create and review the departments used for service routing.'
                    : section === 'routing'
                      ? 'Map each backend category to one default department.'
                      : 'Search users and update their assigned role.'}
              </p>
            </div>
          </div>

          {section === 'overview' && (
            <section aria-label="Administrative analytics">
              {analyticsLoading ? (
                <div className="dashboard-state" role="status">Loading administrative analytics…</div>
              ) : analyticsError ? (
                <div className="dashboard-state dashboard-state-error" role="alert">
                  <p>{analyticsError}</p>
                  <button type="button" className="secondary-button" onClick={() => { setAnalyticsLoading(true); setAnalyticsError(''); void loadAnalytics() }}>Try again</button>
                </div>
              ) : (
                <>
                  <section className="summary-grid admin-summary-grid" aria-label="Complaint summary">
                    <article className="summary-card">
                      <div><span>Total complaints</span><strong>{summary ? Object.values(summary.totals_by_status).reduce((total, count) => total + count, 0) : '—'}</strong></div>
                      <span className="summary-trend">All departments</span>
                    </article>
                    <article className="summary-card">
                      <div><span>Average resolution</span><strong>{hoursLabel(summary?.avg_resolution_time_hours ?? null)}</strong></div>
                      <span className="summary-trend">Resolved complaints</span>
                    </article>
                    <article className="summary-card">
                      <div><span>Departments</span><strong>{performance.length}</strong></div>
                      <span className="summary-trend">Performance records</span>
                    </article>
                  </section>

                  <section className="complaints-section admin-panel">
                    <div className="section-heading">
                      <div><h2>Complaint totals by status</h2><p>Citywide totals returned by the admin analytics route.</p></div>
                    </div>
                    <div className="admin-stat-list">
                      {Object.entries(summary?.totals_by_status ?? {}).map(([status, count]) => (
                        <div className="admin-stat-row" key={status}><span>{status.replaceAll('_', ' ')}</span><strong>{count}</strong></div>
                      ))}
                    </div>
                  </section>

                  <section className="complaints-section admin-panel">
                    <div className="section-heading">
                      <div><h2>Category and department totals</h2><p>Additional breakdowns returned by the admin summary route.</p></div>
                    </div>
                    <div className="admin-breakdown-grid">
                      <div>
                        <h3>By category</h3>
                        <div className="admin-stat-list">
                          {Object.entries(summary?.totals_by_category ?? {}).map(([category, count]) => (
                            <div className="admin-stat-row" key={category}><span>{category.replaceAll('_', ' ')}</span><strong>{count}</strong></div>
                          ))}
                        </div>
                      </div>
                      <div>
                        <h3>By department</h3>
                        <div className="admin-stat-list">
                          {Object.entries(summary?.per_department_counts ?? {}).map(([department, count]) => (
                            <div className="admin-stat-row" key={department}><span>{department}</span><strong>{count}</strong></div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </section>

                  <section className="complaints-section admin-panel">
                    <div className="section-heading">
                      <div><h2>Department performance</h2><p>Resolved complaint counts and average resolution time per department.</p></div>
                    </div>
                    {performance.length === 0 ? (
                      <div className="dashboard-state">No department performance data is available.</div>
                    ) : (
                      <div className="officer-performance-list">
                        {performance.map((department) => (
                          <div className="officer-performance-row" key={department.department_id}>
                            <strong>{department.department_name}</strong>
                            <span>{department.resolved_complaint_count} resolved</span>
                            <span>Average {hoursLabel(department.avg_resolution_time_hours)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  <section className="complaints-section admin-panel">
                    <div className="section-heading">
                      <div><h2>Hotspots</h2><p>Recent report clusters available to administrators; locations are approximate.</p></div>
                      <button type="button" className="secondary-button admin-refresh-button" disabled={refreshingHotspots} onClick={() => void refreshHotspots()}>
                        {refreshingHotspots ? 'Refreshing…' : 'Recalculate'}
                      </button>
                    </div>
                    {hotspotError && <p className="action-message action-error admin-inline-message" role="alert">{hotspotError}</p>}
                    {hotspots.length === 0 ? (
                      <div className="dashboard-state">No hotspots are available. Clusters may be empty when recent reports are too sparse.</div>
                    ) : (
                      <div className="officer-hotspot-list">
                        {hotspots.map((hotspot) => (
                          <div className="officer-hotspot-card" key={hotspot.cell_or_cluster_id}>
                            <div>
                              <strong>{hotspot.complaint_count} reports · Category {hotspot.category_id ?? 'any'}</strong>
                              <span>Approx. {Math.round(hotspot.radius_m)} m radius</span>
                            </div>
                            <span className="officer-hotspot-score">Score {hotspot.score.toFixed(2)}</span>
                            <a className="officer-coordinate-link" href={`https://www.google.com/maps?q=${hotspot.center_lat},${hotspot.center_lng}`} target="_blank" rel="noreferrer">
                              {hotspot.center_lat.toFixed(4)}, {hotspot.center_lng.toFixed(4)}
                            </a>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </>
              )}
            </section>
          )}

          {section === 'departments' && (
            <div className="admin-management-grid">
              <section className="complaints-section admin-panel">
                <div className="section-heading"><div><h2>Departments</h2><p>Existing departments available for officer assignment.</p></div></div>
                {departmentsLoading ? (
                  <div className="dashboard-state" role="status">Loading departments…</div>
                ) : departmentsError ? (
                  <div className="dashboard-state dashboard-state-error" role="alert">
                    <p>{departmentsError}</p>
                    <button type="button" className="secondary-button" onClick={() => { setDepartmentsLoading(true); setDepartmentsError(''); void loadDepartments() }}>Try again</button>
                  </div>
                ) : departments.length === 0 ? (
                  <div className="dashboard-state">No departments yet. Create one to assign officers.</div>
                ) : (
                  <div className="admin-department-list">
                    {departments.map((department) => (
                      <article className="admin-department-card" key={department.id}>
                        <div><span>Department #{department.id}</span><strong>{department.name}</strong></div>
                        <p>{department.description}</p>
                        <a href={`mailto:${department.contact_email}`}>{department.contact_email}</a>
                      </article>
                    ))}
                  </div>
                )}
              </section>

              <section className="complaints-section admin-panel">
                <div className="section-heading"><div><h2>Create a department</h2><p>All fields match the existing department-create schema.</p></div></div>
                <form className="admin-form" onSubmit={(event) => void submitDepartment(event)}>
                  <label>
                    Department name
                    <input required minLength={1} maxLength={100} value={departmentName} onChange={(event) => setDepartmentName(event.target.value)} />
                  </label>
                  <label>
                    Description
                    <input required minLength={1} maxLength={100} value={departmentDescription} onChange={(event) => setDepartmentDescription(event.target.value)} />
                  </label>
                  <label>
                    Contact email
                    <input required type="email" value={departmentEmail} onChange={(event) => setDepartmentEmail(event.target.value)} />
                  </label>
                  {departmentMessage && <p className={`action-message ${departmentMessageError ? 'action-error' : 'action-success'}`} role={departmentMessageError ? 'alert' : 'status'}>{departmentMessage}</p>}
                  <button type="submit" className="primary-button" disabled={creatingDepartment}>
                    {creatingDepartment ? 'Creating…' : 'Create department'}
                  </button>
                </form>
              </section>
            </div>
          )}

          {section === 'routing' && (
            <>
              <section className="complaints-section admin-panel">
                <div className="section-heading">
                  <div><h2>Category routing</h2><p>Mappings apply to new complaints. Saving a mapping never changes existing complaint assignments.</p></div>
                </div>
                <div className="admin-limitation-note">
                  Unmapped categories show as “Needs routing.” Add a department in Departments first, then select it here. Routing existing unassigned complaints is a separate, confirmed action.
                </div>
                {categoryMessage && (
                  <p className={`action-message ${categoryMessageError ? 'action-error' : 'action-success'} admin-inline-message`} role={categoryMessageError ? 'alert' : 'status'}>
                    {categoryMessage}
                  </p>
                )}
                {categoriesLoading ? (
                  <div className="dashboard-state" role="status">Loading categories…</div>
                ) : categoriesError ? (
                  <div className="dashboard-state dashboard-state-error" role="alert">
                    <p>{categoriesError}</p>
                    <button type="button" className="secondary-button" onClick={() => { setCategoriesLoading(true); setCategoriesError(''); void loadCategories() }}>Try again</button>
                  </div>
                ) : categories.length === 0 ? (
                  <div className="dashboard-state dashboard-empty-state">
                    <h3>No categories yet</h3>
                    <p>Add a category below; it will remain marked as needing routing until mapped.</p>
                  </div>
                ) : (
                  <div className="admin-category-list">
                    {categories.map((category) => {
                      const selectedDepartment = categorySelections[category.id] ??
                        (category.default_department_id === null ? '' : String(category.default_department_id))
                      const savedDepartment = category.default_department_id === null ? '' : String(category.default_department_id)
                      const mappingHasChanges = selectedDepartment !== savedDepartment
                      const mappedDepartment = departments.find((department) => department.id === category.default_department_id)
                      return (
                        <article className="admin-category-card" key={category.id}>
                          <div className="admin-category-heading">
                            <div>
                              <span>Category #{category.id}</span>
                              <h3>{category.name.replaceAll('_', ' ')}</h3>
                            </div>
                            <span className={`admin-routing-status ${category.default_department_id === null ? 'needs-routing' : 'routed'}`}>
                              {category.default_department_id === null
                                ? 'Needs routing'
                                : mappedDepartment?.name ?? `Department #${category.default_department_id}`}
                            </span>
                          </div>
                          <div className="admin-category-routing-controls">
                            <label>
                              Default department
                              <select
                                aria-label={`Default department for ${category.name}`}
                                value={selectedDepartment}
                                disabled={departmentsLoading || departments.length === 0 || savingCategoryId === category.id || routeConfirmCategoryId === category.id}
                                onChange={(event) => setCategorySelections((current) => ({ ...current, [category.id]: event.target.value }))}
                              >
                                <option value="">Needs routing</option>
                                {departments.map((department) => (
                                  <option key={department.id} value={department.id}>{department.name}</option>
                                ))}
                              </select>
                            </label>
                            <button type="button" className="secondary-button" disabled={savingCategoryId === category.id || departmentsLoading || Boolean(departmentsError) || routeConfirmCategoryId === category.id} onClick={() => void saveCategoryRouting(category)}>
                              {savingCategoryId === category.id ? 'Saving…' : 'Save mapping'}
                            </button>
                          </div>
                          {departmentsError && <p className="admin-field-error">Could not load departments: {departmentsError}</p>}
                          {routeConfirmCategoryId === category.id ? (
                            <div className="admin-route-confirm" role="group" aria-label={`Confirm routing for ${category.name}`}>
                              <p>Route only unassigned, non-resolved complaints in submitted or reopened status to this category’s saved department. Assigned and resolved complaints will not be changed.</p>
                              <div>
                                <button type="button" className="secondary-button" onClick={() => setRouteConfirmCategoryId(null)}>Cancel</button>
                                <button type="button" className="primary-button" disabled={routingCategoryId === category.id || category.default_department_id === null} onClick={() => void routeExistingUnassigned(category)}>
                                  {routingCategoryId === category.id ? 'Routing…' : 'Confirm routing'}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="text-button admin-route-button"
                              disabled={category.default_department_id === null || mappingHasChanges || routingCategoryId !== null}
                              onClick={() => setRouteConfirmCategoryId(category.id)}
                            >
                              Route existing unassigned complaints
                            </button>
                          )}
                        </article>
                      )
                    })}
                  </div>
                )}
              </section>

              <section className="complaints-section admin-panel">
                <div className="section-heading">
                  <div><h2>Add a category</h2><p>Categories are loaded from the backend and do not require frontend code changes.</p></div>
                </div>
                <form className="admin-form" onSubmit={(event) => void submitCategory(event)}>
                  <label>
                    Category name
                    <input required minLength={1} maxLength={200} value={newCategoryName} onChange={(event) => setNewCategoryName(event.target.value)} />
                  </label>
                  <p className="admin-inline-note">New categories start with no department mapping and display as “Needs routing.”</p>
                  <button type="submit" className="primary-button" disabled={creatingCategory}>
                    {creatingCategory ? 'Adding…' : 'Add category'}
                  </button>
                </form>
              </section>
            </>
          )}

          {section === 'roles' && (
            <>
              <section className="complaints-section admin-panel">
                <div className="section-heading">
                  <div><h2>User directory</h2><p>Search existing accounts by name or email. User IDs and status come from the backend.</p></div>
                </div>
                <form className="admin-search-form" onSubmit={submitUserSearch}>
                  <label htmlFor="admin-user-search">Search name or email</label>
                  <input
                    id="admin-user-search"
                    type="search"
                    value={userSearch}
                    onChange={(event) => setUserSearch(event.target.value)}
                    maxLength={255}
                    placeholder="Search users…"
                  />
                  <button type="submit" className="secondary-button">Search</button>
                  <button type="button" className="secondary-button" disabled={usersLoading} onClick={() => { setUsersLoading(true); setUsersError(''); void loadUsers() }}>
                    {usersLoading ? 'Loading…' : 'Refresh'}
                  </button>
                </form>
                {usersLoading ? (
                  <div className="dashboard-state" role="status">Loading users…</div>
                ) : usersError ? (
                  <div className="dashboard-state dashboard-state-error" role="alert">
                    <p>{usersError}</p>
                    <button type="button" className="secondary-button" onClick={() => { setUsersLoading(true); setUsersError(''); void loadUsers() }}>Try again</button>
                  </div>
                ) : users.length === 0 ? (
                  <div className="dashboard-state dashboard-empty-state">
                    <h3>No matching users</h3>
                    <p>Try a different name or email search.</p>
                    {userPage > 1 && <button type="button" className="secondary-button" onClick={() => { setUsersLoading(true); setUserPage((page) => Math.max(1, page - 1)) }}>Previous page</button>}
                  </div>
                ) : (
                  <>
                    <div className="admin-user-table-wrap">
                      <table className="admin-user-table">
                        <thead>
                          <tr>
                            <th scope="col">UUID</th>
                            <th scope="col">Name</th>
                            <th scope="col">Email</th>
                            <th scope="col">Role</th>
                            <th scope="col">Department</th>
                            <th scope="col">Status</th>
                            <th scope="col"><span className="visually-hidden">Select</span></th>
                          </tr>
                        </thead>
                        <tbody>
                          {users.map((user) => (
                            <tr key={user.id} className={user.id === userId ? 'admin-user-selected' : undefined}>
                              <td className="admin-user-uuid">{user.id}</td>
                              <td>{user.name}</td>
                              <td>{user.email}</td>
                              <td>{user.role}</td>
                              <td>{user.department_name ?? (user.department_id === null ? '—' : `Department #${user.department_id}`)}</td>
                              <td><span className={`admin-user-status ${user.is_active ? 'is-active' : 'is-inactive'}`}>{user.is_active ? 'Active' : 'Inactive'}</span></td>
                              <td>
                                <button type="button" className="secondary-button admin-select-user" aria-pressed={user.id === userId} onClick={() => selectUser(user)}>
                                  {user.id === userId ? 'Selected' : 'Select'}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="officer-pagination admin-user-pagination">
                      <span>Page {userPage} · {USER_PAGE_SIZE} users per page</span>
                      <div>
                        <button type="button" className="secondary-button" disabled={userPage <= 1 || usersLoading} onClick={() => { setUsersLoading(true); setUsersError(''); setUserPage((page) => Math.max(1, page - 1)) }}>Previous</button>
                        <button type="button" className="secondary-button" disabled={users.length < USER_PAGE_SIZE || usersLoading} onClick={() => { setUsersLoading(true); setUsersError(''); setUserPage((page) => page + 1) }}>Next</button>
                      </div>
                    </div>
                  </>
                )}
              </section>

              <section className="complaints-section admin-panel admin-role-panel">
                <div className="section-heading">
                  <div><h2>Change a user role</h2><p>Select a user above, then apply the role update.</p></div>
                </div>
                <div className="admin-limitation-note">
                  Department assignment is required for officers. The backend does not clear an existing department assignment when changing a user to another role.
                </div>
                <form className="admin-form" onSubmit={(event) => void submitRoleChange(event)}>
                  <label>
                    Selected user UUID
                    <input required readOnly value={userId} placeholder="Select a user from the directory above" autoComplete="off" />
                  </label>
                  <label>
                    New role
                    <select value={nextRole} onChange={(event) => setNextRole(event.target.value as UserRole)} disabled={!userId}>
                      <option value="resident">Resident</option>
                      <option value="officer">Officer</option>
                      <option value="admin">Admin</option>
                    </select>
                  </label>
                  {nextRole === 'officer' && (
                    <label>
                      Department (required for officers)
                      <select required value={roleDepartmentId} onChange={(event) => setRoleDepartmentId(event.target.value)} disabled={departmentsLoading || departments.length === 0}>
                        <option value="">Select a department</option>
                        {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
                      </select>
                      {departmentsError && <small className="admin-field-error">Could not load departments: {departmentsError}</small>}
                      {!departmentsLoading && !departmentsError && departments.length === 0 && <small className="admin-field-error">Create a department before assigning the officer role.</small>}
                    </label>
                  )}
                  {roleError && <p className="action-message action-error" role="alert">{roleError}</p>}
                  {roleResult && (
                    <p className="action-message action-success" role="status">
                      Updated {roleResult.name} ({roleResult.id}) to {roleResult.role}
                      {roleResult.department_id === null ? '.' : ` in department #${roleResult.department_id}.`}
                    </p>
                  )}
                  <button type="submit" className="primary-button" disabled={!userId || updatingRole || (nextRole === 'officer' && (departmentsLoading || departments.length === 0))}>
                    {updatingRole ? 'Updating…' : 'Update role'}
                  </button>
                </form>
              </section>
            </>
          )}
        </div>
      </main>
    </div>
  )
}
