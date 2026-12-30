"use client";

import type { CSSProperties } from "react";
import { useCopy } from "@/app/copy";
import styles from "./hero-picture.module.css";

/** How a layer moves. `still` does not. */
type Motion = "still" | "cloud" | "ribbon" | "mist" | "coin" | "wheel" | "water" | "glint" | "stroke" | "glow";

/** A drawing of the picture: where it sits, in hundredths of the picture, what is over what, and how it moves. */
type Layer = { file: string; x: number; y: number; w: number; h: number; z: number; motion: Motion; delay?: number; back?: boolean };

/**
 * The picture is not one image: each drawing is a file of its own, placed here,
 * so that the clouds, the coin, the wheel and the lights move by themselves.
 * The picture is 4 wide by 3 tall.
 */
const LAYERS: readonly Layer[] = [
  { file: "cloud-left", x: 7.2, y: 39.6, w: 25.6, h: 14, z: 10, motion: "cloud" },
  { file: "cloud-right", x: 61.8, y: 34, w: 27.1, h: 10.2, z: 11, motion: "cloud", delay: -8, back: true },
  { file: "ribbon-rear", x: 32.8, y: 22.7, w: 39, h: 18, z: 20, motion: "ribbon", delay: -2 },
  { file: "cerro-rico", x: 0, y: 27.5, w: 100, h: 69.4, z: 30, motion: "still" },
  { file: "ribbon-front", x: 4, y: 41.1, w: 79, h: 48.9, z: 40, motion: "ribbon" },
  { file: "mist", x: 15.9, y: 52.5, w: 22.4, h: 6.9, z: 45, motion: "mist" },
  { file: "villa-imperial", x: 6.2, y: 58.5, w: 89.3, h: 39.6, z: 50, motion: "still" },
  { file: "amber-glow", x: 24.6, y: 85.7, w: 7, h: 9.3, z: 52, motion: "glow" },
  { file: "amber-glow", x: 40.8, y: 86.4, w: 2.8, h: 3.7, z: 52, motion: "glow", delay: -1.4 },
  { file: "amber-glow", x: 49.9, y: 86.1, w: 2.8, h: 3.7, z: 52, motion: "glow", delay: -2.9 },
  { file: "amber-glow", x: 80.1, y: 88.4, w: 2.8, h: 3.7, z: 52, motion: "glow", delay: -0.7 },
  { file: "waterwheel", x: 14.4, y: 86, w: 9.1, h: 12, z: 55, motion: "wheel" },
  { file: "water", x: 16.8, y: 86.4, w: 11.8, h: 11.2, z: 56, motion: "water" },
  { file: "blank-silver-coin", x: 68.5, y: 5, w: 19.3, h: 25.3, z: 60, motion: "coin" },
  { file: "motion-upper", x: 57.32, y: 14.27, w: 11.05, h: 8.01, z: 65, motion: "stroke" },
  { file: "motion-left", x: 28.18, y: 32.23, w: 4.49, h: 9.21, z: 65, motion: "stroke", delay: -2.6 },
  { file: "motion-lower", x: 4.83, y: 58.01, w: 7.94, h: 10.13, z: 65, motion: "stroke", delay: -5.2 },
  { file: "silver-glint", x: 83.9, y: 6.5, w: 5.5, h: 7.2, z: 70, motion: "glint" },
  { file: "silver-glint", x: 19.7, y: 65, w: 3.8, h: 5, z: 70, motion: "glint", delay: -2.3 },
];

const src = (file: string) => `/hero/${file}.webp`;

/**
 * The hill of Potosí, its town and a coin of its silver, at the top of the
 * first screen. It says nothing that the words do not: a reader of the screen
 * is told once what it shows.
 */
export function HeroPicture({ className = "" }: { className?: string }) {
  const { copy } = useCopy();
  return (
    <div role="img" aria-label={copy.enter.picture} data-testid="hero-picture" className={`${styles.stage} ${className}`}>
      {LAYERS.map(({ file, x, y, w, h, z, motion, delay, back }, index) => {
        const place: CSSProperties = { left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%`, zIndex: z };
        if (delay !== undefined) place.animationDelay = `${delay}s`;
        if (back) place.animationDirection = "alternate-reverse";
        return (
          <div key={index} className={`${styles.layer} ${styles[motion]}`} style={place}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a drawing with a transparent ground, already at the size it is shown */}
            <img src={src(file)} alt="" draggable={false} decoding="async" className={styles.drawing} />
            {file === "blank-silver-coin" ? (
              // eslint-disable-next-line @next/next/no-img-element -- the same
              <img src={src("potosi-mark")} alt="" draggable={false} decoding="async" className={styles.mark} />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
