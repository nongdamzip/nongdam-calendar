// Google's native sign-in on Android (Google Play services): Google no longer lets a new Android client
// come back to the app from the browser, so the account is picked in Google's own sheet. Play services
// keeps the sign-in and hands out a fresh access token whenever one is asked for: no refresh token here.
import { GoogleSignin } from "@react-native-google-signin/google-signin";

export const native = true;
const ask = (scopes: string[], web: string) =>
  GoogleSignin.configure({ webClientId: web || undefined, scopes: scopes.filter((s) => s.startsWith("https://")) });
/** the account sheet, for the permissions asked (already signed in: only what is new is asked) */
export async function nativeSignIn(scopes: string[], web: string) {
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  ask(scopes, web);
  let r: any = GoogleSignin.hasPreviousSignIn() ? await GoogleSignin.signInSilently() : null;
  if (r?.type == "success") {
    const want = scopes.filter((s) => s.startsWith("https://") && !r.data.scopes?.includes(s));
    if (want.length) r = await GoogleSignin.addScopes({ scopes: want });
  } else r = await GoogleSignin.signIn();
  if (!r || r.type != "success") throw new Error("cancelled");
  const t = await GoogleSignin.getTokens();
  return { access: t.accessToken, email: r.data.user.email as string };
}
/** a fresh access token for the account signed in here (the old one dropped first, so it is not handed back) */
export async function nativeToken(old: string) {
  if (old) await GoogleSignin.clearCachedAccessToken(old).catch(() => {});
  const r: any = await GoogleSignin.signInSilently();
  if (r?.type != "success") throw Object.assign(new Error("gone"), { gone: true });
  return (await GoogleSignin.getTokens()).accessToken;
}
export async function nativeSignOut() {
  await GoogleSignin.revokeAccess().catch(() => {});
  await GoogleSignin.signOut().catch(() => {});
}
