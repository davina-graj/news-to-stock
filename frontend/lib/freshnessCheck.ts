export function needsLiveRefetch(
  articlePublishedDate: string | null,
  cacheLastUpdated: string
): boolean {
  if (!articlePublishedDate) return false;
  const article = new Date(articlePublishedDate);
  const cache = new Date(cacheLastUpdated);
  if (Number.isNaN(article.getTime()) || Number.isNaN(cache.getTime())) {
    return false;
  }
  return article.getTime() > cache.getTime();
}
