const BASE_URL = 'https://api.clockify.me/api/v1';

function apiKey(): string {
  const key = process.env.CLOCKIFY_API_KEY;
  if (!key) {
    throw new Error(
      'CLOCKIFY_API_KEY is not set. Add it to the env block of the MCP server config.',
    );
  }
  return key;
}

export async function clockifyRequest(
  path: string,
  options: { method?: string; body?: unknown; query?: Record<string, string | undefined> } = {},
): Promise<unknown> {
  const url = new URL(`${BASE_URL}${path}`);
  for (const [name, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined && value !== '') {
      url.searchParams.set(name, value);
    }
  }

  const response = await fetch(url, {
    method: options.method ?? 'GET',
    headers: {
      'X-Api-Key': apiKey(),
      'Content-Type': 'application/json',
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Clockify API ${response.status} for ${options.method ?? 'GET'} ${path}: ${text}`);
  }

  if (!text) {
    return { ok: true };
  }

  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}
