import { authenticatedRequest } from './auth'
import type {
  Category,
  ComplaintAssistantAnalysis,
  Complaint,
  ComplaintCreate,
  DuplicateCandidate,
  Notification,
  StatusHistory,
  SupportResponse,
} from '../types'

export function getResidentComplaints(
  page = 1,
  pageSize = 20,
): Promise<Complaint[]> {
  const params = new URLSearchParams({
    page: String(page),
    page_size: String(pageSize),
  })
  return authenticatedRequest<Complaint[]>(`/complaints?${params.toString()}`)
}

export function getCategories(): Promise<Category[]> {
  return authenticatedRequest<Category[]>('/categories')
}

export function analyzeResidentComplaint(
  image: File,
  description: string,
  sessionId: string,
): Promise<ComplaintAssistantAnalysis> {
  const formData = new FormData()
  formData.append('image', image)
  formData.append('description', description)
  formData.append('session_id', sessionId)
  return authenticatedRequest<ComplaintAssistantAnalysis>(
    '/resident/complaint-assistant/analyze',
    { method: 'POST', body: formData },
  )
}

export function checkDuplicateComplaints(
  request: Omit<ComplaintCreate, 'address_text'>,
): Promise<DuplicateCandidate[]> {
  return authenticatedRequest<DuplicateCandidate[]>('/complaints/check-duplicates', {
    method: 'POST',
    body: JSON.stringify(request),
  })
}

export function createComplaint(data: ComplaintCreate): Promise<Complaint> {
  return authenticatedRequest<Complaint>('/complaints', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export function uploadBeforePhoto(
  complaintId: number,
  photo: File,
): Promise<Complaint['media'][number]> {
  const formData = new FormData()
  formData.append('photo', photo)
  return authenticatedRequest<Complaint['media'][number]>(
    `/complaints/${complaintId}/photos/before`,
    { method: 'POST', body: formData },
  )
}

export function getComplaintDetail(complaintId: number): Promise<Complaint> {
  return authenticatedRequest<Complaint>(`/complaints/${complaintId}`)
}

export function getComplaintHistory(complaintId: number): Promise<StatusHistory[]> {
  return authenticatedRequest<StatusHistory[]>(`/complaints/${complaintId}/history`)
}

export function supportComplaint(complaintId: number): Promise<SupportResponse> {
  return authenticatedRequest<SupportResponse>(`/complaints/${complaintId}/support`, {
    method: 'POST',
  })
}

export function confirmComplaintResolution(
  complaintId: number,
  confirmed: boolean,
  comment: string | null,
): Promise<{ message: string }> {
  return authenticatedRequest<{ message: string }>(
    `/complaints/${complaintId}/confirm-resolution`,
    {
      method: 'POST',
      body: JSON.stringify({ confirmed, comment }),
    },
  )
}

export function getNotifications(): Promise<Notification[]> {
  return authenticatedRequest<Notification[]>('/notifications/')
}

export function markNotificationRead(notificationId: number): Promise<Notification> {
  return authenticatedRequest<Notification>(`/notifications/${notificationId}/read`, {
    method: 'PATCH',
  })
}
