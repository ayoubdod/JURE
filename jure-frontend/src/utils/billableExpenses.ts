/** Billable expenses not already sitting on a non-cancelled invoice. */

export function invoicedExpenseIds(invoices: API.FinanceCaseInvoice[]): Set<number> {
  const ids = new Set<number>();
  for (const inv of invoices) {
    if (inv.status === 'CANCELLED') continue;
    for (const item of inv.items ?? []) {
      if (item.expense == null) continue;
      const id = Number(item.expense);
      if (Number.isFinite(id)) ids.add(id);
    }
  }
  return ids;
}

export function uninvoicedBillableExpenses(
  expenses: API.FinanceExpense[],
  invoices: API.FinanceCaseInvoice[],
): API.FinanceExpense[] {
  const used = invoicedExpenseIds(invoices);
  return expenses.filter((e) => e.billable && e.amount > 0 && !used.has(e.id));
}
