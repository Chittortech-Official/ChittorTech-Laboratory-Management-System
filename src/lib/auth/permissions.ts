import type { DashboardTab, LabRole } from '@/types';

export interface RolePermissionSet {
  dashboard: boolean;
  newEntry: boolean;
  previousRecords: boolean;
  submittedApplications: boolean;
  laboratoryApprovals: boolean;
  laboratoryRequests: boolean;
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
  submittedApplications: false,
  laboratoryApprovals: false,
  laboratoryRequests: false,
  analytics: false,
  reports: false,
  resources: false,
  knowledgeCentre: false,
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
    newEntry: true,              // Enabled via Dashboard "New Laboratory Entry" button (no separate nav tab)
    previousRecords: true,
    submittedApplications: true, // Dedicated Tester tracking tab
    laboratoryApprovals: false,  // Manager-only approval tab
    laboratoryRequests: true,    // New Request + My Assigned Work
    analytics: false,
    reports: true,
    resources: false,
    knowledgeCentre: false,      // Restricted for Tester per Step 4 navigation spec
    aiAssistant: false,          // Testers do not have AI Assistant access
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
    submittedApplications: false,
    laboratoryApprovals: true,
    laboratoryRequests: true,    // New Request + Feasibility Review + Work Allocation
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
    submittedApplications: false,
    laboratoryApprovals: true,
    laboratoryRequests: true,    // New Request + All Requests monitoring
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
    case 'submitted_applications':
      return perms.submittedApplications;
    case 'laboratory_approvals':
      return perms.laboratoryApprovals;
    case 'laboratory_requests':
      return perms.laboratoryRequests;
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
