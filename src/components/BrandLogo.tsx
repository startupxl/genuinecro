import sealImg from "@/assets/seal-small.svg";

interface BrandLogoProps {
  size?: "sm" | "md";
  className?: string;
}

/*
 * Proportions match the genuinecro.com lockup: the wax is ~2x the capital height and the visible gap
 * is ~0.28x the wax. The seal file has ~4% clear margin, so the negative margins put the wax itself on
 * the edge; .brand-wordmark's padding-top centres the capitals (not Newsreader's font box) on the seal.
 */
const SIZES = {
  sm: { seal: 30, text: 18, gap: 6 },
  md: { seal: 36, text: 22, gap: 8 },
} as const;

/** GenuineCRO lockup: red wax seal + "GenuineCRO" set in Newsreader. Matches genuinecro.com. */
const BrandLogo = ({ size = "md", className = "" }: BrandLogoProps) => {
  const d = SIZES[size];
  return (
    <span className={`inline-flex items-center leading-none text-foreground ${className}`} style={{ gap: d.gap }}>
      <img src={sealImg} alt="" width={d.seal} height={d.seal} className="flex-none" style={{ margin: "-4px -1px" }} />
      <span className="brand-wordmark" style={{ fontSize: d.text }}>GenuineCRO</span>
    </span>
  );
};

export default BrandLogo;
