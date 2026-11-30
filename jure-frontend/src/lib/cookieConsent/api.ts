import axios from "axios";
import { API_BASE } from "@/config/api";
import type { ConsentEnvelope, ConsentWrite } from "./logic";

const PATH = "/cookie-consent/";

type ConsentResponse = ConsentEnvelope & { csrf_token?: string };

/**
 * Separate client on purpose. The shared axios instance copies a csrftoken
 * cookie from this page into X-CSRFToken. Staging and production are another
 * site, so that cookie is a different secret and Django rejects the header.
 * This client sends only the token the API just returned.
 */
const consentClient = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
});

let csrfToken = "";

function rememberCsrf(data: ConsentResponse): ConsentEnvelope {
  if (data.csrf_token) csrfToken = data.csrf_token;
  return data;
}

export async function fetchConsent(): Promise<ConsentEnvelope> {
  const response = await consentClient.get<ConsentResponse>(PATH);
  return rememberCsrf(response.data);
}

export async function saveConsent(body: ConsentWrite): Promise<ConsentEnvelope> {
  // Login rotates the CSRF cookie. A token kept from the first page load then
  // no longer matches. Read a new one immediately before the write.
  const preview = await consentClient.get<ConsentResponse>(PATH);
  const token = preview.data.csrf_token || csrfToken;
  if (token) csrfToken = token;
  const response = await consentClient.put<ConsentResponse>(PATH, body, {
    headers: token ? { "X-CSRFToken": token } : {},
  });
  return rememberCsrf(response.data);
}
