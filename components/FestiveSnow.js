import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import Confetti from "react-confetti";
import useWindowSize from "react-use/lib/useWindowSize";

const SNOW_COLORS = ["#1a73e8", "#2563eb", "#4285f4", "#60a5fa"];

export function isFestiveSeason(date = new Date()) {
  const month = date.getMonth(); // 0-indexed: 11 = Dec, 0 = Jan
  const day = date.getDate();
  return (month === 11 && day >= 20) || (month === 0 && day <= 5);
}

function drawSnowflake(ctx) {
  const r = 6;
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle;
  ctx.lineWidth = 1.2;
  ctx.lineCap = "round";

  for (let i = 0; i < 6; i += 1) {
    ctx.rotate(Math.PI / 3);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -r);
    // Small crystal branches near each tip
    ctx.moveTo(0, -r * 0.58);
    ctx.lineTo(-r * 0.28, -r * 0.8);
    ctx.moveTo(0, -r * 0.58);
    ctx.lineTo(r * 0.28, -r * 0.8);
    ctx.stroke();
  }

  ctx.restore();
}

export default function FestiveSnow() {
  const router = useRouter();
  const { width, height } = useWindowSize();
  const [active, setActive] = useState(false);

  useEffect(() => {
    if (!isFestiveSeason()) return;
    if (router.pathname.startsWith("/admin")) return;

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) return;

    setActive(true);
  }, [router.pathname]);

  if (!active || !width || !height || router.pathname.startsWith("/admin")) {
    return null;
  }

  return (
    <Confetti
      width={width}
      height={height}
      numberOfPieces={40}
      gravity={0.035}
      wind={0.004}
      opacity={0.75}
      colors={SNOW_COLORS}
      drawShape={drawSnowflake}
      recycle
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        pointerEvents: "none",
        zIndex: 40,
      }}
    />
  );
}
