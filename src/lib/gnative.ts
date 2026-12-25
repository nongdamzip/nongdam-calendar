// Google's native sign-in: Android only (gnative.android.ts). The iPhone and the web sign in through the browser.
export const native = false;
export async function nativeSignIn(_scopes: string[], _web: string): Promise<{ access: string; email: string }> {
  throw new Error("native sign-in is Android only");
}
export async function nativeToken(_old: string): Promise<string> {
  throw new Error("native sign-in is Android only");
}
export async function nativeSignOut() {}
