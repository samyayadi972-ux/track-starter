import { NextResponse } from "next/server";
import { clearAdminCookie } from "@/lib/admin-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  await clearAdminCookie();
  return NextResponse.redirect(new URL("/admin/login", "http://x"), {
    status: 303,
    headers: { Location: "/admin/login" },
  });
}
