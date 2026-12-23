import type { RecurrenceFrequency, TaskStatus, TaskType, UserRole } from '../../shared/types.js';

export interface UserRow {
  id: number;
  username: string;
  password_hash: string;
  display_name: string;
  role: UserRole;
  title: string;
  office_phone: string;
  mobile_phone: string;
  ab_partner: string;
  wechat_openid: string | null;
  wechat_unionid: string | null;
  active: number;
  created_at: string;
  updated_at: string;
}

export interface SessionRow {
  token: string;
  user_id: number;
  expires_at: string;
  created_at: string;
}

export interface WechatBindTicketRow {
  ticket: string;
  openid: string;
  unionid: string | null;
  expires_at: string;
  used_at: string | null;
  created_at: string;
}

export interface SettingRow {
  key: string;
  value: string;
  updated_at: string;
}

export interface RecurrenceTemplateRow {
  id: number;
  title: string;
  frequency: RecurrenceFrequency;
  schedule_day: number;
  default_assignee_id: number | null;
  enabled: number;
  created_at: string;
  updated_at: string;
}

export interface TaskRow {
  id: number;
  task_type: TaskType;
  title: string;
  description: string;
  due_date: string | null;
  assignee_id: number | null;
  collaborator_ids: string;
  status: TaskStatus;
  previous_status: TaskStatus | null;
  issue_note: string;
  remark: string;
  frequency_label: string;
  template_id: number | null;
  period_key: string | null;
  completed_at: string | null;
  completed_by: number | null;
  created_by: number | null;
  updated_by: number | null;
  created_at: string;
  updated_at: string;
}

export interface AuditLogRow {
  id: number;
  entity_type: string;
  entity_id: number;
  action: string;
  summary: string;
  diff_json: string;
  actor_id: number | null;
  created_at: string;
}

export interface ResourceCategoryRow {
  id: number;
  slug: string;
  name: string;
  description: string;
  sort_order: number;
}

export interface ResourceEntryRow {
  id: number;
  category_id: number;
  payload_type: 'link' | 'content' | 'file';
  title: string;
  description: string;
  url: string;
  content_text: string;
  storage_key: string | null;
  original_name: string | null;
  mime_type: string | null;
  size_bytes: number | null;
  sort_order: number;
  updated_by: number | null;
  updated_at: string;
}

export interface WeeklySummaryRow {
  id: number;
  period_start: string;
  period_end: string;
  title: string;
  rule_draft_text: string;
  final_text: string;
  mode: 'rule' | 'llm_polished';
  stats_json: string;
  source_task_ids_json: string;
  created_by: number | null;
  created_at: string;
  updated_at: string;
}
