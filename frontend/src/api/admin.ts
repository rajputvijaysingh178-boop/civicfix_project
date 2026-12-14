import { authenticatedRequest } from './auth'
import type { Category } from '../types'

export type Department = {
  id: number
  name: string
  description: string
  contact_email: string
}

export type UserRole = 'resident' | 'officer' | 'admin'

export type UpdatedUser = {
  id: string
  name: string
  email: string
  role: UserRole
  department_id: number | null
}

export type AdminUser = UpdatedUser & {
  department_name: string | null
  is_active: boolean
}

export type DepartmentCreate = {
  name: string
  description: string
  contact_email: string
}

export type RoutedUnassignedComplaints = {
  category_id: number
  department_id: number
  routed_count: number
}

export function getAdminDepartments(): Promise<Department[]> {
  return authenticatedRequest<Department[]>('/admin/departments')
}

export function getAdminUsers(
  search: string,
  page: number,
  pageSize: number,
): Promise<AdminUser[]> {
  const params = new URLSearchParams({
    page: String(page),
    page_size: String(pageSize),
  })
  if (search.trim()) params.set('search', search.trim())
  return authenticatedRequest<AdminUser[]>(`/admin/users?${params.toString()}`)
}

export function createAdminDepartment(
  department: DepartmentCreate,
): Promise<Department> {
  return authenticatedRequest<Department>('/admin/departments', {
    method: 'POST',
    body: JSON.stringify(department),
  })
}

export function createAdminCategory(name: string): Promise<Category> {
  return authenticatedRequest<Category>('/admin/categories', {
    method: 'POST',
    body: JSON.stringify({ name }),
  })
}

export function updateAdminCategoryDepartment(
  categoryId: number,
  defaultDepartmentId: number | null,
): Promise<Category> {
  return authenticatedRequest<Category>(
    `/admin/categories/${categoryId}/department`,
    {
      method: 'PATCH',
      body: JSON.stringify({ default_department_id: defaultDepartmentId }),
    },
  )
}

export function routeUnassignedCategoryComplaints(
  categoryId: number,
): Promise<RoutedUnassignedComplaints> {
  return authenticatedRequest<RoutedUnassignedComplaints>(
    `/admin/categories/${categoryId}/route-unassigned`,
    { method: 'POST' },
  )
}

export function updateUserRole(
  userId: string,
  role: UserRole,
  departmentId: number | null,
): Promise<UpdatedUser> {
  return authenticatedRequest<UpdatedUser>(
    `/admin/users/${encodeURIComponent(userId)}/role`,
    {
      method: 'PATCH',
      body: JSON.stringify({ role, department_id: departmentId }),
    },
  )
}
