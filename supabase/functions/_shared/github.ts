// Talking to GitHub as the Worklog GitHub App (read-only, one repo).
//
// 1. appJwt: a 9-minute token signed with the app's private key
// 2. installationToken: trades it for a token for one installation, limited
//    to one repo and read-only file access
// 3. readFile: downloads one file's text
// GitHub docs: "Authenticating as a GitHub App installation".

const API = "https://api.github.com";
const HEADERS = {
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": "worklog-sync",
};

export class GitHubError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

// ------------------------------------------------------------------ app JWT

export async function appJwt(appId: string, privateKeyPem: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const payload = { iat: now - 60, exp: now + 9 * 60, iss: appId };
  const data = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    toPkcs8(privateKeyPem),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(data));
  return `${data}.${b64url(new Uint8Array(sig))}`;
}

function b64url(input: string | Uint8Array): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// GitHub gives keys as "BEGIN RSA PRIVATE KEY" (PKCS#1); Web Crypto only
// reads PKCS#8. Wrap PKCS#1 in the PKCS#8 envelope; pass PKCS#8 through.
// Secrets pasted with literal "\n" are handled too.
export function toPkcs8(pem: string): Uint8Array<ArrayBuffer> {
  const text = pem.replace(/\\n/g, "\n");
  const isPkcs1 = text.includes("BEGIN RSA PRIVATE KEY");
  const body = text.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  if (!isPkcs1) return der;
  const rsaAlgorithm = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
  const version = [0x02, 0x01, 0x00];
  const octet = [0x04, ...derLength(der.length), ...der];
  const inner = [...version, ...rsaAlgorithm, ...octet];
  return new Uint8Array([0x30, ...derLength(inner.length), ...inner]);
}

function derLength(n: number): number[] {
  if (n < 0x80) return [n];
  const bytes: number[] = [];
  for (let v = n; v > 0; v >>= 8) bytes.unshift(v & 0xff);
  return [0x80 | bytes.length, ...bytes];
}

// ------------------------------------------------------------ installation

// A token for one installation that can only read files in `repo`
// ("owner/name"). GitHub refuses if the installation can't see that repo.
export async function installationToken(jwt: string, installationId: number, repo: string): Promise<string> {
  const name = repo.split("/")[1];
  const res = await fetch(`${API}/app/installations/${installationId}/access_tokens`, {
    method: "POST",
    headers: { ...HEADERS, Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
    body: JSON.stringify({ repositories: [name], permissions: { contents: "read" } }),
  });
  if (!res.ok) {
    const why = res.status === 404 ? "the GitHub App is no longer installed"
      : res.status === 422 ? `the GitHub App can't see ${repo}`
      : `GitHub said ${res.status}`;
    throw new GitHubError(`Couldn't get access to GitHub: ${why}.`, res.status);
  }
  return (await res.json()).token as string;
}

// The text of one file. Each part of the path is encoded, so spaces and
// accents in file names work.
export async function readFile(token: string, repo: string, path: string): Promise<string> {
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  const res = await fetch(`${API}/repos/${repo}/contents/${encoded}`, {
    headers: { ...HEADERS, Accept: "application/vnd.github.raw+json", Authorization: `Bearer ${token}` },
  });
  if (res.status === 404) throw new GitHubError(`${path} wasn't found in ${repo}.`, 404);
  if (!res.ok) throw new GitHubError(`Couldn't read ${path}: GitHub said ${res.status}.`, res.status);
  return await res.text();
}

// ------------------------------------------------------- user (connect flow)

// Trades the one-time code GitHub sends back after install for a short-lived
// token that acts as the GitHub user (used only to check what they own).
export async function userTokenFromCode(clientId: string, clientSecret: string, code: string): Promise<string> {
  const res = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json", "User-Agent": HEADERS["User-Agent"] },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) {
    throw new GitHubError("GitHub didn't accept the sign-in code. Try Connect GitHub again.", 401);
  }
  return json.access_token as string;
}

// The installations of this app that the GitHub user can access.
export async function userInstallations(userToken: string): Promise<{ id: number; app_id: number; account: { login: string } }[]> {
  const res = await fetch(`${API}/user/installations?per_page=100`, {
    headers: { ...HEADERS, Authorization: `Bearer ${userToken}` },
  });
  if (!res.ok) throw new GitHubError(`Couldn't list your GitHub installations: GitHub said ${res.status}.`, res.status);
  return (await res.json()).installations ?? [];
}

// Repos ("owner/name") one installation can see, as that user.
export async function installationRepos(userToken: string, installationId: number): Promise<string[]> {
  const res = await fetch(`${API}/user/installations/${installationId}/repositories?per_page=100`, {
    headers: { ...HEADERS, Authorization: `Bearer ${userToken}` },
  });
  if (!res.ok) return [];
  return ((await res.json()).repositories ?? []).map((r: { full_name: string }) => r.full_name);
}
