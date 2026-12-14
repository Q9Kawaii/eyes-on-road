/** Message for any thrown value. */
export function errorText(error: unknown, fallback = 'The request could not be completed.'): string {
  return error instanceof Error && error.message ? error.message : fallback;
}
