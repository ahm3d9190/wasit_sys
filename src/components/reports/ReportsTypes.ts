import type { DocumentAccessLog, OfficeProfile, ReportSettings } from "../../shared/types.ts";

export interface ReportsOverviewResponse {
  office: OfficeProfile;
  settings: ReportSettings;
  rbac: {
    canView: boolean;
    canCustomize: boolean;
    canManageLetterhead: boolean;
    canUniversalPrint: boolean;
    canExport: boolean;
    canManageSettings: boolean;
    hideFinancialAmounts: boolean;
    hideClientPhones: boolean;
    countryScopedAccess: boolean;
    delegateCountry: string | null;
  };
  filterOptions: {
    countries: string[];
    staff: Array<{ id: string; fullName: string; role: string }>;
  };
  vitalKpis: {
    totalRequests: number;
    activeRequests: number;
    totalOrq: number;
    totalCq: number;
    totalErq: number;
    totalBookedAaq: number;
    totalInProgressIpq: number;
    totalDeliveredDhq: number;
    totalRemainingRuq: number;
    offersAcceptanceRate: number;
    acceptedOffers: number;
    totalOffers: number;
    totalProcedures: number;
    slaOnTimeCount: number;
    slaOverdueCount: number;
    slaUnresponsiveCount: number;
    slaComplianceRate: number;
  };
  requestsByStatus: Record<string, number>;
  offersMetrics: { totalOffers: number; acceptedOffers: number; acceptanceRate: number };
  candidatesByStatus: Record<string, number>;
  proceduresByStage: Record<string, number>;
  pipelineFunnel: Array<{ key: string; labelAr: string; labelEn: string; count: number }>;
  topNationalities: Array<{ label: string; count: number }>;
  topProfessions: Array<{ label: string; count: number }>;
  finance: {
    totalInvoicedSar: number;
    totalCollectedSar: number;
    totalExpensesSar: number;
    cashSurplusSar: number;
    monthlyCashflow: Array<{
      period: string;
      labelAr: string;
      labelEn: string;
      invoicedSar: number;
      collectedSar: number;
      expensesSar: number;
      cashSurplusSar: number;
    }>;
  } | null;
  employeePerformance: Array<{
    id: string;
    fullName: string;
    role: string;
    requestsAssigned: number;
    offersCreated: number;
    interviewsCoordinated: number;
    proceduresHandled: number;
    auditActions: number;
  }>;
  delegatePerformance: Array<{
    id: string;
    fullName: string;
    country: string | null;
    totalProcedures: number;
    onTimeCount: number;
    overdueCount: number;
    unresponsiveCount: number;
    handedOverCount: number;
    complianceRate: number;
  }>;
  documentAccessLogs: DocumentAccessLog[];
  liveSnapshot: {
    activeRequests: Array<{
      code: string;
      customerName: string;
      professionSummary: string;
      status: string;
      orq: number;
      erq: number;
      aaq: number;
      dhq: number;
      ruq: number;
    }>;
    activeProcedures: Array<{
      code: string;
      candidateName: string;
      customerName: string;
      delegateName: string;
      stage: string;
      slaStatus: string;
      stageAgeDays: number;
    }>;
  };
}

export interface AnalyticsCustomizationState {
  reportTitle: string;
  subtitle: string;
  executiveSummary: string;
  tableCaption: string;
  footerNote: string;
  showKpis: boolean;
  showFinanceChart: boolean;
  showPipelineFunnel: boolean;
  showDistributions: boolean;
  showStaffChartAndTable: boolean;
  showDelegateSla: boolean;
  showAccessLog: boolean;
  showStampOnPrint: boolean;
}
