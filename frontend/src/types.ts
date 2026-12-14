export type ComplaintStatus =
  | 'submitted'
  | 'assigned'
  | 'in_progress'
  | 'resolved'
  | 'verified'
  | 'reopened'
  | 'duplicate'

export type Complaint = {
  id: number
  title: string
  description: string
  category_id: number
  priority: string
  address_text: string | null
  status: ComplaintStatus
  latitude: number
  longitude: number
  department_id: number | null
  assigned_to: string | null
  support_count: number
  created_at: string
  updated_at: string
  resolved_at: string | null
  media: ComplaintMedia[]
}

export type ComplaintMedia = {
  id: number
  url: string
  kind: 'before' | 'after'
  created_at: string
}

export type Category = {
  id: number
  name: string
  default_department_id: number | null
}

export type ComplaintCreate = {
  title: string
  description: string
  category_id: number
  latitude: number
  longitude: number
  address_text: string | null
}

export type ComplaintAssistantAnalysis = {
  visible_issue: string
  unclear: boolean
  category_id: number | null
  category_name: string | null
  priority: ComplaintPriority | null
  suggested_department_id: number | null
  suggested_department_name: string | null
  mapped_department_id: number | null
  mapped_department_name: string | null
  assistant_message: string
}

export type ComplaintAssistantPrefill = Pick<
  ComplaintCreate,
  'title' | 'description' | 'category_id'
>

export type DuplicateCandidate = {
  complaint_id: number
  title: string
  distance_m: number
  similarity_score: number
  status: string
}

export type SupportResponse = {
  complaint_id: number
  support_count: number
  supported: boolean
}

export type StatusHistory = {
  id: number
  complaint_id: number
  old_status: string | null
  new_status: string
  changed_by: string | null
  note: string | null
  created_at: string
}

export type Notification = {
  id: number
  user_id: string
  complaint_id: number | null
  message: string
  is_read: boolean
  created_at: string
}

export type ComplaintPriority = 'other' | 'medium' | 'high' | 'urgent'

export type ComplaintFilterStatus = ComplaintStatus

export type AuthorityFilters = {
  status?: ComplaintFilterStatus
  category_id?: number
  priority?: ComplaintPriority
  page: number
  page_size: number
}

export type VerificationResult = {
  verdict: 'fixed' | 'not_fixed' | 'unclear'
  confidence: number | null
  reason: string | null
  needs_citizen_confirmation: boolean
}

export type AnalyticsSummary = {
  totals_by_status: Record<string, number>
  totals_by_category: Record<string, number>
  avg_resolution_time_hours: number | null
  per_department_counts: Record<string, number>
}

export type DepartmentPerformance = {
  department_id: number
  department_name: string
  resolved_complaint_count: number
  avg_resolution_time_hours: number | null
}

export type Hotspot = {
  cell_or_cluster_id: string
  center_lat: number
  center_lng: number
  category_id: number | null
  complaint_count: number
  score: number
  radius_m: number
}
