import { cookies } from "next/headers";

const COOKIE_NAME = "track_admin";

export function adminPassword(): string {
  const p = process.env.ADMIN_PASSWORD;
  if (!p) throw new Error("ADMIN_PASSWORD not set");
  return p;
}

export async function isAdmin(): Promise<boolean> {
  const c = await cookies();
  return c.get(COOKIE_NAME)?.value === adminPassword();
}

export async function setAdminCookie() {
  const c = await cookies();
  c.set(COOKIE_NAME, adminPassword(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7, // 7 jours
  });
}

export async function clearAdminCookie() {
  const c = await cookies();
  c.delete(COOKIE_NAME);
}
