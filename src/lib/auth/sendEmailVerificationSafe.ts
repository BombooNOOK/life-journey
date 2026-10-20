import { sendEmailVerification, type ActionCodeSettings, type User } from "firebase/auth";

/** Firebase 確認メールの戻り先（開いているオリジンに合わせる。固定localhost/Production専用URLは使わない） */
export function getEmailVerificationActionCodeSettings(): ActionCodeSettings | undefined {
  const base =
    typeof window !== "undefined"
      ? window.location.origin
      : process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "");
  if (!base) return undefined;
  return {
    url: `${base}/login`,
    handleCodeInApp: false,
  };
}

/**
 * メール確認リンク送信。
 * 1 helper 呼び出しにつき Firebase sendEmailVerification は最大 1 回。
 * continue-uri 系エラーでも settings なしでの自動再送はしない。
 */
export async function sendLjEmailVerification(user: User): Promise<void> {
  const actionCodeSettings = getEmailVerificationActionCodeSettings();
  if (actionCodeSettings) {
    await sendEmailVerification(user, actionCodeSettings);
    return;
  }
  await sendEmailVerification(user);
}
