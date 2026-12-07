import { useEffect, useRef, useState, type PropsWithChildren } from "react";
import { cn } from "../utils/cn";

export function AnimateIn({
  children,
  className,
  delayMs = 0,
}: PropsWithChildren<{ className?: string; delayMs?: number }>) {
  const ref = useRef<HTMLDivElement | null>(null);
  // Start visible for SSR / initial paint so crawlers and above-the-fold users never see opacity-0 content
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry?.isIntersecting) {
          setVisible(true);
          io.disconnect();
        }
      },
      { threshold: 0.15 }
    );

    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      style={{ transitionDelay: `${delayMs}ms` }}
      className={cn(
        "transition-all duration-700 will-change-transform",
        visible
          ? "opacity-100 translate-y-0"
          : "opacity-0 translate-y-4",
        className
      )}
    >
      {children}
    </div>
  );
}
