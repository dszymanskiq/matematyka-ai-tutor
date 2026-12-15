function readCsrfCookie() {
  const prefix = "XSRF-TOKEN=";
  const cookie = document.cookie
    .split("; ")
    .find((value) => value.startsWith(prefix));
  return cookie ? decodeURIComponent(cookie.slice(prefix.length)) : undefined;
}

async function refreshCsrfToken() {
  const csrfResponse = await fetch("/sanctum/csrf-cookie", {
    cache: "no-store",
    headers: { Accept: "application/json" },
  });
  if (!csrfResponse.ok) throw new Error("Could not initialize the session");

  const token = readCsrfCookie();
  if (!token) throw new Error("Missing CSRF cookie");
  return token;
}

export async function sendWithCsrf(
  path: string,
  method: "POST" | "PATCH" | "DELETE",
  body?: object | string,
) {
  const payload = typeof body === "string" ? body : JSON.stringify(body);

  function send(csrf: string) {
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

  const response = await send(readCsrfCookie() ?? (await refreshCsrfToken()));
  return response.status === 419 ? send(await refreshCsrfToken()) : response;
}
