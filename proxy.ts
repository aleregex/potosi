import { NextResponse, type NextRequest } from "next/server";
import { LANG_COOKIE, isLocale, pickLocale } from "@/lib/i18n";

/**
 * Every page exists once per language, at /es/... and /en/... Visitors see
 * addresses without the language: it is chosen here for each request.
 */
export function proxy(request: NextRequest) {
  const url = request.nextUrl.clone();
  const [, first, ...rest] = url.pathname.split("/");
  if (isLocale(first)) {
    // A link that names its language sets it.
    url.pathname = `/${rest.join("/")}`;
    const response = NextResponse.redirect(url);
    response.cookies.set(LANG_COOKIE, first, { path: "/", maxAge: 31_536_000, sameSite: "lax" });
    return response;
  }
  const lang = pickLocale(request.cookies.get(LANG_COOKIE)?.value, request.headers.get("accept-language"));
  url.pathname = `/${lang}${url.pathname === "/" ? "" : url.pathname}`;
  return NextResponse.rewrite(url);
}

export const config = {
  // Everything but Next's own files, the route handlers and files with an extension.
  matcher: ["/((?!_next/|api/|.*\\.[^/]*$).*)"],
};
