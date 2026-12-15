async function csrfToken() {
  const csrfResponse = await fetch("/sanctum/csrf-cookie", {
    cache: "no-store",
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

export async function sendWithCsrf(
  path: string,
  method: "POST" | "PATCH" | "DELETE",
  body?: object,
) {
  const payload = JSON.stringify(body);
  const csrf = await csrfToken();

  return fetch(path, {
    method,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "X-XSRF-TOKEN": csrf,
    },
    body: payload,
  });
}
