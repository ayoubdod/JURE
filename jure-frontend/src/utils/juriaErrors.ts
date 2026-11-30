import type { AxiosError } from 'axios';
import type { JuriaApiErrorBody } from '@/services/juria/types';
import { detectInitialLanguage, tFor } from '@/i18n';
import { localizeApiMessage } from '@/i18n/errors';

function juriaErrorCopy() {
  return tFor(detectInitialLanguage()).juria.errors;
}

export function juriaMissingIdError(): Error {
  return new Error(juriaErrorCopy().missingId);
}

export function juriaInvalidIdError(): Error {
  return new Error(juriaErrorCopy().invalidId);
}

export function getJuriaErrorMessage(err: unknown): string {
  const ax = err as AxiosError<JuriaApiErrorBody>;
  const status = ax.response?.status;
  const data = ax.response?.data;
  const copy = juriaErrorCopy();

  if (status === 503) {
    return typeof data?.detail === 'string' ? localizeApiMessage(data.detail, data.detail) : copy.unavailable;
  }
  if (status === 500) {
    return copy.server;
  }
  if (status === 401 || status === 402 || status === 429 || status === 502) {
    if (typeof data?.detail === 'string') {
      return localizeApiMessage(data.detail, data.detail);
    }
    if (typeof data?.error === 'string') {
      return localizeApiMessage(data.error, copy.apiUnavailable);
    }
    return copy.apiUnavailable;
  }
  if (status === 504) {
    return typeof data?.error === 'string'
      ? localizeApiMessage(data.error, copy.timeout)
      : copy.timeout;
  }
  if (status === 400) {
    if (typeof data?.detail === 'string') return localizeApiMessage(data.detail, data.detail);
    if (typeof data?.error === 'string') return localizeApiMessage(data.error, data.error);
    return copy.invalidRequest;
  }
  if (ax.message === 'canceled' || ax.code === 'ERR_CANCELED') {
    return '';
  }
  return tFor(detectInitialLanguage()).errors.generic;
}

export function isJuriaDisabledError(err: unknown): boolean {
  const ax = err as AxiosError;
  return ax.response?.status === 503;
}
