const CREDENTIALED_GOOGLE_IMAGE_HOST_RE =
  /^(?:[a-z0-9-]+\.)+(?:googleusercontent\.com|ggpht\.com)$/i;

const PUBLIC_GOOGLE_THUMBNAIL_HOST_RE = /^encrypted-tbn\d*\.gstatic\.com$/i;

/**
 * Returns true only for HTTPS URLs hosted on Google image domains declared in PRIVACY.md
 * (*.googleusercontent.com, *.ggpht.com, encrypted-tbn*.gstatic.com), rejecting unresolved
 * image_agent_tag placeholders and arbitrary third-party domains.
 */
export function isAllowedGoogleImageUrl(rawUrl: string): boolean {
  if (!rawUrl) return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (/image_agent_tag_/i.test(parsed.pathname)) return false;

  const host = parsed.hostname;
  return CREDENTIALED_GOOGLE_IMAGE_HOST_RE.test(host) || PUBLIC_GOOGLE_THUMBNAIL_HOST_RE.test(host);
}

/**
 * Returns true only for Google image hosts declared in manifest host_permissions
 * (*.googleusercontent.com, *.ggpht.com) that require Google session cookies on export.
 */
export function isCredentialedGoogleImageUrl(rawUrl: string): boolean {
  if (!rawUrl) return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (/image_agent_tag_/i.test(parsed.pathname)) return false;

  return CREDENTIALED_GOOGLE_IMAGE_HOST_RE.test(parsed.hostname);
}
