import type { ConsultationListItem } from '@/services/consultations/api';
import axiosInstance from '@/utils/axiosInstance';

const BASE = '/portal/';

export type PortalDashboard = {
  clientName: string;
  firmName: string | null;
  activeCasesCount: number;
  pendingConsultationsCount: number;
  unreadMessagesCount: number;
  upcomingConsultations: ConsultationListItem[];
  upcomingAppointments: Array<{
    consultationId: number;
    subject: string;
    reference: string;
    consultationDate: string;
    format: string;
    assignedLawyer: string | null;
  }>;
  recentNotifications: Array<{
    id: number;
    type: string;
    title: string;
    message: string;
    isRead: boolean;
    createdAt: string;
    actionUrl: string;
  }>;
  recentCases: Array<{
    id: number;
    title: string;
    reference: string;
    status: string;
    caseType: string;
    updatedAt: string;
    assignedLawyer: string | null;
  }>;
  pendingConsultations: ConsultationListItem[];
};

export type PortalCaseListItem = {
  id: number;
  title: string;
  reference: string;
  caseType: string;
  status: string;
  category: string;
  summary: string | null;
  openedAt: string;
  updatedAt: string;
  lawFirm: string | null;
  assignedLawyer: {
    id: number;
    fullName: string;
    email: string;
  } | null;
};

export type PortalDocument = {
  id: number;
  name: string;
  type: string;
  size: number | null;
  date: string;
  uploadedBy: string;
  caseId: number;
  caseTitle: string;
  caseReference: string;
  url: string | null;
};

export type PortalCaseDetail = PortalCaseListItem & {
  description: string | null;
  documents: PortalDocument[];
  timeline: Array<{
    id: string | number;
    kind: string;
    message: string;
    created: string;
  }>;
  updates: Array<{
    id: number;
    content: string;
    authorName: string;
    created: string;
  }>;
  requiredActions: Array<unknown>;
};

export const apiGetPortalDashboard = () =>
  axiosInstance.get<PortalDashboard>(`${BASE}dashboard/`);

export const apiListPortalCases = () =>
  axiosInstance.get<PortalCaseListItem[]>(`${BASE}cases/`);

export const apiGetPortalCase = (id: number | string) =>
  axiosInstance.get<PortalCaseDetail>(`${BASE}cases/${id}/`);

export const apiListPortalDocuments = () =>
  axiosInstance.get<PortalDocument[]>(`${BASE}documents/`);

export type PortalInvoice = {
  id: number;
  number: string;
  status: string;
  amountHt: number;
  tva: number;
  amountTtc: number;
  currency: string;
  issueDate: string | null;
  dueDate: string | null;
  sentAt: string | null;
  caseId: number | null;
  caseReference: string;
  caseTitle: string;
  firmName: string | null;
};

export const apiListPortalInvoices = () =>
  axiosInstance.get<PortalInvoice[]>(`${BASE}invoices/`);

export const apiDownloadPortalInvoicePdf = (invoiceId: number) =>
  axiosInstance.get<Blob>(`${BASE}invoices/${invoiceId}/pdf/`, { responseType: 'blob' });
