export function isSecureAuthUrl(appUrl: string | undefined): boolean {
  const url = appUrl?.trim() ?? "";
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(?:\/|$)/i.test(url)) {
    return false;
  }
  return true;
}
