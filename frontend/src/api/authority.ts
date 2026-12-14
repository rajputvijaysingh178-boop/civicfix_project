import { authenticatedRequest } from './auth'
import type {
  AnalyticsSummary,
  AuthorityFilters,
  Complaint,
  DepartmentPerformance,
  Hotspot,
  VerificationResult,
} from '../types'

export function getAuthorityComplaints(filters: AuthorityFilters): Promise<Complaint[]> {
  const params = new URLSearchParams({
    page: String(filters.page),
    page_size: String(filters.page_size),
  })
  if (filters.status) params.set('status', filters.status)
  if (filters.category_id) params.set('category_id', String(filters.category_id))
  if (filters.priority) params.set('priority', filters.priority)

  return authenticatedRequest<Complaint[]>(`/authority/complaints?${params.toString()}`)
}

export function assignComplaintToMe(
  complaintId: number,
  officerId: string,
): Promise<Complaint> {
  return authenticatedRequest<Complaint>(`/authority/complaints/${complaintId}/assign`, {
    method: 'POST',
    body: JSON.stringify({ officer_id: officerId }),
  })
}

export function updateComplaintStatus(
  complaintId: number,
  note: string | null,
): Promise<Complaint> {
  return authenticatedRequest<Complaint>(`/authority/complaints/${complaintId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ new_status: 'in_progress', note }),
  })
}

export function resolveComplaint(
  complaintId: number,
  photo: File,
  note: string,
): Promise<VerificationResult> {
  const formData = new FormData()
  formData.append('photo', photo)
  if (note.trim()) formData.append('note', note.trim())

  return authenticatedRequest<VerificationResult>(
    `/authority/complaints/${complaintId}/resolve`,
    { method: 'POST', body: formData },
  )
}

export function mergeComplaint(
  complaintId: number,
  masterComplaintId: number,
): Promise<{ message: string }> {
  return authenticatedRequest<{ message: string }>(
    `/authority/complaints/${complaintId}/merge`,
    {
      method: 'POST',
      body: JSON.stringify({ master_complaint_id: masterComplaintId }),
    },
  )
}

export function getAnalyticsSummary(): Promise<AnalyticsSummary> {
  return authenticatedRequest<AnalyticsSummary>('/analytics/summary')
}

export function getDepartmentPerformance(): Promise<DepartmentPerformance[]> {
  return authenticatedRequest<DepartmentPerformance[]>('/analytics/department-performance')
}

export function getHotspots(refresh = false): Promise<Hotspot[]> {
  const params = new URLSearchParams({ limit: '10' })
  if (refresh) params.set('refresh', 'true')
  return authenticatedRequest<Hotspot[]>(`/analytics/hotspots?${params.toString()}`)
}
