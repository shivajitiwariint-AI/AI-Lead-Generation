import Image from "next/image";
import { cn } from "@/lib/utils";

export function RobotMark({ className }: { className?: string }) {
  return (
    <Image
      src="/ai-agent-hero.png"
      alt=""
      aria-hidden="true"
      width={1448}
      height={1086}
      sizes="112px"
      className={cn("robot-mark", className)}
    />
  );
}
