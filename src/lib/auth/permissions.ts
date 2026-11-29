import { DashboardTab, LabRole } from '@/types';

export interface RolePermissionSet {
  dashboard: boolean;
  newEntry: boolean;
  previousRecords: boolean;
  analytics: boolean;
  reports: boolean;
  resources: boolean;
  knowledgeCentre: boolean;
  aiAssistant: boolean;
  administration: boolean;
  editProfile: boolean;
  settings: boolean;
  contactSupport: boolean;
  supportTickets: boolean;
}

const MINIMAL_UNRESOLVED_PERMISSIONS: RolePermissionSet = {
  dashboard: true,
  newEntry: false,
  previousRecords: false,
  analytics: false,
  reports: false,
  resources: false,
  knowledgeCentre: true,
  aiAssistant: false,
  administration: false,
  editProfile: false,
  settings: false,
  contactSupport: false,
  supportTickets: false,
};

export const ROLE_PERMISSIONS: Record<LabRole, RolePermissionSet> = {
  tester: {
    dashboard: true,
    newEntry: false,
    previousRecords: true,
    analytics: false,
    reports: true,
    resources: false,
    knowledgeCentre: true,
    aiAssistant: false,  // Testers do not have AI Assistant access
    administration: false,
    editProfile: false,
    settings: false,
    contactSupport: false,
    supportTickets: false,
  },
  technical_manager: {
    dashboard: true,
    newEntry: false,
    previousRecords: true,
    analytics: true,
    reports: true,
    resources: true,
    knowledgeCentre: true,
    aiAssistant: true,
    administration: false,
    editProfile: true,
    settings: true,
    contactSupport: true,
    supportTickets: true,
  },
  qa_manager: {
    dashboard: true,
    newEntry: false,
    previousRecords: true,
    analytics: true,
    reports: true,
    resources: true,
    knowledgeCentre: true,
    aiAssistant: true,
    administration: true,
    editProfile: true,
    settings: true,
    contactSupport: true,
    supportTickets: true,
  },
};

export function isValidLabRole(role?: string | null): role is LabRole {
  return role === 'tester' || role === 'technical_manager' || role === 'qa_manager';
}

export function getRolePermissions(role?: string | null): RolePermissionSet {
  const normalized = String(role || '').trim().toLowerCase();
  if (isValidLabRole(normalized)) {
    return ROLE_PERMISSIONS[normalized];
  }
  return MINIMAL_UNRESOLVED_PERMISSIONS;
}

export function canAccessDashboardTab(role: string | null | undefined, tab: DashboardTab): boolean {
  const perms = getRolePermissions(role);
  switch (tab) {
    case 'dashboard':
      return perms.dashboard;
    case 'settings':
      return perms.settings;
    case 'new_entry':
      return perms.newEntry;
    case 'previous_records':
      return perms.previousRecords;
    case 'analytics':
      return perms.analytics;
    case 'reports':
    case 'email_reports':
      return perms.reports;
    case 'laboratory_resources':
      return perms.resources;
    case 'knowledge_centre':
      return perms.knowledgeCentre;
    case 'ai_assistant':
      return perms.aiAssistant;
    case 'administration':
      return perms.administration;
    default:
      return false;
  }
}
