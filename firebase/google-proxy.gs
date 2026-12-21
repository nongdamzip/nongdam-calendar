// NONGDAM Cal: keeps the web version signed in to Google.
// A Google Apps Script web app (script.google.com), deployed as: Execute as "Me", Who has access "Anyone".
// It holds the web client's secret, which a web page cannot keep, and does the two things that need it:
// turning a sign-in code into tokens, and renewing an access token from a refresh token. It keeps nothing.
// Script properties (Project Settings > Script properties): CLIENT_ID and CLIENT_SECRET of the "Web" OAuth client.
//
// It also finds lost passwords (q.act, below). An account's Firebase email is "<id>@nongdamcal.app", which
// receives nothing; the recovery email the person gives is kept here, in the script properties ("mail:<id>"),
// and nowhere a page can read. To reset, the account's email becomes the recovery email for a moment and
// Firebase sends its own reset mail (from Firebase, not from this script's owner); at the next log-in the
// email goes back to "<id>@nongdamcal.app". The script works on the accounts as its owner, who owns the
// Firebase project: see appsscript.json (the cloud-platform scope) and run authorize() once in the editor.

const PAGES = ["https://cal.nongdam.work/"]; // where the sign-in may come back to

function doPost(e) {
  let q = {};
  try { q = JSON.parse(e.postData.contents); } catch (err) { return out({ error: "bad_request" }); }
  if (q.act) {
    try { return out(account(q)); } catch (err) { return out({ error: String((err && err.message) || err) }); }
  }
  const p = PropertiesService.getScriptProperties();
  const base = { client_id: p.getProperty("CLIENT_ID"), client_secret: p.getProperty("CLIENT_SECRET") };
  let body;
  if (q.code && PAGES.indexOf(q.redirect_uri) >= 0) body = Object.assign(base, { code: q.code, redirect_uri: q.redirect_uri, grant_type: "authorization_code" });
  else if (q.refresh_token) body = Object.assign(base, { refresh_token: q.refresh_token, grant_type: "refresh_token" });
  else return out({ error: "bad_request" });
  const r = UrlFetchApp.fetch("https://oauth2.googleapis.com/token", { method: "post", payload: body, muteHttpExceptions: true });
  let j = {};
  try { j = JSON.parse(r.getContentText()); } catch (err) { j = { error: "google_" + r.getResponseCode() }; }
  // only what the page needs
  return out({ access_token: j.access_token, expires_in: j.expires_in, refresh_token: j.refresh_token, error: j.error });
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// ---- lost passwords ----
const FB_PROJECT = "nongdam-calender";
const FB_KEY = "AIzaSyDquVtSUY9Z2rGS1QTkBJ9Rz1RwJ66UMYM"; // the web API key (public: it is in the page too)
const DOMAIN = "@nongdamcal.app";
const MAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function account(q) {
  const p = PropertiesService.getScriptProperties();
  // what the signed-in person asks about their own account: who they are comes from their Firebase sign-in
  if (q.act == "mail" || q.act == "mailOf") {
    const me = whoIs(q.idToken);
    const key = "mail:" + me.id;
    if (q.act == "mail") {
      const email = String(q.email || "").trim();
      if (!email) p.deleteProperty(key);
      else if (!MAIL_RE.test(email) || email.toLowerCase().endsWith(DOMAIN)) return { error: "bad_email" };
      else p.setProperty(key, JSON.stringify({ uid: me.uid, email: email }));
    }
    const m = got(p, key);
    return { ok: true, email: m ? mask(m.email) : "" };
  }
  const id = String(q.id || "").trim().toLowerCase();
  if (!/^[a-z0-9._-]{4,20}$/.test(id)) return { error: "bad_id" };
  const m = got(p, "mail:" + id);
  if (q.act == "reset") {
    if (!m) return { error: "no_mail" };
    const cache = CacheService.getScriptCache();
    if (cache.get("reset:" + id)) return { error: "too_soon" };
    cache.put("reset:" + id, "1", 60);
    admin("accounts:update", { localId: m.uid, email: m.email, displayName: id });
    const r = UrlFetchApp.fetch("https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=" + FB_KEY, {
      method: "post", contentType: "application/json", muteHttpExceptions: true,
      payload: JSON.stringify({ requestType: "PASSWORD_RESET", email: m.email }),
    });
    if (r.getResponseCode() != 200) throw new Error("send_" + r.getResponseCode());
    return { ok: true, email: mask(m.email) };
  }
  if (q.act == "back") {
    // after a reset: the account's email goes back to the id. Asking for this changes nothing otherwise.
    if (!m) return { ok: true };
    const u = (admin("accounts:lookup", { localId: [m.uid] }).users || [])[0];
    if (u && u.email != id + DOMAIN) admin("accounts:update", { localId: m.uid, email: id + DOMAIN, displayName: id });
    return { ok: true };
  }
  return { error: "bad_request" };
}

function whoIs(idToken) {
  const r = UrlFetchApp.fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + FB_KEY, {
    method: "post", contentType: "application/json", muteHttpExceptions: true, payload: JSON.stringify({ idToken: String(idToken || "") }),
  });
  const u = r.getResponseCode() == 200 ? (JSON.parse(r.getContentText()).users || [])[0] : null;
  if (!u || !u.email || !u.email.endsWith(DOMAIN)) throw new Error("not_signed_in");
  return { uid: u.localId, id: u.email.slice(0, -DOMAIN.length) };
}

function admin(method, body) {
  const r = UrlFetchApp.fetch("https://identitytoolkit.googleapis.com/v1/projects/" + FB_PROJECT + "/" + method, {
    method: "post", contentType: "application/json", muteHttpExceptions: true, payload: JSON.stringify(body),
    headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken(), "X-Goog-User-Project": FB_PROJECT },
  });
  const j = JSON.parse(r.getContentText() || "{}");
  if (r.getResponseCode() != 200) throw new Error("admin_" + r.getResponseCode() + " " + ((j.error && j.error.message) || ""));
  return j;
}

function got(p, key) {
  try { return JSON.parse(p.getProperty(key) || "null"); } catch (err) { return null; }
}
function mask(email) {
  const at = email.indexOf("@");
  return email.slice(0, Math.min(2, at)) + "***" + email.slice(at);
}

/** run once in the editor (Run > authorize), so Google asks for the permissions the script needs */
function authorize() {
  try { admin("accounts:lookup", { localId: ["nobody"] }); Logger.log("ok: the script can work on the accounts"); }
  catch (err) { Logger.log("not yet: " + err.message); }
}
