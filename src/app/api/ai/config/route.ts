import { NextResponse } from "next/server";
import { verifyUser } from "@/server/auth";
import { rateLimit } from "@/server/ratelimit";
import { siteAiConfig, siteAiLimits } from "@/server/ai";

export const runtime = "nodejs";

/** Public (authenticated) information about the website-provided free generation mode. Never returns the key. */
export async function GET(req: Request) {
  const user = await verifyUser(req);
  if (!user) return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  if (!rateLimit(`aiconfig:${user.uid}`, 60, 60_000)) {
    return NextResponse.json({ error: "Trop de requêtes." }, { status: 429 });
  }

  const site = siteAiConfig();
  if (!site) {
    return NextResponse.json({ site: { available: false } });
  }
  const limits = siteAiLimits();
  return NextResponse.json({
    site: {
      available: true,
      model: site.model,
      label: site.model === "glm-4.7-flash" ? "GLM-4.7 Flash" : site.model,
      hourlyLimit: limits.userHourly,
      dailyLimit: limits.userDaily,
      sharedDailyLimit: limits.globalDaily,
    },
  });
}
