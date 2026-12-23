import { Platform } from "react-native";

// Face ID (or the passcode) to open the app; on Android a fingerprint or the face, or the screen lock. Not on the web.
const ON = Platform.OS == "ios" || Platform.OS == "android";
/** what the lock is called on screen */
export const BIO = Platform.OS == "android" ? "생체 인증" : "Face ID";
const PHONE = Platform.OS == "android" ? "휴대폰" : "아이폰";
const L = () => require("expo-local-authentication") as typeof import("expo-local-authentication");

export const lockAvailable = () => ON;

/** true once the person is who the phone knows */
export async function unlock(why = "NongdamTime 열기") {
  if (!ON) return true;
  try {
    const r = await L().authenticateAsync({ promptMessage: why, cancelLabel: "취소" });
    return r.success;
  } catch {
    return false;
  }
}

/** before turning the lock on: the phone has Face ID (or a passcode) set up, and it is the owner */
export async function canLock(): Promise<string> {
  if (!ON) return "휴대폰 앱에서만 쓸 수 있어요.";
  try {
    if (!(await L().hasHardwareAsync()) || !(await L().isEnrolledAsync())) return `이 ${PHONE}에 ${BIO}나 화면 잠금이 설정되어 있지 않아요.`;
  } catch {
    return Platform.OS == "android" ? "생체 인증을 확인하지 못했어요." : "Face ID를 확인하지 못했어요.";
  }
  return (await unlock("잠금 켜기")) ? "" : "확인하지 못해서 켜지 않았어요.";
}
