import sealImg from "@/assets/seal-small.svg";

interface BrandLogoProps {
  size?: "sm" | "md";
  className?: string;
}

/** GenuineCRO lockup: red wax seal + "GenuineCRO" set in Newsreader. Matches genuinecro.com. */
const BrandLogo = ({ size = "md", className = "" }: BrandLogoProps) => {
  const px = size === "sm" ? 28 : 34;
  return (
    <span className={`inline-flex items-center gap-2 text-foreground ${className}`}>
      <img src={sealImg} alt="" width={px} height={px} className="flex-none -my-1" />
      <span className={`brand-wordmark ${size === "sm" ? "text-lg" : "text-xl"}`}>GenuineCRO</span>
    </span>
  );
};

export default BrandLogo;
