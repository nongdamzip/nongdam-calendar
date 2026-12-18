// NONGDAM Cal: keeps the web version signed in to Google.
// A Google Apps Script web app (script.google.com), deployed as: Execute as "Me", Who has access "Anyone".
// It holds the web client's secret, which a web page cannot keep, and does the two things that need it:
// turning a sign-in code into tokens, and renewing an access token from a refresh token. It keeps nothing.
// Script properties (Project Settings > Script properties): CLIENT_ID and CLIENT_SECRET of the "Web" OAuth client.

const PAGES = ["https://cal.nongdam.work/"]; // where the sign-in may come back to

function doPost(e) {
  let q = {};
  try { q = JSON.parse(e.postData.contents); } catch (err) { return out({ error: "bad_request" }); }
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
