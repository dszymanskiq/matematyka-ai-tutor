export function getLaravelUrl(): string {
  const url = process.env.LARAVEL_URL?.trim();
  if (!url) throw new Error("LARAVEL_URL must be set to the Laravel base URL");

  return url;
}
