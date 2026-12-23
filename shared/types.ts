export type UserRole = 'admin' | 'staff';

export type TaskType = 'routine' | 'adhoc' | 'supervision';

export type TaskStatus =
  | 'normal'
  | 'needs_coordination'
  | 'delayed'
  | 'pending_review'
  | 'completed';

export type RecurrenceFrequency = 'daily' | 'weekly' | 'monthly';

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  normal: '正常推进',
  needs_coordination: '需协调',
  delayed: '进度滞后',
  pending_review: '待验收',
  completed: '已办结',
};

export const TASK_TYPE_LABEL: Record<TaskType, string> = {
  routine: '常规固定',
  adhoc: '临时任务',
  supervision: '重点督办',
};

export interface PublicUser {
  id: number;
  username: string;
  displayName: string;
  role: UserRole;
  title: string;
  officePhone: string;
  mobilePhone: string;
  abPartner: string;
  wechatOpenidBound: boolean;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UserOption {
  id: number;
  displayName: string;
  title: string;
  role: UserRole;
  officePhone?: string;
  mobilePhone?: string;
  abPartner?: string;
}

export interface AuthSessionResponse {
  token: string;
  expiresAt: string;
  user: PublicUser;
}

export interface PublicSettings {
  orgName: string;
}

export interface AdminSettingsDto {
  orgName: string;
  llmBaseUrl: string;
  llmModel: string;
  llmApiKeyMasked: string;
  llmApiKeyConfigured: boolean;
}

export interface TaskDto {
  id: number;
  taskType: TaskType;
  title: string;
  description: string;
  dueDate: string | null;
  assigneeId: number | null;
  assigneeName: string;
  collaboratorIds: number[];
  status: TaskStatus;
  previousStatus: TaskStatus | null;
  issueNote: string;
  remark: string;
  frequencyLabel: string;
  templateId: number | null;
  periodKey: string | null;
  isOverdue: boolean;
  overdueDays: number;
  completedAt: string | null;
  completedBy: number | null;
  createdBy: number | null;
  updatedBy: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogDto {
  id: number;
  entityType: string;
  entityId: number;
  action: string;
  summary: string;
  actorId: number | null;
  actorName: string;
  createdAt: string;
}

export interface RecurrenceTemplateDto {
  id: number;
  title: string;
  frequency: RecurrenceFrequency;
  scheduleDay: number;
  defaultAssigneeId: number | null;
  defaultAssigneeName: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TodayTasksResponse {
  today: string;
  counts: {
    all: number;
    overdue: number;
    supervision: number;
    routine: number;
    adhoc: number;
  };
  items: TaskDto[];
}

export type KpiMetricKey =
  | 'totalMonth'
  | 'supervisionMonth'
  | 'todayTodoCount'
  | 'completedMonth'
  | 'incompleteMonth'
  | 'overdueCount';

export interface DashboardSummaryDto {
  today: string;
  month: string;
  kpis: Record<KpiMetricKey, number>;
  todayTasks: TaskDto[];
  recentSupervision: TaskDto[];
}

export interface KpiDetailResponse {
  metric: KpiMetricKey;
  label: string;
  month: string;
  items: TaskDto[];
}

export interface CalendarMonthResponse {
  today: string;
  month: string;
  days: Record<string, TaskDto[]>;
}

export interface SyncEventDto {
  type: 'create' | 'update' | 'delete' | 'toggle';
  entity: 'task' | 'template' | 'resource' | 'summary' | 'settings';
  id: number | string;
  ts: string;
}

export type ResourcePayloadType = 'link' | 'content' | 'file';

export interface ResourceCategoryDto {
  id: number;
  slug: string;
  name: string;
  description: string;
  sortOrder: number;
  entryCount: number;
}

export interface ResourceEntryDto {
  id: number;
  categoryId: number;
  payloadType: ResourcePayloadType;
  title: string;
  description: string;
  url: string;
  contentText: string;
  originalName: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  sortOrder: number;
  updatedBy: number | null;
  updatedAt: string;
}

export interface WeeklySummaryStats {
  routineDone: number;
  adhocDone: number;
  supervisionDone: number;
  supervisionActive: number;
  delayedOrOverdueCount: number;
  totalSourceCount: number;
}

export interface WeeklySummaryDraftResponse {
  periodStart: string;
  periodEnd: string;
  title: string;
  stats: WeeklySummaryStats;
  sourceTasks: TaskDto[];
  ruleDraftText: string;
}

export interface WeeklySummaryArchiveDto {
  id: number;
  periodStart: string;
  periodEnd: string;
  title: string;
  ruleDraftText: string;
  finalText: string;
  mode: 'rule' | 'llm_polished';
  stats: WeeklySummaryStats;
  sourceTaskIds: number[];
  createdBy: number | null;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

