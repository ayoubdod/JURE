export const CLIENT_TYPES = ['INDIVIDUAL', 'COMPANY', 'NGO', 'ADMINISTRATION'] as const;

export type ClientTypeValue = (typeof CLIENT_TYPES)[number];

export function normalizeClientType(value: string | null | undefined): ClientTypeValue {
  const raw = String(value || 'INDIVIDUAL').toUpperCase();
  return (CLIENT_TYPES as readonly string[]).includes(raw) ? (raw as ClientTypeValue) : 'INDIVIDUAL';
}

/** Org-style clients store org name in last_name and contact person in first_name. */
export function isOrgClientType(value: string | null | undefined): boolean {
  const t = normalizeClientType(value);
  return t === 'COMPANY' || t === 'NGO' || t === 'ADMINISTRATION';
}

export function clientTypeLabel(
  value: string | null | undefined,
  copy: {
    typeIndividual: string;
    typeCompany: string;
    typeNgo: string;
    typeAdministration: string;
  }
): string {
  switch (normalizeClientType(value)) {
    case 'COMPANY':
      return copy.typeCompany;
    case 'NGO':
      return copy.typeNgo;
    case 'ADMINISTRATION':
      return copy.typeAdministration;
    default:
      return copy.typeIndividual;
  }
}
