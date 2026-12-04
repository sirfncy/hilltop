export function CloudDecoration({ className }: { className?: string }) {
  return (
    <svg
      className={className ?? "pointer-events-none absolute bottom-[0%] right-[-8%] z-0 w-[120%] text-[var(--color-cloud)]"}
      viewBox="0 0 3625 1406"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <mask
        id="cloud-mask"
        style={{ maskType: "alpha" }}
        maskUnits="userSpaceOnUse"
        x="-383"
        y="212"
        width="5239"
        height="5225"
      >
        <path
          d="M958.047 1027.13C680.054 1111.65 480.588 1337.41 403.836 1612.8C186.851 1426.75 -104.41 1350.14 -382.506 1434.68L834.186 5436.78C1112.18 5352.26 1311.61 5126.36 1388.33 4850.86C1605.36 5036.87 1896.68 5113.38 2174.63 5028.88C2452.49 4944.41 2651.89 4718.82 2728.73 4443.62C2945.74 4629.49 3236.96 4705.92 3514.81 4621.45C3792.77 4536.95 3992.22 4311.23 4068.99 4035.89C4286.13 4222.06 4577.6 4298.73 4855.4 4214.27L3638.71 212.179C3413.85 280.54 3240.25 441.261 3141.96 646.221C3118.69 694.613 3099.56 745.422 3084.88 798.019C2867.82 611.793 2576.33 535.158 2298.23 619.704C2020.37 704.175 1820.97 929.758 1744.13 1204.96C1527.12 1019.09 1235.9 942.661 958.047 1027.13Z"
          fill="white"
        />
      </mask>
      <g mask="url(#cloud-mask)">
        <rect
          width="4614.5"
          height="4667.14"
          transform="matrix(-0.956763 0.290869 0.290869 0.956763 3750.72 -124.471)"
          fill="currentColor"
        />
      </g>
    </svg>
  );
}
