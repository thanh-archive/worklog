// github-connect: saves a person's GitHub App installation, after checking
// it's really theirs.
//
// After "Connect GitHub", GitHub sends the person back to Settings with an
// installation_id and a one-time code. The installation_id alone proves
// nothing (anyone could type someone else's), so here we:
//   1. trade the code for a short-lived token that acts as their GitHub user
//   2. ask GitHub which installations of this app that user can access
//   3. save installation_id only if it's one of them
// The GitHub user token is used for these checks only, never stored.
//
// Secrets: GITHUB_APP_ID, GITHUB_APP_CLIENT_ID, GITHUB_APP_CLIENT_SECRET.
import { GitHubError, installationRepos, userInstallations, userTokenFromCode } from "../_shared/github.ts";
import { adminClient, CORS, env, json, signedInUserId } from "../_shared/http.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);

  try {
    const admin = adminClient();
    const userId = await signedInUserId(req, admin);
    if (!userId) return json({ error: "Sign in first." }, 401);

    const body = await req.json().catch(() => ({}));
    const installationId = Number(body.installation_id);
    const code = typeof body.code === "string" ? body.code : "";
    if (!Number.isSafeInteger(installationId) || installationId <= 0 || !code) {
      return json({ error: "GitHub didn't send back what's needed. Try Connect GitHub again." }, 400);
    }

    const userToken = await userTokenFromCode(env("GITHUB_APP_CLIENT_ID"), env("GITHUB_APP_CLIENT_SECRET"), code);
    const appId = Number(env("GITHUB_APP_ID"));
    const mine = (await userInstallations(userToken)).find((i) => i.id === installationId && i.app_id === appId);
    if (!mine) return json({ error: "That GitHub installation isn't yours, so it wasn't saved." }, 403);

    const { error } = await admin.from("users").update({ github_installation_id: installationId }).eq("id", userId);
    if (error) return json({ error: "Couldn't save the connection." }, 500);

    const repos = await installationRepos(userToken, installationId);
    return json({ ok: true, account: mine.account.login, repos });
  } catch (e) {
    if (e instanceof GitHubError) return json({ error: e.message }, 400);
    console.error(e);
    return json({ error: "Couldn't connect GitHub. Try again." }, 500);
  }
});
