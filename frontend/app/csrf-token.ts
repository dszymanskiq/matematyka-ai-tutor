export async function csrfToken(signal?: AbortSignal) {
  const csrfResponse = await fetch("/sanctum/csrf-cookie", {
    cache: "no-store",
    signal,
    headers: { Accept: "application/json" },
  });
  if (!csrfResponse.ok) throw new Error("Could not initialize the session");

  const cookiePrefix = "XSRF-TOKEN=";
  const csrfCookie = document.cookie
    .split("; ")
    .find((cookie) => cookie.startsWith(cookiePrefix));
  if (!csrfCookie) throw new Error("Missing CSRF cookie");
  return decodeURIComponent(csrfCookie.slice(cookiePrefix.length));
}
