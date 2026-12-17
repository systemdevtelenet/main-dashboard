"use client";

import { useEffect, useState } from "react";

// The parent keys each reply by its id so polling never replays the same text.
export function useTypewriter(length: number, active = true) {
  const [visibleCharacters, setVisibleCharacters] = useState(0);

  useEffect(() => {
    if (!active) return;
    const motionPreference = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    );
    let timer: number | undefined;

    // Reapply motion preferences immediately and retire the previous timer before starting another.
    function applyMotionPreference() {
      if (timer !== undefined) window.clearInterval(timer);
      if (motionPreference.matches) {
        setVisibleCharacters(length);
      } else {
        timer = window.setInterval(() => {
          setVisibleCharacters((current) => {
            const next = Math.min(current + 2, length);
            if (next === length && timer !== undefined) {
              window.clearInterval(timer);
              timer = undefined;
            }
            return next;
          });
        }, 20);
      }
    }

    applyMotionPreference();
    motionPreference.addEventListener("change", applyMotionPreference);
    return () => {
      if (timer !== undefined) window.clearInterval(timer);
      motionPreference.removeEventListener("change", applyMotionPreference);
    };
  }, [active, length]);

  return visibleCharacters;
}
