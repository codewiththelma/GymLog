/*******************************************************
 *  SIGNING IN
 *  Claude never sees your password, and neither does this service:
 *  the sign-in page sends it straight from your browser to Firebase.
 *  Nothing is stored. The tokens Claude holds are your Firebase session,
 *  encrypted with TOKEN_KEY, so only this service can use them.
 *******************************************************/
const API_KEY = "AIzaSyAgKoN-aP4hk4AzeTOkKnGy-QwBMVO5RDw"; // public, same as in the app
const CALLBACKS = ["https://claude.ai/api/mcp/auth_callback", "https://claude.com/api/mcp/auth_callback"];
const HOUR = 3600;

const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const now = () => Math.floor(Date.now() / 1000);
export const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });

let keyPromise = null, keyFor = null;
function getKey(env) {
  if (!env.TOKEN_KEY || env.TOKEN_KEY.length < 32) throw new Error("TOKEN_KEY is missing or too short");
  if (keyFor !== env.TOKEN_KEY) {
    keyFor = env.TOKEN_KEY;
    keyPromise = crypto.subtle.digest("SHA-256", new TextEncoder().encode(env.TOKEN_KEY))
      .then((h) => crypto.subtle.importKey("raw", h, "AES-GCM", false, ["encrypt", "decrypt"]));
  }
  return keyPromise;
}
export async function seal(env, kind, data, seconds) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const text = new TextEncoder().encode(JSON.stringify({ ...data, exp: seconds ? now() + seconds : null }));
  const out = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(kind) }, await getKey(env), text);
  return `${b64(iv)}.${b64(out)}`;
}
/* null if it was changed, made for something else, or has run out */
export async function unseal(env, kind, token) {
  const key = await getKey(env);
  try {
    const [iv, body] = String(token).split(".").map(unb64);
    const out = await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(kind) }, key, body);
    const data = JSON.parse(new TextDecoder().decode(out));
    return data.exp && data.exp < now() ? null : data;
  } catch { return null; }
}

/* A Firebase session → a short-lived ID token, which is what your database rules check */
const sessions = new Map();
export async function firebaseSession(refreshToken) {
  const saved = sessions.get(refreshToken);
  if (saved && saved.until > now() + 60) return saved;
  const res = await fetch(`https://securetoken.googleapis.com/v1/token?key=${API_KEY}`, {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken }),
  });
  if (!res.ok) {
    if (res.status >= 500 || res.status === 429) throw new Error("Firebase isn't answering right now. Try again in a minute.");
    return null; // password changed, account deleted, or not a real token
  }
  const t = await res.json();
  const s = { uid: t.user_id, idToken: t.id_token, until: now() + Number(t.expires_in) };
  if (sessions.size > 50) sessions.clear();
  sessions.set(refreshToken, s);
  return s;
}

/*************** the OAuth steps Claude follows ***************/
export const protectedResource = (origin) => json({ resource: `${origin}/mcp`, authorization_servers: [origin], bearer_methods_supported: ["header"] });
export const serverMetadata = (origin) => json({
  issuer: origin, authorization_endpoint: `${origin}/authorize`, token_endpoint: `${origin}/token`, registration_endpoint: `${origin}/register`,
  response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"],
  token_endpoint_auth_methods_supported: ["none"], code_challenge_methods_supported: ["S256"], scopes_supported: ["gymlog", "offline_access"],
});

export async function register(req, env) {
  const body = await req.json().catch(() => ({}));
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
  if (!uris.length || !uris.every((u) => CALLBACKS.includes(u))) return json({ error: "invalid_redirect_uri", error_description: "Only Claude can connect here." }, 400);
  return json({
    client_id: await seal(env, "client", { uris }), client_id_issued_at: now(), client_name: "Claude", redirect_uris: uris,
    grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none",
  }, 201);
}

async function checkRequest(p, env) {
  const client = await unseal(env, "client", p.client_id);
  if (!client || !client.uris.includes(p.redirect_uri)) return "This sign-in link isn't from Claude. Go back to Claude and connect again.";
  if (p.response_type !== "code" || p.code_challenge_method !== "S256" || !/^[\w-]{43}$/.test(p.code_challenge || "")) return "Something's missing from this sign-in link. Go back to Claude and connect again.";
  return null;
}

export async function authorizePage(url, env) {
  const p = Object.fromEntries(url.searchParams);
  const problem = await checkRequest(p, env);
  const nonce = b64(crypto.getRandomValues(new Uint8Array(16)));
  const request = JSON.stringify(p).replace(/</g, "\\u003c");
  const form = `<p>Log in to let Claude use your GymLog.</p>
    <form><label>Email<input name="email" type="email" autocomplete="username" required></label>
    <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
    <p class="err" role="alert"></p><button>Connect Claude</button></form>
    <h2>Claude can</h2><ul><li>Read your workouts, food, weight and plans</li><li>Add and correct them for you</li></ul>
    <h2>Claude can't</h2><ul><li>See your password</li><li>Delete anything, or open anyone else's account</li></ul>
    <script nonce="${nonce}">
      const request = ${request}, f = document.querySelector("form"), err = document.querySelector(".err"), b = f.querySelector("button");
      f.onsubmit = async (e) => {
        e.preventDefault(); err.textContent = ""; b.disabled = true; b.textContent = "Connecting…";
        try {
          const r = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}", { method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ email: f.email.value.trim(), password: f.password.value, returnSecureToken: true }) });
          const s = await r.json();
          if (!r.ok) throw new Error(/TOO_MANY/.test(s.error?.message) ? "Too many tries. Wait a few minutes." : "Wrong email or password.");
          const a = await fetch("/authorize", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ request, session: s.refreshToken }) });
          const out = await a.json();
          if (!a.ok) throw new Error(out.error);
          location.href = out.redirect;
        } catch (x) { err.textContent = x.message === "Failed to fetch" ? "No connection. Try again." : x.message; b.disabled = false; b.textContent = "Connect Claude"; }
      };
    </script>`;
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Connect Claude to GymLog</title><style>
    body{margin:0;background:#0e0f12;color:#f5f5f3;font:16px/1.5 system-ui,sans-serif}main{max-width:380px;margin:0 auto;padding:40px 22px}h1{font-size:28px;line-height:1.15;margin:0 0 8px}h2{font-size:16px;margin:24px 0 4px}
    p,li{color:#b4b7be}ul{margin:0;padding-left:20px}label{display:block;margin:14px 0}input{display:block;width:100%;box-sizing:border-box;margin-top:5px;padding:13px;border-radius:14px;border:1px solid #4a4d56;background:#1b1d22;color:inherit;font:inherit}
    button{width:100%;padding:15px;border:0;border-radius:15px;background:#f9951c;color:#17110a;font:600 17px system-ui,sans-serif;cursor:pointer}button:disabled{opacity:.6}.err{color:#ff8a80;margin:0 0 10px;min-height:0}:focus-visible{outline:2px solid #f9951c;outline-offset:2px}
    </style></head><body><main><h1>Connect Claude to GymLog</h1>${problem ? `<p class="err">${problem}</p>` : form}</main></body></html>`, {
    status: problem ? 400 : 200,
    headers: {
      "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff",
      "content-security-policy": `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src 'self' https://identitytoolkit.googleapis.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    },
  });
}

export async function authorizeFinish(req, env, url) {
  // JSON from this page only, so another website can't connect you without you knowing
  if (!(req.headers.get("content-type") || "").startsWith("application/json") || (req.headers.get("origin") || url.origin) !== url.origin) return json({ error: "Not allowed" }, 403);
  const { request, session } = await req.json().catch(() => ({}));
  const problem = await checkRequest(request || {}, env);
  if (problem) return json({ error: problem }, 400);
  const s = await firebaseSession(String(session || ""));
  if (!s) return json({ error: "That login didn't work. Try again." }, 401);
  const code = await seal(env, "code", { rt: session, uid: s.uid, cc: request.code_challenge, ru: request.redirect_uri, ci: request.client_id }, 120);
  const to = new URL(request.redirect_uri);
  to.searchParams.set("code", code);
  if (request.state) to.searchParams.set("state", request.state);
  return json({ redirect: to.href });
}

export async function token(req, env) {
  const p = Object.fromEntries(new URLSearchParams(await req.text()));
  const bad = (error) => json({ error }, 400);
  let who;
  if (p.grant_type === "authorization_code") {
    const c = await unseal(env, "code", p.code);
    if (!c || c.ru !== p.redirect_uri || c.ci !== p.client_id || !p.code_verifier) return bad("invalid_grant");
    const hash = b64(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(p.code_verifier)));
    if (hash !== c.cc) return bad("invalid_grant");
    who = c;
  } else if (p.grant_type === "refresh_token") {
    who = await unseal(env, "refresh", p.refresh_token);
    if (!who || (p.client_id && who.ci !== p.client_id) || !(await firebaseSession(who.rt))) return bad("invalid_grant");
  } else return bad("unsupported_grant_type");
  const keep = { rt: who.rt, uid: who.uid, ci: who.ci };
  return json({ access_token: await seal(env, "access", keep, HOUR), token_type: "Bearer", expires_in: HOUR, refresh_token: await seal(env, "refresh", keep), scope: "gymlog offline_access" });
}

/* Who is calling? null means Claude has to sign in again */
export async function whoIs(req, env) {
  const t = /^Bearer (.+)$/i.exec(req.headers.get("authorization") || "")?.[1];
  const a = t && await unseal(env, "access", t);
  return a ? firebaseSession(a.rt) : null;
}
