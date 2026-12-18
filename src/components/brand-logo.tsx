import Image from "next/image";
import logo from "@/logo/Mövenpick_Logo.svg";
import logoWhite from "@/logo/Mövenpick_Logo_white.svg";

/**
 * Mövenpick logo. The default artwork is burgundy; on dark surfaces the white-wordmark variant
 * (gold bird, transparent background) is used so no light chip is needed.
 */
export function BrandLogo({ onDark = false, className = "", widthClass = "w-[138px]" }: { onDark?: boolean; className?: string; widthClass?: string }) {
  return (
    <span className={className}>
      <Image src={onDark ? logoWhite : logo} alt="Mövenpick Hotel" width={140} height={46} priority className={`h-auto max-w-full ${widthClass}`} />
    </span>
  );
}
