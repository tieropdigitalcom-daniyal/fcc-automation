/** Decode API envelopes without exposing proxy HTML or treating an empty response as success. */
export async function readApiResponse(response: Response, endpoint: string): Promise<Record<string, any>> {
  const context = `${endpoint} request (HTTP ${response.status})`;
  let body: string;
  try { body = await response.text(); }
  catch { throw new Error(`The ${context} was interrupted. Check the server runtime logs and retry.`); }
  if (!body.trim())
    throw new Error(`The server returned an empty response to the ${context}. Check the Hostinger runtime logs for this request. No success has been confirmed.`);
  let value: unknown;
  try { value = JSON.parse(body); }
  catch { throw new Error(`The server returned an incomplete or non-JSON response to the ${context}. Check the Hostinger runtime logs. No success has been confirmed.`); }
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error(`The server returned an invalid response to the ${context}. Reload after checking the deployment.`);
  return value as Record<string, any>;
}
