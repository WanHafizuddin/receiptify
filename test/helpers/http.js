export function extractCookie(res) {
  const setCookie = res.headers.getSetCookie();
  if (setCookie.length === 0) return null;
  return setCookie.map((c) => c.split(';')[0]).join('; ');
}
