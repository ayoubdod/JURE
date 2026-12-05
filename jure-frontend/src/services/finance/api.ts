import axiosInstance from '@/utils/axiosInstance';
import {
  filenameFromContentDisposition,
  openPdfBlobInNewTab,
  triggerBlobDownload,
} from '@/utils/invoicePdf';

const FINANCE_BASE = '/finance/';
const CASES_BASE = '/cases/';

export type InvoiceFilters = {
  status?: string;
  client?: string;
  date_from?: string;
  date_to?: string;
  search?: string;
  page?: number;
  page_size?: number;
};

export type PaymentFilters = {
  method?: string;
  client?: string;
  date_from?: string;
  date_to?: string;
  search?: string;
  page?: number;
  page_size?: number;
};

/** Normalize list endpoints that may return paginated or bare arrays. */
export function parseFinanceListResponse<T>(
  data: API.Paginated<T> | T[] | { results?: T[]; data?: T[]; count?: number; last_page?: number }
): { results: T[]; count: number; lastPage: number } {
  if (Array.isArray(data)) {
    return { results: data, count: data.length, lastPage: 1 };
  }
  const results = data.results ?? data.data ?? [];
  return {
    results,
    count: data.count ?? results.length,
    lastPage: Math.max(1, data.last_page ?? 1),
  };
}

export const getFinanceDashboard = (year: number, period: 'month' | 'quarter' | 'year' = 'year') =>
  axiosInstance.get<API.FinanceDashboard>(`${FINANCE_BASE}dashboard/`, {
    params: { year, period },
  });

export const getInvoices = (filters?: InvoiceFilters) =>
  axiosInstance.get<API.Paginated<API.FinanceInvoiceListItem>>(`${FINANCE_BASE}invoices/`, {
    params: filters,
  });

export const getPayments = (filters?: PaymentFilters) =>
  axiosInstance.get<API.Paginated<API.FinancePaymentListItem>>(`${FINANCE_BASE}payments/`, {
    params: filters,
  });

export const getCaseFinance = (caseId: number) =>
  axiosInstance.get<API.FinanceCasePayload>(`${CASES_BASE}${caseId}/finance/`);

export const getInvoiceDetail = (invoiceId: number) =>
  axiosInstance.get<API.FinanceInvoiceDetail>(`${FINANCE_BASE}invoices/${invoiceId}/`);

/** GET PDF binary — prefer `caseId` from dossier UI (`/cases/.../invoices/.../pdf/`). */
export const getInvoicePdf = (invoiceId: number, caseId?: number | null) => {
  const path =
    caseId != null && caseId > 0
      ? `${CASES_BASE}${caseId}/invoices/${invoiceId}/pdf/`
      : `${FINANCE_BASE}invoices/${invoiceId}/pdf/`;
  return axiosInstance.get<Blob>(path, { responseType: 'blob' });
};

export async function downloadInvoicePdfFile(invoiceId: number, caseId?: number | null): Promise<void> {
  const res = await getInvoicePdf(invoiceId, caseId);
  const cd = res.headers['content-disposition'] as string | undefined;
  const name = filenameFromContentDisposition(cd, `facture-${invoiceId}.pdf`);
  triggerBlobDownload(res.data, name);
}

/** Open PDF in a new tab; revokes the object URL after a delay. */
export async function previewInvoicePdfInNewTab(invoiceId: number, caseId?: number | null): Promise<void> {
  const res = await getInvoicePdf(invoiceId, caseId);
  const url = openPdfBlobInNewTab(res.data);
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export type UpdateInvoiceBody = {
  amount_ht?: number;
  due_date?: string | null;
  notes?: string | null;
  tva_rate?: number | null;
};

/** PATCH /finance/invoices/:id/ — non-DRAFT: only due_date + notes (server enforces). */
export const updateInvoice = (invoiceId: number, data: UpdateInvoiceBody) =>
  axiosInstance.patch<API.FinanceInvoiceDetail>(`${FINANCE_BASE}invoices/${invoiceId}/`, data);

/** DELETE /finance/invoices/:id/ — 204 only for DRAFT. */
export const deleteInvoiceFinance = (invoiceId: number) =>
  axiosInstance.delete(`${FINANCE_BASE}invoices/${invoiceId}/`);

/** Firm-wide fee row (detail). */
export const getFeeDetail = (feeId: number) =>
  axiosInstance.get<API.FinanceCaseFee>(`${FINANCE_BASE}fees/${feeId}/`);

/** Firm-wide payment row (detail). */
export const getPaymentDetail = (paymentId: number) =>
  axiosInstance.get<API.FinancePaymentDetail>(`${FINANCE_BASE}payments/${paymentId}/`);

export type PatchInvoiceStatusBody = {
  status: 'SENT' | 'CANCELLED';
};

export const patchInvoiceStatus = (invoiceId: number, data: PatchInvoiceStatusBody) =>
  axiosInstance.patch<API.FinanceInvoiceDetail>(`${FINANCE_BASE}invoices/${invoiceId}/status/`, data);

export type SendInvoiceToClientResult = {
  email_sent: boolean;
  shared_with_client: boolean;
  sent_to: string;
  sent_to_client_at: string | null;
  invoice: API.FinanceInvoiceDetail;
};

/** POST /finance/invoices/:id/send-to-client/ — portal + email with PDF. */
export const sendInvoiceToClient = (invoiceId: number) =>
  axiosInstance.post<SendInvoiceToClientResult>(
    `${FINANCE_BASE}invoices/${invoiceId}/send-to-client/`,
  );

/** POST /cases/:id/fees/ — matches Django: optional lawyer_id = User.pk from GET /cabinets/members/. */
export type AddFeeBody = {
  fee_type: API.FinanceFeeType;
  lawyer_id?: number;
  /** Send this or `amount_expected`, not both unless equal. */
  planned_amount?: number;
  /** Same meaning as `planned_amount` on the backend. */
  amount_expected?: number;
  notes?: string;
};

export const addFee = (caseId: number, data: AddFeeBody) =>
  axiosInstance.post<API.FinanceCaseFee>(`${CASES_BASE}${caseId}/fees/`, data);

export type GenerateInvoiceBody = {
  fee_id: number;
  amount_ht: number;
  due_date: string;
  notes?: string;
};

export const generateInvoice = (caseId: number, data: GenerateInvoiceBody) =>
  axiosInstance.post<API.FinanceCaseInvoice>(`${CASES_BASE}${caseId}/invoices/`, data);

/** Request payload for POST /cases/:id/payments/ — Django expects `payment_method`, not `method`. */
export type AddPaymentBody = {
  amount: number;
  method: API.FinancePaymentMethod;
  payment_date: string;
  reference?: string;
  invoice_id?: number | null;
  notes?: string;
};

export const addPayment = (caseId: number, data: AddPaymentBody) => {
  const { method, ...rest } = data;
  return axiosInstance.post<API.FinanceCasePayment>(`${CASES_BASE}${caseId}/payments/`, {
    ...rest,
    payment_method: method,
  });
};

export const updateTaxAdvance = (caseId: number, data: { status: 'PAID' | 'UNPAID'; paid_date?: string }) =>
  axiosInstance.patch<API.FinanceTaxAdvance>(`${CASES_BASE}${caseId}/tax-advance/`, data);

/** DELETE /finance/fees/:id/ — canonical firm-scoped delete. */
export const deleteFee = (_caseId: number, feeId: number) =>
  axiosInstance.delete(`${FINANCE_BASE}fees/${feeId}/`);

/** @deprecated Prefer deleteInvoiceFinance — backend canonical: DELETE /finance/invoices/:id/ */
export const deleteInvoice = (_caseId: number, invoiceId: number) =>
  axiosInstance.delete(`${FINANCE_BASE}invoices/${invoiceId}/`);

/** DELETE /finance/payments/:id/ */
export const deletePayment = (_caseId: number, paymentId: number) =>
  axiosInstance.delete(`${FINANCE_BASE}payments/${paymentId}/`);

export type AddExpenseBody = {
  description: string;
  category?: 'TRAVEL' | 'COURT' | 'EXPERT' | 'ADMIN' | 'OTHER';
  amount: number;
  currency?: string;
  expense_date: string;
  billable?: boolean;
  reimbursable?: boolean;
  receipt_reference?: string;
};

export const getCaseExpenses = (caseId: number) =>
  axiosInstance.get<API.FinanceExpense[]>(`${CASES_BASE}${caseId}/expenses/`);

export const addExpense = (caseId: number, data: AddExpenseBody) =>
  axiosInstance.post<API.FinanceExpense>(`${CASES_BASE}${caseId}/expenses/`, data);

export const updateExpense = (expenseId: number, data: Partial<AddExpenseBody>) =>
  axiosInstance.patch<API.FinanceExpense>(`${FINANCE_BASE}expenses/${expenseId}/`, data);

export const deleteExpense = (expenseId: number) =>
  axiosInstance.delete(`${FINANCE_BASE}expenses/${expenseId}/`);

export const getReceivables = () =>
  axiosInstance.get<API.FinanceReceivables>(`${FINANCE_BASE}receivables/`);
