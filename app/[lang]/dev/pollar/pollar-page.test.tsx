import { render, screen } from "@testing-library/react";
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER } from "next/constants";
import { describe, expect, it } from "vitest";
import nextConfig from "@/next.config";
import { PollarPage } from "./pollar-page";

describe("the Pollar check", () => {
  it("says that the key is missing", () => {
    render(<PollarPage apiKey="" />);
    expect(screen.getByTestId("pollar-key-missing").textContent).toContain("NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY");
  });

  it("takes no key but a testnet publishable one", () => {
    render(<PollarPage apiKey="pub_mainnet_x" />);
    expect(screen.getByTestId("pollar-key-wrong")).toBeTruthy();
  });

  it("is a page only for the development server", () => {
    expect(nextConfig(PHASE_DEVELOPMENT_SERVER).pageExtensions).toContain("dev.tsx");
    for (const phase of [PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER]) {
      expect(nextConfig(phase).pageExtensions).toEqual(["tsx", "ts", "jsx", "js"]);
    }
  });
});
