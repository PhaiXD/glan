import { NextResponse } from "next/server";
import { z } from "zod";
import { checkPasscode, createSessionToken, SESSION_COOKIE } from "@/lib/auth";

const loginSchema = z.object({
  passcode: z.string().min(1).max(200),
});

export async function POST(req: Request) {
  try {
    const body = loginSchema.safeParse(await req.json());
    if (!body.success) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    const ok = await checkPasscode(body.data.passcode);
    if (!ok) {
      return NextResponse.json({ error: "Wrong passcode" }, { status: 401 });
    }
    const { token, expires } = await createSessionToken();
    const res = NextResponse.json({ ok: true });
    res.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      expires,
    });
    return res;
  } catch (err) {
    console.error("Login error:", err);
    return NextResponse.json({ error: "Server auth configuration error" }, { status: 500 });
  }
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}
