/** Only a linked programme frame may read its own published cohort showcase. */
export function projectShowcaseRequest(
  event: { source: unknown; origin: string; data: any },
  frame: unknown,
  nonce: string | undefined,
  assetOrigin: string,
  registrationUrl?: string,
) {
  const slug = registrationUrl?.match(
    /^\/register\/([a-z0-9][a-z0-9-]{1,62}[a-z0-9])$/,
  )?.[1];
  const data = event.data;
  if (
    !slug ||
    !frame ||
    !nonce ||
    event.source !== frame ||
    (event.origin !== "null" && event.origin !== assetOrigin) ||
    data?.type !== "commons-page:showcase" ||
    data.nonce !== nonce ||
    typeof data.id !== "string" ||
    data.id.length > 100 ||
    (data.cohortId !== undefined &&
      (typeof data.cohortId !== "string" ||
        !/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(data.cohortId)))
  )
    return null;
  return { id: data.id, slug, cohortId: data.cohortId as string | undefined };
}
