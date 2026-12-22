import { Platform } from "react-native";

// Face ID (or the passcode) to open the app: the iPhone app only.
const ON = Platform.OS == "ios";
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
  if (!ON) return "아이폰 앱에서만 쓸 수 있어요.";
  try {
    if (!(await L().hasHardwareAsync()) || !(await L().isEnrolledAsync())) return "이 아이폰에 Face ID나 암호가 설정되어 있지 않아요.";
  } catch {
    return "Face ID를 확인하지 못했어요.";
  }
  return (await unlock("잠금 켜기")) ? "" : "확인하지 못해서 켜지 않았어요.";
}
