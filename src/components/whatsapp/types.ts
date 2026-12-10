import type {
  WhatsAppAccountRecord,
  WhatsAppChatThread,
  WhatsAppConversationMeta,
  WhatsAppTemplate,
} from "../../shared/types.ts";

export type OpsTabKey =
  | "inbox"
  | "debtors"
  | "candidates"
  | "incomplete"
  | "tasks"
  | "bulk";

export interface OpsKpiCounters {
  activeConversations: number;
  unread: number;
  unassigned: number;
  overdue: number;
  totalDebtors: number;
  upcomingInterviews: number;
  incompleteRequests: number;
  tasksOverdue: number;
  pendingPromises: number;
}

export interface OpsChatThread extends WhatsAppChatThread {
  clientName?: string | null;
  linkedRequestCode?: string | null;
  linkedCandidateName?: string | null;
  meta?: WhatsAppConversationMeta | null;
  assignedUserName?: string | null;
}

export interface OpsCandidateOption {
  id: string;
  code: string;
  fullName: string;
  profession: string;
  nationality: string;
  cvDocumentId: string | null;
  cvFileName: string | null;
}

export interface OpsClientOption {
  id: string;
  code: string;
  name: string;
  phone: string;
}

export interface OpsTeamMember {
  id: string;
  fullName: string;
  roleIds: string[];
}

export interface OpsStationPayload {
  isAdmin: boolean;
  accounts: WhatsAppAccountRecord[];
  chats: OpsChatThread[];
  approvedCandidates: OpsCandidateOption[];
  clients: OpsClientOption[];
  teamMembers: OpsTeamMember[];
  templates: WhatsAppTemplate[];
}

