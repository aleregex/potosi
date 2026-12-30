import { NextResponse, type NextRequest } from "next/server";
import { LANG_COOKIE, isLocale, pickLocale } from "@/lib/i18n";

/**
 * Every page exists once per language, at /es/..., /en/... and /pt/... Visitors see
 * addresses without the language: it is chosen here for each request.
 *
 * An address that names its language sets it. A browser that already has a
 * language is sent to the address without it. A request with no cookie gets the
 * page at once, in the language it names: a program that follows a link and
 * keeps no cookies would lose it in a redirect.
 */
export function proxy(request: NextRequest) {
  const url = request.nextUrl.clone();
  const [, first, ...rest] = url.pathname.split("/");
  if (isLocale(first)) {
    const chosen = isLocale(request.cookies.get(LANG_COOKIE)?.value);
    url.pathname = `/${rest.join("/")}`;
    const response = chosen ? NextResponse.redirect(url) : NextResponse.next();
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
